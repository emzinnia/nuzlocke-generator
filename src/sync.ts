import { memberById } from "./positions.ts";
import { initial, occupied, type Run } from "./run.ts";
import { changedRun, createRun, target, validChange, type Change } from "./library.ts";
import { advance, editProtocol, type Delta } from "./publication.ts";

type Pending = Change & { conflict?: boolean };
type Snapshot = { confirmed: Run; pending: Pending[] };
type Message = {
  state?: Run;
  others?: Run[];
  id?: string;
  status?: string;
  count?: number;
  protocol?: string;
  head?: number;
  pong?: boolean;
  delta?: Delta;
  runId?: string;
  revision?: number;
};
export type View = { run: Run; status: string; count: number; conflict?: Change; confirmed: Run };

function open() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("red-team-v1", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("runs");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// Keep the original "red" record and queue. Read under the write lock so two
// tabs can append without either replacing the other's unacknowledged edits.
function transact(db: IDBDatabase, ids?: string[], change?: (s: Snapshot) => void) {
  return new Promise<Snapshot[]>((resolve, reject) => {
    const tx = db.transaction("runs", change ? "readwrite" : "readonly", { durability: "strict" });
    const store = tx.objectStore("runs");
    const results: Snapshot[] = [];
    function read(snapshot: Snapshot) {
      if (!snapshot.confirmed.boxes) snapshot.confirmed = { ...initial(), ...snapshot.confirmed };
      if (change) {
        change(snapshot);
        store.put(snapshot, snapshot.confirmed.id);
      }
      results.push(snapshot);
    }
    if (ids) {
      for (const id of ids) {
        const request = store.get(id);
        request.onsuccess = () =>
          read(request.result ?? { confirmed: { ...initial(), id }, pending: [] });
      }
    } else {
      const request = store.getAll();
      request.onsuccess = () => request.result.forEach(read);
    }
    tx.oncomplete = () => resolve(results);
    tx.onabort = () => reject(tx.error);
  });
}

export async function session(
  display: (views: Map<string, View>) => void,
  record: (before: Run | undefined, after: Run, edit: Change, confirmed?: boolean) => void,
) {
  let rendered = new Map<string, View>();
  const db = await open();
  const tabs = new BroadcastChannel("red-team-v1");
  const saved = new Map<string, Snapshot>([["red", { confirmed: initial(), pending: [] }]]);
  for (const s of await transact(db)) saved.set(s.confirmed.id, s);
  let socket: WebSocket | undefined;
  let count = 0,
    delay = 150,
    lastResponse = 0;
  let ready = false,
    failed = false;
  let inFlight: string | undefined;
  const writing: Pending[] = [];
  let retry: number, receiptTimeout: number;

  function render() {
    const views = new Map<string, View>();
    for (const [id, snapshot] of saved) {
      const edits = writing.filter((e) => target(e) === id);
      let run = snapshot.confirmed;
      const conflict = snapshot.pending.find((e) => e.conflict);
      for (const edit of [...snapshot.pending, ...edits]) {
        if (edit.conflict) continue;
        if (!("action" in edit) && (!memberById(run, edit.member) || occupied(run, edit))) continue;
        run = changedRun(run, edit);
      }
      const status = failed
        ? "Save failed"
        : edits.length
          ? "Saving"
          : !ready
            ? snapshot.pending.length
              ? "Offline · saved here"
              : "Offline"
            : conflict
              ? "Review edit"
              : snapshot.pending.length
                ? "Syncing"
                : "Synced";
      views.set(id, { run, status, count, conflict, confirmed: snapshot.confirmed });
    }
    rendered = views;
    display(views);
  }
  function send() {
    if (!ready || failed || inFlight || socket?.readyState !== WebSocket.OPEN) return;
    // A conflict in one run must not block a different run.
    const next = Array.from(saved.values(), (s) => s.pending[0]).find((e) => e && !e.conflict);
    if (!next || next.conflict) return;
    inFlight = next.id;
    // A socket can remain open even when an acknowledgement never arrives.
    receiptTimeout = window.setTimeout(() => {
      if (inFlight === next.id) disconnect();
    }, 2000);
    socket.send(JSON.stringify(next));
  }

  async function sync(
    ids: string[] | undefined,
    change?: (s: Snapshot) => void,
    after?: () => void,
  ) {
    try {
      for (const s of await transact(db, ids, change)) saved.set(s.confirmed.id, s);
      after?.();
      if (change) tabs.postMessage(ids);
      render();
      send();
      return true;
    } catch {
      failed = true;
      disconnect();
      return false;
    }
  }
  tabs.onmessage = ({ data }) => sync(Array.isArray(data) ? data : ["red"]);

  function receive(message: Message, source: WebSocket) {
    lastResponse = Date.now();
    if (message.count !== undefined) {
      count = message.count;
      render();
    }
    const states = new Map<string, Run>();
    if (message.state) states.set("red", { ...initial(), ...message.state });
    for (const run of message.others ?? []) states.set(run.id, { ...initial(), ...run });
    const delta = message.delta;
    const id = delta ? target(delta.edit) : message.runId;
    if (!states.size && !id) return;
    let gap = false;
    let accepted: [Run, Run, Change] | undefined;
    void sync(
      id ? [id] : [...states.keys()],
      (s) => {
        const previous = s.confirmed;
        if (delta) {
          const next = advance(previous, delta);
          if (!next) {
            gap = true;
            return;
          }
          s.confirmed = next;
        } else if (id) {
          if (!Number.isSafeInteger(message.revision) || message.revision! > previous.revision) {
            gap = true;
            return;
          }
        } else {
          const state = states.get(previous.id)!;
          if (state.revision >= previous.revision) s.confirmed = state;
        }
        if (!message.id) return;
        const i = s.pending.findIndex((p) => p.id === message.id);
        if (i === -1) return;
        if (
          message.status === "accepted" &&
          s.confirmed.revision > previous.revision &&
          !("action" in s.pending[i] && s.pending[i].action === "create")
        )
          accepted = [previous, s.confirmed, s.pending[i]];
        if (message.status === "conflict") s.pending[i].conflict = true;
        else s.pending.splice(i, 1);
      },
      () => {
        if (accepted) record(...accepted, true);
        if (socket !== source) return;
        if (gap) return disconnect();
        ready = true;
        delay = 150;
        if (message.id === inFlight) {
          clearTimeout(receiptTimeout);
          inFlight = undefined;
        }
      },
    );
  }
  function disconnect() {
    clearTimeout(receiptTimeout);
    const old = socket;
    socket = undefined;
    old?.close();
    ready = false;
    count = 0;
    inFlight = undefined;
    render();
    clearTimeout(retry);
    if (!failed && navigator.onLine) {
      retry = window.setTimeout(connect, delay);
      delay = Math.min(1500, delay * 2);
    }
  }
  function connect() {
    clearTimeout(retry);
    if (socket || failed || !navigator.onLine) return;
    const source = new WebSocket("/sync");
    let head: number | undefined;
    socket = source;
    lastResponse = Date.now();
    source.onmessage = (event) => {
      if (socket !== source) return;
      try {
        const message: Message = JSON.parse(event.data);
        if (
          message.protocol === editProtocol &&
          message.state &&
          Number.isSafeInteger(message.head)
        ) {
          head = message.head;
          source.send(JSON.stringify(editProtocol));
        }
        if (head !== undefined) {
          // Detect a missed final publication even when nobody writes again.
          if (message.pong && message.head !== head) return disconnect();
          if (message.status === "accepted") {
            const revision =
              message.delta?.revision ?? message.state?.revision ?? message.others?.[0]?.revision;
            if (!revision || !Number.isSafeInteger(revision)) return disconnect();
            if (revision <= head) return;
            if (revision !== head + 1) return disconnect();
            head = revision;
          }
        }
        if (
          message.delta &&
          (message.status !== "accepted" ||
            message.id !== message.delta.edit.id ||
            !validChange(message.delta.edit))
        )
          return disconnect();
        if (message.runId && message.status !== "conflict" && message.status !== "duplicate")
          return disconnect();
        receive(message, source);
      } catch {
        disconnect();
      }
    };
    source.onclose = () => {
      if (socket === source) disconnect();
    };
  }
  window.addEventListener("online", connect);
  window.addEventListener("offline", disconnect);
  window.addEventListener("pageshow", connect);
  window.setInterval(() => {
    if (!socket) return;
    if (Date.now() - lastResponse > 10000) disconnect();
    else if (socket.readyState === WebSocket.OPEN) socket.send('"ping"');
  }, 3000);
  render();
  connect();

  function enqueue(s: Snapshot, edit: Pending) {
    if (s.pending.some((p) => p.id === edit.id)) return;
    if ("action" in edit && edit.action === "create" && !s.confirmed.revision)
      s.confirmed = createRun(edit);
    s.pending.push(edit);
  }
  return {
    change(edit: Change) {
      if (!validChange(edit) || failed) return false;
      const id = target(edit);
      if ("action" in edit && edit.action === "create")
        saved.set(id, { confirmed: createRun(edit), pending: [] });
      if (!saved.has(id)) return false;
      const before = rendered.get(id)?.run;
      writing.push(edit);
      render();
      record(before, rendered.get(id)!.run, edit);
      void sync(
        [id],
        (s) => enqueue(s, edit),
        () => writing.splice(writing.indexOf(edit), 1),
      );
      return true;
    },
    // A strict transaction after any blur writes acts as a local save barrier.
    save(id: string) {
      return failed ? Promise.resolve(false) : sync([id], () => {});
    },
    resolve(runId: string, id: string, keep: boolean, version: string) {
      void sync([runId], (s) => {
        const first = s.pending[0];
        if (first?.id !== id || !first.conflict) return;
        if ("action" in first && first.action === "log") {
          s.pending.shift();
          if (first.entry.kind === "catch") {
            if (keep) {
              // Preserve dependent nickname and evolution edits by retaining the catch ID.
              s.pending.unshift({
                action: "add",
                id,
                runId,
                species: first.entry.species!,
                destination: "0",
                level: first.entry.level,
              });
            } else {
              s.pending = s.pending.filter((e) => !("member" in e) || e.member !== id);
            }
          }
          return;
        }
        if ("action" in first && first.action === "reverse") {
          s.pending.shift();
          return;
        }
        if (!("base" in first)) return;
        if (!keep) s.pending.shift();
        else {
          first.base = version;
          delete first.conflict;
        }
      });
    },
    retry() {
      failed = false;
      void sync(
        [...saved.keys()],
        (s) => {
          for (const edit of writing) if (target(edit) === s.confirmed.id) enqueue(s, edit);
        },
        () => {
          writing.length = 0;
          connect();
        },
      );
    },
  };
}
export type Client = Awaited<ReturnType<typeof session>>;
