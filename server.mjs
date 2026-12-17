import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { WebSocketServer, WebSocket } from "ws";
import { initial, apply, valid, occupied } from "./src/run.ts";

export function openRun(path) {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS edits(
      revision INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, body TEXT NOT NULL
    ) STRICT;`);
  const byId = db.prepare("SELECT body FROM edits WHERE id=?");
  const append = db.prepare("INSERT INTO edits (revision,id,body) VALUES(?,?,?)");
  // One process owns the run. The committed log is the recovery source.
  let state = initial();
  for (const row of db.prepare("SELECT revision,body FROM edits ORDER BY revision").iterate()) {
    apply(state, JSON.parse(row.body));
    state.revision = row.revision;
  }
  return {
    get state() {
      return state;
    },
    close() {
      db.close();
    },
    submit(edit) {
      if (!valid(edit)) return "invalid";
      const { id, member, field, value, base } = edit;
      const body = JSON.stringify({ id, member, field, value, base });
      const existing = byId.get(id);
      if (existing) return existing.body === body ? "duplicate" : "invalid";
      const current = state.members.find((m) => m.id === member);
      if (current.versions[field] !== base || occupied(state, edit)) return "conflict";
      const next = structuredClone(state);
      apply(next, edit);
      next.revision++;
      append.run(next.revision, id, body);
      state = next;
      return "accepted";
    },
  };
}

export function attach(http, path = process.env.RUN_DB || resolve(".local/red.sqlite")) {
  const run = openRun(path);
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 2048 });
  const send = (peer, data) => {
    if (peer.readyState === WebSocket.OPEN) peer.send(JSON.stringify(data));
  };
  const everyone = (data) => sockets.clients.forEach((peer) => send(peer, data));
  const presence = () => everyone({ count: sockets.clients.size });
  http.on("upgrade", (req, socket, head) => {
    if (req.url !== "/sync") return;
    // This proof is one local room. Never accept cross-site WebSocket requests.
    const origin = req.headers.origin;
    const host = req.headers.host;
    const allowed = [
      `http://localhost:${http.address().port}`,
      `http://127.0.0.1:${http.address().port}`,
      "https://v2.nuzlocke-generator.localhost",
    ];
    if (!allowed.includes(origin) || (new URL(origin).host !== host && origin !== allowed[2]))
      return socket.destroy();
    sockets.handleUpgrade(req, socket, head, (peer) => sockets.emit("connection", peer));
  });
  sockets.on("connection", (peer) => {
    peer.on("error", () => peer.terminate());
    peer.on("close", presence);
    send(peer, { state: run.state });
    presence();
    peer.on("message", (raw) => {
      let edit;
      try {
        edit = JSON.parse(raw.toString());
      } catch {
        return peer.close(1007);
      }
      if (edit === "ping") return send(peer, { pong: true });
      let status;
      try {
        status = run.submit(edit);
      } catch (error) {
        console.error("Run write failed", error);
        return peer.close(1011);
      }
      if (status === "invalid") return peer.close(1008);
      const update = { state: run.state, id: edit.id, status };
      if (status === "accepted") everyone(update);
      else send(peer, update);
    });
  });
  http.once("close", () => {
    for (const peer of sockets.clients) peer.terminate();
    sockets.close();
    run.close();
  });
}
