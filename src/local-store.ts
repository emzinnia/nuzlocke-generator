import { initial, type Run } from "./run.ts";
import type { Change } from "./library.ts";
import { advance, type Delta } from "./publication.ts";

export type Pending = Change & { conflict?: boolean };
export type Snapshot = { confirmed: Run; pending: Pending[] };
type Queued = { order: number; edit: Pending };
type Head = {
  version: number;
  checkpoint: number;
  queue: number;
  revision: number;
  length: number;
};
type Cached = { head?: Head; confirmed: Run; queued: Queued[]; incomplete?: boolean };

const stores = ["runs", "heads", "edits", "pending"];
const checkpointInterval = 128;
const range = (id: string, after = -1) => IDBKeyRange.bound([id, after], [id, []], true);

function request<T>(query: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    query.onsuccess = () => resolve(query.result);
    query.onerror = () => reject(query.error);
  });
}

const database = "red-team-v1";

// Early editors never released their version 1 connection on versionchange.
// A blocked upgrade also queues every later open, even in unrelated tabs.
// Keep their snapshot layout until a sole editor can safely migrate it.
async function deferUpgrade() {
  const databases = await indexedDB.databases?.().catch(() => undefined);
  if (!databases || databases.find((db) => db.name === database)?.version !== 1) return false;
  const worker = navigator.serviceWorker?.controller;
  if (!worker) return true;
  return new Promise<boolean>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    function finish(defer: boolean) {
      clearTimeout(timeout);
      port1.close();
      resolve(defer);
    }
    // A previous offline worker may not understand the query yet.
    const timeout = setTimeout(() => finish(true), 300);
    port1.onmessage = (event) => finish(event.data !== true);
    try {
      worker.postMessage("only-editor", [port2]);
    } catch {
      finish(true);
    }
  });
}

