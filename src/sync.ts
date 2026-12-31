import { canRemoveMany } from "./roster-actions.ts";
import { updateConflicts } from "./update.ts";
import { canResize } from "./party.ts";
import { splitForm } from "./journey.ts";
import { strictIssue, withGenderDefault } from "./game-schema.ts";
import { memberById } from "./positions.ts";
import { initial, occupied, type Run } from "./run.ts";
import { changedRun, createRun, target, validChange, type Change } from "./library.ts";
import { advance, editProtocol, type Delta } from "./publication.ts";
import { localStore, type Pending, type Snapshot } from "./local-store.ts";
import type { Cursor, Identity } from "./presence.ts";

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
  after?: number;
  scope?: Scope;
  people?: Person[];
  cursor?: Pointer;
  link?: { run: string };
};
// One entry per open connection. Owners also see which run each guest joined,
// and through which invite. A person who chose a Pokémon has an icon.
export type Person = {
  id?: string;
  name: string;
  role: "owner" | Role;
  icon?: string;
  shiny?: boolean;
  run?: string;
  share?: string;
  self?: true;
};
// Another connection's pointer, or word that it left the page.
export type Pointer = (Cursor & { id: string; gone?: undefined }) | { id: string; gone: true };
export type Role = "editor" | "viewer";
export type Scope = { run?: string; role: Role | "owner" };
// How this page proves access: an invite secret for one run, or the owner key
// this browser keeps for its own runs on a hosted server.
export type Key = { kind: "share" | "owner"; secret: string; scope?: (scope: Scope) => void };
export type View = {
  run: Run;
  status: string;
  count: number;
  people: Person[];
  conflict?: Change;
  confirmed: Run;
};
// The server closes a guest connection with this code when its invite is revoked.
export const closeRevoked = 4403;
export const shareProtocol = "nuzlocke.share.";
export const ownerProtocol = "nuzlocke.owner.";

