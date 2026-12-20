import { DatabaseSync } from "node:sqlite";
import { constants, zstdCompressSync, zstdDecompressSync } from "node:zlib";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { WebSocketServer, WebSocket } from "ws";
import { outputStore, serveOutputs } from "./stream-server.mjs";
import { apiMiddleware } from "./http-api.mjs";
import { inverse } from "./src/reverse.ts";
import { memberById } from "./src/positions.ts";
import { initial } from "./src/run.ts";
import { editProtocol } from "./src/publication.ts";
import { changedRun, conflicts, createRun, target, validChange, maxRoster } from "./src/library.ts";

const checkpointInterval = 128;
// Older edits without a run ID belong to Red. Use the same expression for
// history and replay so both can seek directly to a particular run's tail.
const creation = "json_extract(body, '$.action') = 'create'";
const subject = `CASE WHEN ${creation} THEN id ELSE coalesce(json_extract(body, '$.runId'),'red') END`;

function decodeCheckpoint(id, row) {
  if (!row) return;
  try {
    const run = JSON.parse(zstdDecompressSync(row.payload).toString());
    if (run.id === id && run.revision === row.revision) return run;
  } catch {
    // A truncated or damaged cache can always be rebuilt from the full log.
  }
}

export function openRun(path) {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS edits(
      revision INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, body TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS edits_by_run ON edits(${subject}, revision);
    CREATE INDEX IF NOT EXISTS creations ON edits(revision) WHERE ${creation};
    CREATE TABLE IF NOT EXISTS run_checkpoints(
      run TEXT PRIMARY KEY, revision INTEGER NOT NULL, edit TEXT NOT NULL,
      format INTEGER NOT NULL, payload BLOB NOT NULL
    ) STRICT;`);
  // Store retry receipts atomically with the edit, even when a retry arrives after a restart.
  db.exec(
    "CREATE TABLE IF NOT EXISTS api_requests(key TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, edit TEXT NOT NULL, run TEXT NOT NULL, revision INTEGER NOT NULL) STRICT",
  );
  const outputs = outputStore(db);
  const receipt = db.prepare("SELECT * FROM api_requests WHERE key=?");
  const rememberRequest = db.prepare("INSERT INTO api_requests VALUES(?,?,?,?,?)");
  const history = db.prepare(
    `SELECT revision, id, body FROM edits WHERE revision > ? AND ${subject} = ? ORDER BY revision LIMIT 100`,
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
  // Keep edits, receipts and undo records intact. Only the latest snapshot
  // per run is needed. Its revision and edit ID must still match the log.
  const cached = db.prepare(`SELECT c.revision,c.payload FROM run_checkpoints c
    JOIN edits e ON e.revision=c.revision AND e.id=c.edit WHERE c.run=? AND c.format=1`);
  const save = db.prepare("INSERT OR REPLACE INTO run_checkpoints VALUES(?,?,?,1,?)");
  function checkpoint(run, edit) {
    const payload = zstdCompressSync(JSON.stringify(run), {
      params: { [constants.ZSTD_c_compressionLevel]: 1, [constants.ZSTD_c_checksumFlag]: 1 },
    });
    save.run(run.id, run.revision, edit, payload);
  }
  const tail = db.prepare(
    `SELECT revision,id,body FROM edits WHERE ${subject} = ? AND revision > ? ORDER BY revision`,
  );
  const runs = new Map([["red", initial()]]);
  const sinceCheckpoint = new Map();
  let revision = 0;
  function nextRun(change) {
    if (change.action === "create") return createRun(change);
    return changedRun(runs.get(target(change)), change);
  }
  // Discover runs in creation order, including deleted ones. Revisions are
  // global, but a busy run should never force a rewrite of an idle roster.
  const created = db.prepare(`SELECT id FROM edits WHERE ${creation} ORDER BY revision`).all();
  for (const { id } of [{ id: "red" }, ...created]) {
    const snapshot = decodeCheckpoint(id, cached.get(id));
    if (snapshot) runs.set(id, snapshot);
    let count = 0,
      last;
    for (const row of tail.iterate(id, snapshot?.revision ?? 0)) {
      const run = nextRun(JSON.parse(row.body));
      run.revision = row.revision;
      runs.set(id, run);
      last = row.id;
      count++;
    }
    const run = runs.get(id);
    revision = Math.max(revision, run.revision);
    // Upgrade an older database once, even if it has no more writes.
    if (count >= checkpointInterval) checkpoint(run, last);
    else sinceCheckpoint.set(id, count);
  }
  return {
    runs,
    outputs,
    get revision() {
      return revision;
    },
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
    submit(edit, request, publish) {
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
        if (!edit.action && !memberById(current, edit.member))
          return byId.get(edit.member) ? "conflict" : "invalid";
        if (
          edit.action === "reverse" &&
          lookup.get(edit.ref, edit.runId)?.patch !== JSON.stringify(edit.patch)
        )
          return "conflict";
        if (
          edit.action === "add" &&
          (current.members.length >= maxRoster || memberById(current, edit.id))
        )
          return "invalid";
        if (conflicts(current, edit)) return "conflict";
      }
      const next = nextRun(edit);
      next.revision = revision + 1;
      const patch = inverse(current, next, edit);
      const count = (sinceCheckpoint.get(next.id) ?? 0) + 1;
      db.exec("BEGIN IMMEDIATE");
      try {
        if (next.deleted && !current?.deleted) outputs.withdraw(next.id);
        append.run(next.revision, id, body);
        if (request)
          rememberRequest.run(request.key, request.fingerprint, id, next.id, next.revision);
        if (edit.action === "reverse") consume.run(edit.ref);
        if (patch.parts.length) remember.run(id, next.id, JSON.stringify(patch));
        if (count === checkpointInterval) checkpoint(next, id);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
      revision = next.revision;
      runs.set(next.id, next);
      sinceCheckpoint.set(next.id, count % checkpointInterval);
      // Only publish after the edit, reversal and retry receipt are durable.
      publish?.(edit, current?.revision ?? 0);
      return "accepted";
    },
  };
}

export function attach(http, path = process.env.RUN_DB || resolve(".local/red.sqlite")) {
  const run = openRun(path);
  const streams = serveOutputs(http, run, path === resolve(".local/red.sqlite") ? 49764 : 0);
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });
  const send = (peer, data) => {
    if (peer.readyState === WebSocket.OPEN) peer.send(JSON.stringify(data));
  };
  const incremental = new WeakSet();
  const update = (edit, status) => {
    const changed = run.runs.get(target(edit));
    return {
      ...(changed.id === "red" ? { state: changed } : { others: [changed] }),
      id: edit.id,
      status,
    };
  };
  const publish = (edit, previous) => {
    streams.publish(target(edit));
    let full, compact;
    for (const peer of sockets.clients) {
      if (peer.readyState !== WebSocket.OPEN) continue;
      if (incremental.has(peer) && edit.action !== "create") {
        compact ??= JSON.stringify({
          id: edit.id,
          status: "accepted",
          delta: { previous, revision: run.revision, edit },
        });
        peer.send(compact);
      } else {
        full ??= JSON.stringify(update(edit, "accepted"));
        peer.send(full);
      }
    }
  };
  const presence = () => {
    for (const peer of sockets.clients) send(peer, { count: sockets.clients.size });
  };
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
    send(peer, {
      state: run.state,
      others: [...run.runs.values()].filter((r) => r.id !== "red"),
      protocol: editProtocol,
      head: run.revision,
    });
    presence();
    peer.on("message", (raw) => {
      let edit;
      try {
        edit = JSON.parse(raw.toString());
      } catch {
        return peer.close(1007);
      }
      if (edit === editProtocol) return incremental.add(peer);
      if (edit === "ping")
        return send(
          peer,
          incremental.has(peer) ? { pong: true, head: run.revision } : { pong: true },
        );
      let status;
      try {
        status = run.submit(edit, undefined, publish);
      } catch (error) {
        console.error("Run write failed", error);
        return peer.close(1011);
      }
      if (status === "invalid") return peer.close(1008);
      if (status === "accepted") return;
      if (!incremental.has(peer)) return send(peer, update(edit, status));
      const runId = target(edit);
      send(peer, { id: edit.id, status, runId, revision: run.runs.get(runId).revision });
    });
  });
  http.once("close", () => {
    for (const peer of sockets.clients) peer.terminate();
    sockets.close();
    run.close();
  });
  return apiMiddleware(http, run, publish, streams);
}