// Guests keep each invite's copy in its own database, apart from the owner's runs.
export async function localStore(blocked: () => void, name = database) {
  const defer = name === database && (await deferUpgrade());
  // The version may have advanced in another tab since the enumeration.
  const open = defer ? indexedDB.open(name) : indexedDB.open(name, 2);
  open.onblocked = blocked;
  open.onupgradeneeded = () => {
    for (const name of open.result.version === 1 ? ["runs"] : stores)
      if (!open.result.objectStoreNames.contains(name)) open.result.createObjectStore(name);
  };
  const db = await request(open);
  db.onversionchange = () => db.close();
  const legacy = db.version === 1;
  const cache = new Map<string, Cached>();

  // Always read the head under the transaction lock. A second tab may have
  // appended changes or queued offline edits since the last notification.
  async function read(tx: IDBTransaction, id: string): Promise<Cached> {
    const head: Head | undefined = legacy ? undefined : await request(tx.objectStore("heads").get(id));
    const old = cache.get(id);
    const runs = tx.objectStore("runs");
    if (!head) {
      // Version 1 stored its entire queue beside the snapshot. Migrate one
      // run at a time, atomically with its first write, even while offline.
      const legacy: Snapshot | undefined = await request(runs.get(id));
      return {
        confirmed: { ...initial(), ...legacy?.confirmed, id },
        queued: (legacy?.pending ?? []).map((edit, order) => ({ order, edit })),
      };
    }
    if (old?.head?.version === head.version) return old;
    const queued: Queued[] =
      old?.head?.queue === head.queue
        ? old.queued
        : (await request(tx.objectStore("pending").getAll(range(id)))).sort(
            (a, b) => a.order - b.order,
          );
    const cached =
      old?.head?.checkpoint === head.checkpoint && !old.incomplete ? old.confirmed : undefined;
    // A damaged checkpoint must not stop every other run from opening. Start over
    // from nothing and let the server's copy replace it.
    const base: Run =
      cached ?? (await request(runs.get(id)))?.confirmed ?? { ...initial(), id };
    let confirmed = base;
    if (confirmed.revision < head.revision) {
      const edits: Delta[] = await request(
        tx.objectStore("edits").getAll(range(id, confirmed.revision)),
      );
      for (const edit of edits) {
        const next = advance(confirmed, edit);
        if (!next || next.revision > head.revision) break;
        confirmed = next;
      }
    }
    // A missing tail can only be repaired by a full server snapshot.
    // Preserve the last verified prefix and the independent pending queue.
    return { head, confirmed, queued, incomplete: confirmed.revision !== head.revision };
  }

  function store(tx: IDBTransaction, old: Cached, current: Snapshot, delta?: Delta): Cached {
    const { confirmed, pending } = current;
    const id = confirmed.id;
    if (legacy) {
      // Read and replace the whole queue under the same transaction lock as
      // version 1. Never write a second copy in a different database.
      tx.objectStore("runs").put(current, id);
      return { confirmed, queued: pending.map((edit, order) => ({ order, edit })) };
    }
    const previous = old.head;
    const version = (previous?.version ?? 0) + 1;
    const outbox = tx.objectStore("pending");
    const rows = new Map(old.queued.map((row) => [row.edit.id, row]));
    let queueChanged = false;
    let last = -1;
    const queued = pending.map((edit) => {
      const row = rows.get(edit.id);
      const order = row?.order ?? last + 1;
      if (order <= last) throw new Error("Pending edit order changed.");
      last = order;
      rows.delete(edit.id);
      if (previous && row?.edit === edit) return row;
      const item = { order, edit };
      outbox.put(item, [id, edit.id]);
      queueChanged = true;
      return item;
    });
    for (const key of rows.keys()) {
      outbox.delete([id, key]);
      queueChanged = true;
    }

    if (previous && old.confirmed === confirmed && !queueChanged) return old;
    const head: Head = {
      version,
      checkpoint: previous?.checkpoint ?? version,
      queue: queueChanged ? version : (previous?.queue ?? 0),
      revision: previous?.revision ?? confirmed.revision,
      length: previous?.length ?? 0,
    };
    if (!previous || old.confirmed !== confirmed) {
      const edits = tx.objectStore("edits");
      if (
        previous &&
        !old.incomplete &&
        delta &&
        delta.previous === old.confirmed.revision &&
        delta.revision === confirmed.revision &&
        head.length + 1 < checkpointInterval
      ) {
        edits.add(delta, [id, delta.revision]);
        head.length++;
      } else {
        tx.objectStore("runs").put({ confirmed, pending: [] }, id);
        if (previous) edits.delete(range(id));
        head.length = 0;
        head.checkpoint = version;
      }
      head.revision = confirmed.revision;
    }
    tx.objectStore("heads").put(head, id);
    return { head, confirmed, queued, incomplete: head.revision !== confirmed.revision };
  }

  async function transact(
    ids?: string[],
    change?: (s: Snapshot) => void,
    delta?: Delta,
  ): Promise<Snapshot[]> {
    const tx = db.transaction(legacy ? ["runs"] : stores, change ? "readwrite" : "readonly", {
      durability: "strict",
    });
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error("Local save aborted."));
    });
    try {
      const keys = ids ?? ((await request(tx.objectStore("runs").getAllKeys())) as string[]);
      const result = await Promise.all(
        keys.map(async (id) => {
          const old = await read(tx, id);
          if (!change) return old;
          const state = { confirmed: old.confirmed, pending: old.queued.map((row) => row.edit) };
          change(state);
          return store(tx, old, state, delta);
        }),
      );
      // Update in-memory owners only after the entire transaction commits.
      await done;
      return result.map((row) => {
        cache.set(row.confirmed.id, row);
        return { confirmed: row.confirmed, pending: row.queued.map((item) => item.edit) };
      });
    } catch (error) {
      try {
        tx.abort();
      } catch {
        /* The database already aborted. */
      }
      await done.catch(() => {});
      throw error;
    }
  }
  return Object.assign(transact, { close: () => db.close() });
}
