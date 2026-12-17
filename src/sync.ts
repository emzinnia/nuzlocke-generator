import { apply, initial, occupied, valid, type Run, type Edit } from "./run.ts";

type Pending = Edit & { conflict?: boolean };
type Snapshot = { confirmed: Run; pending: Pending[] };
type Message = { state?: Run; id?: string; status?: string; count?: number };
export type View = { run: Run; status: string; count: number; conflict?: Edit; confirmed: Run };

function open() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("red-team-v1", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("runs");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// A single bounded team snapshot and its unsent changes commit together. Always
// read under the write lock so two tabs cannot overwrite each other's queue.
function transact(db: IDBDatabase, change?: (s: Snapshot) => void) {
  return new Promise<Snapshot>((resolve, reject) => {
    const tx = db.transaction("runs", change ? "readwrite" : "readonly", { durability: "strict" });
    const store = tx.objectStore("runs");
    const request = store.get("red");
    let result: Snapshot;
    request.onsuccess = () => {
      result = request.result ?? { confirmed: initial(), pending: [] };
      if (change) {
        change(result);
        store.put(result, "red");
      }
    };
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(tx.error);
  });
}

export async function session(display: (view: View) => void) {
  const db = await open();
  const tabs = new BroadcastChannel("red-team-v1");
  let saved = await transact(db);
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
    const run = structuredClone(saved.confirmed);
    const conflict = saved.pending.find((e) => e.conflict);
    for (const edit of [...saved.pending, ...writing]) {
      if (!edit.conflict && !occupied(run, edit)) apply(run, edit);
    }
    const status = failed
      ? "Save failed"
      : writing.length
        ? "Saving"
        : !ready
          ? saved.pending.length
            ? "Offline · saved here"
            : "Offline"
          : conflict
            ? "Review edit"
            : saved.pending.length
              ? "Syncing"
              : "Synced";
    display({ run, status, count, conflict, confirmed: saved.confirmed });
  }
  function send() {
    if (!ready || failed || inFlight || socket?.readyState !== WebSocket.OPEN) return;
    const next = saved.pending[0];
    if (!next || next.conflict) return;
    inFlight = next.id;
    // A socket can remain open even when an acknowledgement never arrives.
    receiptTimeout = window.setTimeout(() => {
      if (inFlight === next.id) disconnect();
    }, 2000);
    socket.send(JSON.stringify(next));
  }
  function sync(change?: (s: Snapshot) => void, after?: () => void) {
    // IndexedDB orders these transactions, including incoming acknowledgements.
    void transact(db, change)
      .then((result) => {
        saved = result;
        after?.();
        if (change) tabs.postMessage("refresh");
        render();
        send();
      })
      .catch(() => {
        failed = true;
        disconnect();
      });
  }
  tabs.onmessage = () => sync();

  function receive(message: Message, source: WebSocket) {
    lastResponse = Date.now();
    if (message.count !== undefined) {
      count = message.count;
      render();
    }
    const state = message.state;
    if (!state) return;
    sync(
      (s) => {
        if (state.revision >= s.confirmed.revision) s.confirmed = state;
        if (!message.id) return;
        const i = s.pending.findIndex((p) => p.id === message.id);
        if (i === -1) return;
        if (message.status === "conflict") s.pending[i].conflict = true;
        else s.pending.splice(i, 1);
      },
      () => {
        if (socket !== source) return;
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
    socket = source;
    lastResponse = Date.now();
    source.onmessage = (event) => {
      if (socket === source) receive(JSON.parse(event.data), source);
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
  return {
    change(edit: Edit) {
      if (!valid(edit) || failed) return;
      writing.push(edit);
      render();
      sync(
        (s) => s.pending.push(edit),
        () => writing.splice(writing.indexOf(edit), 1),
      );
    },
    resolve(id: string, keep: boolean, version: string) {
      sync((s) => {
        const first = s.pending[0];
        if (first?.id !== id || !first.conflict) return;
        if (!keep) s.pending.shift();
        else {
          first.base = version;
          delete first.conflict;
        }
      });
    },
    retry() {
      failed = false;
      sync(
        (s) => {
          for (const edit of writing)
            if (!s.pending.some((p) => p.id === edit.id)) s.pending.push(edit);
        },
        () => {
          writing.length = 0;
          connect();
        },
      );
    },
  };
}
