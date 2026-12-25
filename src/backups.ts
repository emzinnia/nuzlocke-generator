import { budgetFor, expired, lowOn } from "./backup-policy.ts";
import type { Details } from "./profile.ts";
import type { Run } from "./run.ts";
import { encodeSave } from "./save.ts";
import type { Theme } from "./themes/theme.ts";
import { partyMembers } from "./utils/pokemon.ts";

// Automatic restore points. They have their own database, so damage to the
// one the editor works in can't reach them. Each holds a normal .nuz file.
export type Backup = {
  id: string;
  run: string;
  title: string;
  at: number;
  revision: number;
  size: number;
  total: number;
  party: { species: string; details?: Details }[];
  // A .nuz file has no theme, so keep it alongside.
  style?: Theme;
};
const gap = 10 * 60 * 1000;
const leaving = 2 * 60 * 1000;
const settle = 2500;

function request<T>(query: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    query.onsuccess = () => resolve(query.result);
    query.onerror = () => reject(query.error);
  });
}
function open() {
  const query = indexedDB.open("nuzlocke-backups", 1);
  query.onupgradeneeded = () => {
    query.result.createObjectStore("points", { keyPath: "id" }).createIndex("run", "run");
    query.result.createObjectStore("files");
  };
  return request(query);
}
const sameBytes = (a: Uint8Array | undefined, b: Uint8Array) =>
  !!a && a.length === b.length && a.every((n, i) => n === b[i]);

type Source = { run: Run; confirmed: Run };
export function backups(enabled: boolean, changed: () => void) {
  let database: Promise<IDBDatabase> | undefined;
  async function transact<T>(
    mode: IDBTransactionMode,
    job: (points: IDBObjectStore, files: IDBObjectStore) => Promise<T>,
  ) {
    database ??= open().then((db) => {
      const forget = () => (database = undefined);
      db.onversionchange = () => (db.close(), forget());
      db.onclose = forget;
      return db;
    });
    database.catch(() => (database = undefined));
    const tx = (await database).transaction(["points", "files"], mode);
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error("Backup aborted."));
    });
    try {
      const result = await job(tx.objectStore("points"), tx.objectStore("files"));
      await done;
      return result;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        /* Already finished. */
      }
      await done.catch(() => {});
      throw error;
    }
  }
  const newestOf = (list: Backup[]) =>
    list.reduce<Backup | undefined>((a, b) => (a && a.at >= b.at ? a : b), undefined);

  // Save one Nuzlocke, unless nothing changed or its last backup is too recent.
  // Returns how long to wait in that case.
  async function take({ run, confirmed }: Source, minGap = 0) {
    const bytes = encodeSave(run);
    const style = run.style && structuredClone(run.style);
    const { quota } = (await navigator.storage?.estimate?.().catch(() => undefined)) ?? {};
    const write = (budget: number) =>
      transact("readwrite", async (points, files): Promise<Backup | number | undefined> => {
        const all: Backup[] = await request(points.getAll());
        const last = newestOf(all.filter((p) => p.run === run.id));
        if (last) {
          // A copy that lost its history is waiting for the server, not newer.
          if (run.revision < last.revision) return;
          if (run === confirmed && run.revision === last.revision) return;
          if (
            sameBytes(await request(files.get(last.id)), bytes) &&
            JSON.stringify(last.style) === JSON.stringify(style)
          )
            return;
          const wait = last.at + minGap - Date.now();
          if (wait > 0) return wait;
        }
        const point: Backup = {
          id: crypto.randomUUID(),
          run: run.id,
          title: run.title,
          at: Date.now(),
          revision: run.revision,
          size: bytes.length,
          total: run.members.length,
          party: partyMembers(run.members).map(({ species, details }) => ({ species, details })),
          ...(style && { style }),
        };
        for (const id of expired([...all, point], point.at, budget)) {
          if (id === point.id) continue;
          points.delete(id);
          files.delete(id);
        }
        points.put(point);
        files.put(bytes, point.id);
        return point;
      });
    const budget = budgetFor(quota);
    try {
      return await write(budget);
    } catch (error) {
      if ((error as Error)?.name !== "QuotaExceededError") throw error;
      // Older backups make way for this one.
      return write(budget / 10);
    }
  }

  const waiting = new Map<string, Source>();
  const seen = new Map<string, Run>();
  const failed = new Set<string>();
  let timer = 0;
  let due = Infinity;
  let queue: Promise<unknown> = Promise.resolve();
  function schedule(delay: number) {
    if (Date.now() + delay >= due) return;
    due = Date.now() + delay;
    clearTimeout(timer);
    timer = window.setTimeout(() => flush(gap), delay);
  }
  function flush(minGap: number) {
    clearTimeout(timer);
    due = Infinity;
    queue = queue.then(async () => {
      let next = Infinity;
      let saved = false;
      for (const [id, source] of [...waiting]) {
        try {
          const result = await take(source, minGap);
          failed.delete(id);
          if (typeof result === "number") next = Math.min(next, result);
          // A newer edit may have arrived while this one was being written.
          else if (waiting.get(id) === source) waiting.delete(id);
          saved ||= typeof result === "object";
        } catch {
          failed.add(id);
          next = Math.min(next, gap);
          saved = true;
        }
      }
      if (Number.isFinite(next)) schedule(next);
      if (saved) changed();
    });
    return queue;
  }
  if (enabled)
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && waiting.size) void flush(leaving);
    });

  return {
    failed: failed as ReadonlySet<string>,
    // Called on every render. Unchanged Nuzlockes keep the same object.
    watch(views: Iterable<Source>) {
      if (!enabled) return;
      for (const { run, confirmed } of views) {
        // Revision 0 with nothing pending is a placeholder until the real run arrives.
        if (run.deleted || seen.get(run.id) === run || (run === confirmed && !run.revision)) continue;
        seen.set(run.id, run);
        waiting.set(run.id, { run, confirmed });
        schedule(settle);
      }
    },
    async now(source: Source) {
      const result = await take(source);
      failed.delete(source.run.id);
      changed();
      return typeof result === "object" ? result : undefined;
    },
    async list(run?: string): Promise<Backup[]> {
      const all: Backup[] = await transact("readonly", (points) =>
        request(run === undefined ? points.getAll() : points.index("run").getAll(run)),
      );
      return all.sort((a, b) => b.at - a.at);
    },
    read(id: string) {
      return transact("readonly", async (points, files) => {
        const point: Backup | undefined = await request(points.get(id));
        const bytes: Uint8Array | undefined = await request(files.get(id));
        return point && bytes && { point, bytes };
      });
    },
  };
}
export type Backups = ReturnType<typeof backups>;

export async function storageState() {
  const { usage, quota } = (await navigator.storage?.estimate?.().catch(() => undefined)) ?? {};
  const persisted = (await navigator.storage?.persisted?.().catch(() => false)) ?? false;
  return { persisted, usage, quota, low: lowOn({ usage, quota }) };
}
// Ask the browser not to clear this site's data when space runs low.
export async function keepStorage() {
  return (await navigator.storage?.persist?.().catch(() => false)) ?? false;
}
