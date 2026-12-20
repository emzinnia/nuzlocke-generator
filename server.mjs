import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { WebSocketServer, WebSocket } from "ws";
import { apiMiddleware } from "./http-api.mjs";
import { inverse } from "./src/reverse.ts";
import { initial } from "./src/run.ts";
import {
  applyChange,
  conflicts,
  createRun,
  target,
  validChange,
  maxRoster,
} from "./src/library.ts";

export function openRun(path) {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS edits(
      revision INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, body TEXT NOT NULL
    ) STRICT;`);
  // Store retry receipts atomically with the edit, even when a retry arrives after a restart.
  db.exec(
    "CREATE TABLE IF NOT EXISTS api_requests(key TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, edit TEXT NOT NULL, run TEXT NOT NULL, revision INTEGER NOT NULL) STRICT",
  );
  const receipt = db.prepare("SELECT * FROM api_requests WHERE key=?");
  const rememberRequest = db.prepare("INSERT INTO api_requests VALUES(?,?,?,?,?)");
  const history = db.prepare(
    "SELECT revision, id, body FROM edits WHERE revision > ? AND CASE WHEN json_extract(body, '$.action') = 'create' THEN id ELSE coalesce(json_extract(body, '$.runId'),'red') END = ? ORDER BY revision LIMIT 100",
  );
  const byId = db.prepare("SELECT body FROM edits WHERE id=?");
  // Authorize only the exact inverse of an accepted operation. Persist it in
  // the same transaction so offline undo still works after server restart.
  db.exec(
    "CREATE TABLE IF NOT EXISTS reversals(id TEXT PRIMARY KEY, run TEXT NOT NULL, patch TEXT NOT NULL) STRICT",
  );
  const lookup = db.prepare("SELECT patch FROM reversals WHERE id=? AND run=?");
  const remember = db.prepare("INSERT INTO reversals VALUES(?,?,?)");
  const consume = db.prepare("DELETE FROM reversals WHERE id=?");
  const append = db.prepare("INSERT INTO edits (revision,id,body) VALUES(?,?,?)");
  // Historical edits without a run ID belong to the original Red run.
  const runs = new Map([["red", initial()]]);
  let revision = 0;
  function nextRun(change) {
    if (change.action === "create") return createRun(change);
    const run = structuredClone(runs.get(target(change)));
    applyChange(run, change);
    return run;
  }
  for (const row of db.prepare("SELECT revision,body FROM edits ORDER BY revision").iterate()) {
    const run = nextRun(JSON.parse(row.body));
    run.revision = revision = row.revision;
    runs.set(run.id, run);
  }
  return {
    runs,
    get state() {
      return runs.get("red");
    },
    close() {
      db.close();
    },
    receipt(key) {
      return receipt.get(key);
    },
    reversal(runId, editId) {
      const row = lookup.get(editId, runId);
      return row && JSON.parse(row.patch);
    },
    history(runId, after) {
      return history.all(after, runId).map(({ revision, id, body }) => {
        const { action, member, field, ref } = JSON.parse(body);
        return { revision, id, action: action ?? "set", member, field, ref };
      });
    },
    submit(edit, request) {
      if (!validChange(edit)) return "invalid";
      const { id, member, field, value, base } = edit;
      const body = JSON.stringify(
        edit.action || edit.runId ? edit : { id, member, field, value, base },
      );
      const existing = byId.get(id);
      if (existing) return existing.body === body ? "duplicate" : "invalid";
      const current = runs.get(target(edit));
      if (edit.action !== "create") {
        if (!current) return "invalid";
        if (!edit.action && !current.members.some((m) => m.id === edit.member))
          return byId.get(edit.member) ? "conflict" : "invalid";
        if (
          edit.action === "reverse" &&
          lookup.get(edit.ref, edit.runId)?.patch !== JSON.stringify(edit.patch)
        )
          return "conflict";
        if (
          edit.action === "add" &&
          (current.members.length >= maxRoster || current.members.some((m) => m.id === edit.id))
        )
          return "invalid";
        if (conflicts(current, edit)) return "conflict";
      }
      const next = nextRun(edit);
      next.revision = revision + 1;
      const patch = inverse(current, next, edit);
      db.exec("BEGIN IMMEDIATE");
      try {
        append.run(next.revision, id, body);
        if (request)
          rememberRequest.run(request.key, request.fingerprint, id, next.id, next.revision);
        if (edit.action === "reverse") consume.run(edit.ref);
        if (patch.parts.length) remember.run(id, next.id, JSON.stringify(patch));
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
      revision = next.revision;
      runs.set(next.id, next);
      return "accepted";
    },
  };
}

export function attach(http, path = process.env.RUN_DB || resolve(".local/red.sqlite")) {
  const run = openRun(path);
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });
  const send = (peer, data) => {
    if (peer.readyState === WebSocket.OPEN) peer.send(JSON.stringify(data));
  };
  const everyone = (data) => sockets.clients.forEach((peer) => send(peer, data));
  const update = (edit, status) => {
    const changed = run.runs.get(target(edit));
    return {
      ...(changed.id === "red" ? { state: changed } : { others: [changed] }),
      id: edit.id,
      status,
    };
  };
  const publish = (edit) => everyone(update(edit, "accepted"));
  const presence = () => everyone({ count: sockets.clients.size });
  http.on("upgrade", (req, socket, head) => {
    if (req.url !== "/sync") return;
    // Never accept cross-site WebSocket requests.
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
    // Keep state for existing single-run clients while they finish syncing.
    send(peer, { state: run.state, others: [...run.runs.values()].filter((r) => r.id !== "red") });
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
      if (status === "accepted") publish(edit);
      else send(peer, update(edit, status));
    });
  });
  http.once("close", () => {
    for (const peer of sockets.clients) peer.terminate();
    sockets.close();
    run.close();
  });
  return apiMiddleware(http, run, publish);
}
