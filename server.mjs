import { DatabaseSync } from "node:sqlite";
import { constants, zstdCompressSync, zstdDecompressSync } from "node:zlib";
import { createHash, randomBytes, randomUUID } from "node:crypto";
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
  // Invite links grant one run to a guest. Store only a hash of each secret.
  // A keyed request keeps its original reply so a retry returns the same link.
  db.exec(`CREATE TABLE IF NOT EXISTS shares(
      id TEXT PRIMARY KEY, secret TEXT UNIQUE NOT NULL, run TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('editor','viewer')), label TEXT NOT NULL,
      created INTEGER NOT NULL, revoked INTEGER
    ) STRICT;
    CREATE INDEX IF NOT EXISTS shares_by_run ON shares(run, created);
    CREATE TABLE IF NOT EXISTS share_requests(
      key TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, reply TEXT NOT NULL
    ) STRICT;`);
  const addShare = db.prepare("INSERT INTO shares VALUES(?,?,?,?,?,?,NULL)");
  const listShares = db.prepare(
    "SELECT id,run,role,label,created,revoked FROM shares WHERE run=? ORDER BY created,id",
  );
  const shareBySecret = db.prepare("SELECT id,run,role,label FROM shares WHERE secret=?");
  const shareById = db.prepare("SELECT id,run,role,label,created,revoked FROM shares WHERE id=?");
  const revokeShare = db.prepare("UPDATE shares SET revoked=? WHERE id=? AND revoked IS NULL");
  const shareReceipt = db.prepare("SELECT fingerprint,reply FROM share_requests WHERE key=?");
  const rememberShare = db.prepare("INSERT INTO share_requests VALUES(?,?,?)");
  const digest = (secret) => createHash("sha256").update(secret).digest("hex");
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
    // Returns the share and its secret once. A retried request with the same
    // key and input returns the original reply.
    invite(runId, role, label, request) {
      if (request) {
        const prior = shareReceipt.get(request.key);
        if (prior)
          return prior.fingerprint === request.fingerprint
            ? { status: "duplicate", ...JSON.parse(prior.reply) }
            : { status: "reused" };
      }
      const secret = randomBytes(24).toString("base64url");
      const share = { id: randomUUID(), run: runId, role, label, created: Date.now(), revoked: null };
      db.exec("BEGIN IMMEDIATE");
      try {
        addShare.run(share.id, digest(secret), runId, role, label, share.created);
        if (request)
          rememberShare.run(request.key, request.fingerprint, JSON.stringify({ share, secret }));
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
      return { status: "accepted", share, secret };
    },
    shares(runId) {
      return listShares.all(runId).map((row) => ({ ...row }));
    },
    revoke(runId, shareId) {
      const share = shareById.get(shareId);
      if (!share || share.run !== runId) return;
      revokeShare.run(Date.now(), shareId);
      return { ...shareById.get(shareId) };
    },
    // Resolve a presented secret to an active share for a run that still exists.
    grant(secret) {
      if (typeof secret !== "string" || !/^[\w-]{32}$/.test(secret)) return;
      const share = shareBySecret.get(digest(secret));
      if (!share) return;
      const current = shareById.get(share.id);
      const run = runs.get(share.run);
      if (current.revoked !== null || !run || run.deleted) return;
      return { ...share };
    },
    active(shareId) {
      const share = shareById.get(shareId);
      return !!share && share.revoked === null && !runs.get(share.run)?.deleted;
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

export const shareProtocol = "nuzlocke.share.";
// Close codes the client treats as final rather than as a dropped connection.
export const closeRevoked = 4403;
const loopback = ["127.0.0.1", "::1", "::ffff:127.0.0.1"];

export function attach(http, path = process.env.RUN_DB || resolve(".local/red.sqlite")) {
  const run = openRun(path);
  const streams = serveOutputs(http, run, path === resolve(".local/red.sqlite") ? 49764 : 0);
  // Owners see every run. A guest peer sees one run through its share and
  // tracks its own head, because global revisions skip other runs' edits.
  const peers = new Map();
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: 4 * 1024 * 1024,
    handleProtocols: (offered) => [...offered].find((p) => p.startsWith(shareProtocol)) ?? false,
  });
  const send = (peer, data) => {
    if (peer.readyState === WebSocket.OPEN) peer.send(JSON.stringify(data));
  };
  const incremental = new WeakSet();
  const visible = (access, runId) => access.role === "owner" || access.run === runId;
  const update = (edit, status) => {
    const changed = run.runs.get(target(edit));
    return {
      ...(changed.id === "red" ? { state: changed } : { others: [changed] }),
      id: edit.id,
      status,
    };
  };
  // Owners see everyone, with each guest's run. A guest sees the owners and the
  // other guests of its own run. Each list marks the recipient's own entry.
  const presence = () => {
    for (const [peer, access] of peers) {
      const people = [];
      for (const [other, them] of peers) {
        if (access.role !== "owner" && them.role !== "owner" && them.run !== access.run) continue;
        people.push({
          name: them.name,
          role: them.role,
          ...(them.run && access.role === "owner" ? { run: them.run } : {}),
          ...(other === peer ? { self: true } : {}),
        });
      }
      send(peer, { count: people.length, people });
    }
  };
  // Remove a guest whose share no longer grants access. Its pending edits stay
  // in that browser so the person can recover them privately.
  const expel = (peer) => {
    peers.delete(peer);
    peer.close(closeRevoked, "Access revoked");
  };
  const publish = (edit, previous) => {
    const runId = target(edit);
    streams.publish(runId);
    let full, compact;
    for (const [peer, access] of peers) {
      if (peer.readyState !== WebSocket.OPEN || !visible(access, runId)) continue;
      if (access.role !== "owner") {
        if (!run.active(access.share)) {
          expel(peer);
          continue;
        }
        if (!incremental.has(peer)) continue;
        // A create is owner-only, so a guest only ever receives deltas.
        peer.send(
          JSON.stringify({
            id: edit.id,
            status: "accepted",
            after: access.head,
            delta: { previous, revision: run.revision, edit },
          }),
        );
        access.head = run.revision;
        continue;
      }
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
  const revoke = (shareId) => {
    for (const [peer, access] of peers) if (access.share === shareId) expel(peer);
    presence();
  };
  http.on("upgrade", (req, socket, head) => {
    if (req.url !== "/sync") return;
    const origin = req.headers.origin;
    const host = req.headers.host;
    const offered = req.headers["sec-websocket-protocol"]
      ?.split(",")
      .map((p) => p.trim())
      .find((p) => p.startsWith(shareProtocol));
    if (offered) {
      // A guest must open the page from the same origin it syncs with.
      let same = false;
      try {
        same = new URL(origin).host === host;
      } catch {}
      if (!same) return socket.destroy();
      const share = run.grant(offered.slice(shareProtocol.length));
      return sockets.handleUpgrade(req, socket, head, (peer) => {
        // Accept, then close with a final code so the client stops retrying.
        if (!share) return peer.close(closeRevoked, "Access revoked");
        sockets.emit("connection", peer, {
          role: share.role,
          name: share.label,
          run: share.run,
          share: share.id,
          head: run.runs.get(share.run).revision,
        });
      });
    }
    // Never accept cross-site or remote owner connections.
    const allowed = [
      `http://localhost:${http.address().port}`,
      `http://127.0.0.1:${http.address().port}`,
      "https://v2.nuzlocke-generator.localhost",
    ];
    if (
      !loopback.includes(req.socket.remoteAddress) ||
      !allowed.includes(origin) ||
      (new URL(origin).host !== host && origin !== allowed[2])
    )
      return socket.destroy();
    sockets.handleUpgrade(req, socket, head, (peer) =>
      sockets.emit("connection", peer, { role: "owner", name: "Owner" }),
    );
  });
  sockets.on("connection", (peer, access) => {
    peers.set(peer, access);
    peer.on("error", () => peer.terminate());
    peer.on("close", () => {
      peers.delete(peer);
      presence();
    });
    if (access.role === "owner") {
      // Keep state for existing single-run clients while they finish syncing.
      send(peer, {
        state: run.state,
        others: [...run.runs.values()].filter((r) => r.id !== "red"),
        protocol: editProtocol,
        head: run.revision,
      });
    } else {
      send(peer, {
        scope: { run: access.run, role: access.role },
        others: [run.runs.get(access.run)],
        protocol: editProtocol,
        head: access.head,
      });
    }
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
          !incremental.has(peer)
            ? { pong: true }
            : { pong: true, head: access.role === "owner" ? run.revision : access.head },
        );
      if (access.role !== "owner") {
        if (!run.active(access.share)) return expel(peer);
        if (!edit || typeof edit !== "object" || typeof edit.id !== "string")
          return peer.close(1008);
        const runId = edit.action === "create" ? undefined : target(edit);
        // Guests may edit their run, but never create, delete or restore runs.
        if (
          access.role !== "editor" ||
          runId !== access.run ||
          ["create", "delete", "restore"].includes(edit.action)
        )
          return send(peer, {
            id: edit.id,
            status: "forbidden",
            runId: access.run,
            revision: run.runs.get(access.run).revision,
          });
      }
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
  return apiMiddleware(http, run, publish, streams, revoke);
}