export async function session(
  // The second argument is the connection state, shown when there are no runs.
  display: (views: Map<string, View>, connection: string) => void,
  record: (before: Run | undefined, after: Run, edit: Change, confirmed?: boolean) => void,
  blocked: () => void,
  // A keyed page sees only the runs its key grants, and never the shared Red run.
  key?: Key,
  // Called on each connection, and when a Soul Link on a run begins or ends.
  linked?: () => void,
) {
  let rendered = new Map<string, View>();
  const guest = key?.kind === "share" ? key : undefined;
  const local = guest ? "red-team-guest-" + guest.secret.slice(0, 12) : "red-team-v1";
  const transact = await localStore(blocked, guest ? local : undefined);
  const tabs = new BroadcastChannel(local);
  // Remember the role so a viewer stays read-only offline, before the handshake.
  let role = guest ? (localStorage.getItem(local + ":role") as Role | null) : null;
  if (guest && role) queueMicrotask(() => guest.scope?.({ role: role! }));
  const saved = new Map<string, Snapshot>(
    key ? [] : [["red", { confirmed: initial(), pending: [] }]],
  );
  for (const s of await transact()) saved.set(s.confirmed.id, s);
  let socket: WebSocket | undefined;
  let people: Person[] = [];
  let identity: Identity | undefined;
  // The socket whose handshake has finished, so it can take presence messages.
  let greeted: WebSocket | undefined;
  const pointers = new Set<(pointer: Pointer) => void>();
  let count = 0,
    delay = 150,
    lastResponse = 0;
  let ready = false,
    failed = false,
    revoked = false,
    closed = false;
  const closing = new AbortController();
  const { signal } = closing;
  let inFlight: string | undefined;
  const writing: Pending[] = [];
  let retry: number, receiptTimeout: number;

  function render() {
    if (closed) return;
    const views = new Map<string, View>();
    for (const [id, snapshot] of saved) {
      const edits = writing.filter((e) => target(e) === id);
      let run = snapshot.confirmed;
      const conflict = snapshot.pending.find((e) => e.conflict);
      for (const edit of [...snapshot.pending, ...edits]) {
        if (edit.conflict || strictIssue(run, edit)) continue;
        if ("action" in edit && edit.action === "partySize" && !canResize(run, edit)) continue;
        if ("action" in edit && edit.action === "removeMany" && !canRemoveMany(run, edit)) continue;
        if ("action" in edit && edit.action === "update" && (edit.bulk !== undefined || edit.tracking !== undefined) && updateConflicts(run, edit)) continue;
        if (!("action" in edit) && (!memberById(run, edit.member) || occupied(run, edit))) continue;
        run = changedRun(run, edit);
      }
      const status = revoked
        ? "Access revoked"
        : failed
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
      views.set(id, { run, status, count, people, conflict, confirmed: snapshot.confirmed });
    }
    rendered = views;
    display(views, revoked ? "Access revoked" : failed ? "Save failed" : ready ? "Synced" : "Offline");
  }
  function send() {
    if (!ready || failed || revoked || closed || inFlight || socket?.readyState !== WebSocket.OPEN) return;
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
    delta?: Delta,
  ) {
    try {
      for (const s of await transact(ids, change, delta)) saved.set(s.confirmed.id, s);
      after?.();
      if (change && !closed) tabs.postMessage(ids);
      render();
      send();
      return true;
    } catch {
      if (closed) return false;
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
      people = Array.isArray(message.people) ? message.people : [];
      render();
    }
    const states = new Map<string, Run>();
    if (message.state) states.set("red", { ...initial(), ...message.state });
    for (const run of message.others ?? []) states.set(run.id, { ...initial(), ...run });
    const delta = message.delta;
    const id = delta ? target(delta.edit) : message.runId;
    if (!states.size && !id) {
      // A key with no runs yet still gets a handshake, and must go online to create one.
      if (message.protocol === editProtocol && socket === source) {
        ready = true;
        delay = 150;
        render();
        send();
      }
      return;
    }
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
        // A forbidden edit stays local for review, like a conflict, and is never resent.
        if (message.status === "conflict" || message.status === "forbidden")
          s.pending[i] = { ...s.pending[i], conflict: true };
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
      delta,
    );
  }
  function disconnect() {
    clearTimeout(receiptTimeout);
    const old = socket;
    socket = undefined;
    old?.close();
    ready = false;
    count = 0;
    people = [];
    inFlight = undefined;
    render();
    clearTimeout(retry);
    if (!failed && !revoked && !closed && navigator.onLine) {
      retry = window.setTimeout(connect, delay);
      delay = Math.min(1500, delay * 2);
    }
  }
  function connect() {
    clearTimeout(retry);
    if (socket || failed || revoked || closed || !navigator.onLine) return;
    const source = key
      ? new WebSocket("/sync", [
          (key.kind === "share" ? shareProtocol : ownerProtocol) + key.secret,
        ])
      : new WebSocket("/sync");
    let head: number | undefined;
    socket = source;
    lastResponse = Date.now();
    source.onmessage = (event) => {
      if (socket !== source) return;
      try {
        const message: Message = JSON.parse(event.data);
        if (message.link) {
          lastResponse = Date.now();
          linked?.();
          return;
        }
        if (message.cursor) {
          lastResponse = Date.now();
          if (typeof message.cursor.id === "string") for (const listener of pointers) listener(message.cursor);
          return;
        }
        if (
          message.protocol === editProtocol &&
          (key ? message.scope : message.state) &&
          Number.isSafeInteger(message.head)
        ) {
          head = message.head;
          if (message.scope && guest && message.scope.role !== "owner") {
            role = message.scope.role;
            localStorage.setItem(local + ":role", role);
          }
          if (message.scope) key?.scope?.(message.scope);
          source.send(JSON.stringify(editProtocol));
          greeted = source;
          if (identity) source.send(JSON.stringify({ identity }));
          linked?.();
        }
        if (head !== undefined) {
          // Detect a missed final publication even when nobody writes again.
          if (message.pong && message.head !== head) return disconnect();
          if (message.status === "accepted") {
            const revision =
              message.delta?.revision ?? message.state?.revision ?? message.others?.[0]?.revision;
            if (!revision || !Number.isSafeInteger(revision)) return disconnect();
            if (revision <= head) return;
            // A guest sees one run, so it checks the revision it last received instead.
            if (message.after !== undefined ? message.after !== head : revision !== head + 1)
              return disconnect();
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
        if (
          message.runId &&
          !["conflict", "duplicate", "forbidden"].includes(message.status ?? "")
        )
          return disconnect();
        receive(message, source);
      } catch {
        disconnect();
      }
    };
    source.onclose = (event) => {
      if (socket !== source) return;
      // Keep pending edits in this browser so a revoked guest can recover them.
      if (event.code === closeRevoked) revoked = true;
      disconnect();
    };
  }
  window.addEventListener("online", connect, { signal });
  window.addEventListener("offline", disconnect, { signal });
  window.addEventListener("pageshow", connect, { signal });
  const heartbeat = window.setInterval(() => {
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
    // Stop watching. The local copy stays for next time.
    close() {
      closed = true;
      closing.abort();
      clearInterval(heartbeat);
      disconnect();
      tabs.close();
      transact.close();
    },
    // Who this person is to the others on the run. Sent again on each connection.
    identify(next: Identity) {
      identity = next;
      if (socket && socket === greeted && socket.readyState === WebSocket.OPEN)
        socket.send(JSON.stringify({ identity }));
    },
    // This page's pointer, or null when it leaves. Dropped while offline.
    point(cursor: Cursor | null) {
      if (socket && socket === greeted && socket.readyState === WebSocket.OPEN)
        socket.send(JSON.stringify({ cursor }));
    },
    pointers(listener: (pointer: Pointer) => void) {
      pointers.add(listener);
      return () => pointers.delete(listener);
    },
    change(edit: Change) {
      if (!validChange(edit) || failed || revoked || role === "viewer") return false;
      const id = target(edit);
      if ("action" in edit && edit.action === "create")
        saved.set(id, { confirmed: createRun(edit), pending: [] });
      if (!saved.has(id)) return false;
      const before = rendered.get(id)?.run;
      if (before && strictIssue(before, edit)) return false;
      if (before) edit = withGenderDefault(before, edit);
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
              const { species, form } = splitForm(first.entry.species!);
              s.pending.unshift({
                action: "add",
                id,
                runId,
                species,
                name: first.name,
                details: { ...first.details, ...(form && { form }) },
                destination: "0",
                level: first.entry.level,
              });
            } else {
              s.pending = s.pending.filter((e) => !("member" in e) || e.member !== id);
            }
          }
          return;
        }
        if ("action" in first && (first.action === "add" || first.action === "duplicate")) {
          s.pending.shift();
          s.pending = s.pending.filter((e) => !("member" in e) || e.member !== id);
          return;
        }
        if ("action" in first && first.action === "update") {
          s.pending.shift();
          const gone = new Set(first.added?.map((m) => m.id));
          s.pending = s.pending.filter((e) => !("member" in e) || !gone.has(e.member));
          return;
        }
        if ("action" in first && (first.action === "reverse" || first.action === "partySize" ||
          first.action === "removeMany" || (first.action === "order" && "deathId" in first))) {
          s.pending.shift();
          return;
        }
        if (!("base" in first)) return;
        if (!keep) s.pending.shift();
        else {
          const retry = { ...first, base: version };
          delete retry.conflict;
          s.pending[0] = retry;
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
