import { DatabaseSync } from "node:sqlite";
import { constants, zstdCompressSync, zstdDecompressSync } from "node:zlib";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { WebSocketServer, WebSocket } from "ws";
import { outputStore, serveOutputs } from "./stream-server.mjs";
import { apiMiddleware } from "./http-api.mjs";
import { access, owned, ownerKey, superuser, visible } from "./access.mjs";
export { access, owned, ownerKey, superuser, visible };
import { inverse } from "./src/reverse.ts";
import { memberById } from "./src/positions.ts";
import { initial } from "./src/run.ts";
import { editProtocol } from "./src/publication.ts";
import { readCursor, readIdentity } from "./src/presence.ts";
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
  // A Soul Link is a pair of view links, one to each run. Each side keeps the
  // secret that opens its partner, for that run's owner alone.
  db.exec(`CREATE TABLE IF NOT EXISTS soul_links(
      share TEXT PRIMARY KEY, partner TEXT, secret TEXT
    ) STRICT;`);
  const addLink = db.prepare("INSERT INTO soul_links VALUES(?,?,?)");
  const claimLink = db.prepare("UPDATE soul_links SET partner=?, secret=? WHERE share=?");
  const linkById = db.prepare("SELECT partner,secret FROM soul_links WHERE share=?");
  const linkOf = db.prepare(`SELECT s.id AS share,l.partner,l.secret,s.created
    FROM shares s JOIN soul_links l ON l.share=s.id
    WHERE s.run=? AND s.revoked IS NULL AND l.partner IS NOT NULL`);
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
  // On a hosted server, each run belongs to the owner key that created it.
  // Runs with no row, such as Red, belong only to a local superuser.
  db.exec(
    "CREATE TABLE IF NOT EXISTS run_owners(run TEXT PRIMARY KEY, owner TEXT NOT NULL) STRICT",
  );
  const ownerOf = db.prepare("SELECT owner FROM run_owners WHERE run=?");
  const claim = db.prepare("INSERT INTO run_owners VALUES(?,?)");
  const outputs = outputStore(db);
  const receipt = db.prepare("SELECT * FROM api_requests WHERE key=?");
  const rememberRequest = db.prepare("INSERT INTO api_requests VALUES(?,?,?,?,?)");
  const history = db.prepare(
    `SELECT revision, id, body FROM edits WHERE revision > ? AND ${subject} = ? ORDER BY revision LIMIT 100`,
  );
  const byId = db.prepare("SELECT body FROM edits WHERE id=?");
  // An edit to a Pokémon someone deleted needs review. One to an unknown ID is a mistake.
  const removed = db.prepare(`SELECT 1 FROM edits WHERE ${subject} = ?
    AND (json_extract(body, '$.action') = 'remove' AND json_extract(body, '$.member') = ?2
      OR json_extract(body, '$.action') = 'removeMany'
        AND EXISTS (SELECT 1 FROM json_each(edits.body, '$.members') WHERE value = ?2)
      OR json_extract(body, '$.action') = 'update' AND instr(body, ?2)) LIMIT 1`);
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
    invite(runId, role, label, request, link = false) {
      if (request) {
        const prior = shareReceipt.get(request.key);
        if (prior)
          return prior.fingerprint === request.fingerprint
            ? { status: "duplicate", ...JSON.parse(prior.reply) }
            : { status: "reused" };
      }
      const secret = randomBytes(24).toString("base64url");
      const share = { id: randomUUID(), run: runId, role, label, created: Date.now(), revoked: null, ...(link && { link }) };
      db.exec("BEGIN IMMEDIATE");
      try {
        addShare.run(share.id, digest(secret), runId, role, label, share.created);
        if (link) addLink.run(share.id, null, null);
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
      return listShares
        .all(runId)
        .map((row) => ({ ...row, ...(linkById.get(row.id) && { link: true }) }));
    },
    // The active Soul Link of a run: its partner and the secret that opens it.
    link(runId) {
      const mine = linkOf.get(runId);
      return mine && linkOf.get(mine.partner)?.partner === runId ? { ...mine } : undefined;
    },
    // Accept a Soul Link invite on behalf of runId, and give a view link back.
    join(runId, secret) {
      const found = shareBySecret.get(digest(secret));
      const share = found && shareById.get(found.id);
      const invite = share && linkById.get(share.id);
      if (!invite || share.revoked !== null || !runs.has(share.run) || runs.get(share.run).deleted)
        return { status: "missing" };
      if (share.run === runId) return { status: "self" };
      const mine = this.link(runId);
      if (invite.partner === runId && mine?.partner === share.run)
        return { status: "duplicate", link: mine };
      if (invite.partner) return { status: "used" };
      if (mine || this.link(share.run)) return { status: "linked" };
      const reply = randomBytes(24).toString("base64url");
      const id = randomUUID();
      db.exec("BEGIN IMMEDIATE");
      try {
        addShare.run(id, digest(reply), runId, "viewer", "Soul Link", Date.now());
        addLink.run(id, share.run, secret);
        claimLink.run(runId, reply, share.id);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
      return { status: "accepted", link: this.link(runId) };
    },
    revoke(runId, shareId) {
      const share = shareById.get(shareId);
      if (!share || share.run !== runId) return;
      revokeShare.run(Date.now(), shareId);
      return { ...shareById.get(shareId), ...(linkById.get(shareId) && { link: true }) };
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
    // The SHA-256 of an owner key, or undefined for a run no key owns.
    owner(runId) {
      return ownerOf.get(runId)?.owner;
    },
    ownerHash: digest,
    // `expected` is the run revision an HTTP caller read before building the edit.
    submit(edit, request, publish, owner, expected) {
      if (!validChange(edit)) return "invalid";
      const { id, member, field, value, base } = edit;
      const body = JSON.stringify(
        edit.action || edit.runId ? edit : { id, member, field, value, base },
      );
      const existing = byId.get(id);
      if (existing) return existing.body === body ? "duplicate" : "invalid";
      const current = runs.get(target(edit));
      if (expected !== undefined && edit.action !== "create" && current?.revision !== expected)
        return "stale";
      if (edit.action !== "create") {
        if (!current) return "invalid";
        if (!edit.action && !memberById(current, edit.member))
          return byId.get(edit.member) || removed.get(edit.runId ?? "red", edit.member) ? "conflict" : "invalid";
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
        if (owner && edit.action === "create") claim.run(next.id, owner);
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
export const ownerProtocol = "nuzlocke.owner.";
// Close codes the client treats as final rather than as a dropped connection.
export const closeRevoked = 4403;
const loopback = ["127.0.0.1", "::1", "::ffff:127.0.0.1"];
// OBS sources need this machine's loopback viewer, so a hosted server has none.
const noOutputs = { publish() {}, describe: () => ({ available: false }) };

// `database` selects Postgres instead of the SQLite file at `path`, as
// { url, schema? }. A hosted server uses DATABASE_URL when it is set.
export function attach(
  http,
  path = process.env.RUN_DB || resolve(".local/red.sqlite"),
  options = {},
) {
  const { hosted = process.env.HOSTED === "1" } = options;
  // A hosted server takes both from the environment. Instances that share a
  // database tell each other about writes over Redis. Passing `database`
  // explicitly never picks up the environment's relay.
  const fromEnvironment = !("database" in options) && hosted && !!process.env.DATABASE_URL;
  const database = fromEnvironment ? { url: process.env.DATABASE_URL } : options.database;
  const relayConfig =
    options.relay ??
    (fromEnvironment && process.env.KV_URL
      ? { url: process.env.KV_URL, channel: "nuzlocke:events" }
      : undefined);
  let run, streams, relay;
  // A hosted instance can outlive a failed first connection, such as a reset
  // during a cold start, so a failed open is retried by the next request.
  let opening;
  const open = () =>
    (opening ??= start().catch((error) => {
      opening = undefined;
      throw error;
    }));
  const start = () => database
    ? import("./pg-store.mjs")
        .then(({ openPostgres }) => openPostgres(database))
        .then(async (store) => {
          run = store;
          streams = noOutputs;
          if (relayConfig) {
            const { openRelay } = await import("./relay.mjs");
            relay = await openRelay(relayConfig).catch(async (error) => {
              await store.close();
              throw error;
            });
            connectRelay();
          }
        })
    : Promise.resolve();
  // Start now, and keep a failure from going unhandled before a request arrives.
  open().catch((error) => console.error("Run store unavailable", error));
  if (!database) {
    run = openRun(path);
    streams = hosted
      ? noOutputs
      : serveOutputs(http, run, path === resolve(".local/red.sqlite") ? 49764 : 0);
  }
  // A scoped peer tracks its own head, because global revisions skip the
  // edits of runs it cannot see.
  const peers = new Map();
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: 4 * 1024 * 1024,
    handleProtocols: (offered) =>
      [...offered].find((p) => p.startsWith(shareProtocol) || p.startsWith(ownerProtocol)) ??
      false,
  });
  const send = (peer, data) => {
    if (peer.readyState === WebSocket.OPEN) peer.send(JSON.stringify(data));
  };
  const incremental = new WeakSet();
  const can = (a, runId) => visible(run, a, runId);
  const update = (edit, status) => {
    const changed = run.runs.get(target(edit));
    return {
      ...(changed.id === "red" ? { state: changed } : { others: [changed] }),
      id: edit.id,
      status,
    };
  };
  // Whether a can see b in its presence list.
  const sees = (a, b) => {
    if (superuser(a)) return true;
    if (a.role === "owner")
      return b.role === "owner" ? !superuser(b) && b.owner === a.owner : can(a, b.run);
    return b.role === "owner" ? can(b, a.run) : b.run === a.run;
  };
  // `announce` also tells other instances who is connected here.
  let closing = false;
  const presence = (announce = true) => {
    // Sockets still closing after shutdown must not read the closed store.
    if (closing) return;
    const elsewhere = relay?.elsewhere() ?? [];
    for (const [peer, a] of peers) {
      const people = [];
      for (const [other, b] of [...peers, ...elsewhere.map((b) => [undefined, b])]) {
        if (!sees(a, b)) continue;
        people.push({
          id: b.id,
          // A chosen name wins over the invite's label.
          name: b.identity?.name || b.name,
          role: b.role,
          ...(b.identity ? { icon: b.identity.icon, shiny: b.identity.shiny } : {}),
          ...(b.run && a.role === "owner" ? { run: b.run } : {}),
          ...(b.share && a.role === "owner" ? { share: b.share } : {}),
          ...(other === peer ? { self: true } : {}),
        });
      }
      send(peer, { count: people.length, people });
    }
    if (announce && relay)
      relay.present(
        [...peers.values()].map(({ id, name, role, run, owner, share, identity }) => ({
          id, name, role, run, owner, share, identity,
        })),
      );
  };
  // Pass a pointer on to everyone who can see its sender and its run. Pointers
  // are never stored: a lost one is replaced by the next.
  const point = (from, message, here) => {
    const runId = message.cursor.run;
    const raw = JSON.stringify(message);
    for (const [peer, b] of peers) {
      if (peer === here || b.id === from.id || peer.readyState !== WebSocket.OPEN) continue;
      if (!sees(b, from) || (runId !== undefined && !can(b, runId))) continue;
      peer.send(raw);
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
    for (const [peer, a] of peers) {
      if (peer.readyState !== WebSocket.OPEN) continue;
      if (a.share && !run.active(a.share)) {
        if (a.run === runId) expel(peer);
        continue;
      }
      if (!can(a, runId)) continue;
      if (!superuser(a)) {
        if (!incremental.has(peer)) continue;
        const current = run.runs.get(runId);
        peer.send(
          JSON.stringify({
            id: edit.id,
            status: "accepted",
            after: a.head,
            ...(edit.action === "create"
              ? { others: [current] }
              : { delta: { previous, revision: run.revision, edit } }),
          }),
        );
        a.head = run.revision;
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
  const expelShare = (shareId) => {
    for (const [peer, a] of peers) if (a.share === shareId) expel(peer);
    presence();
  };
  const revoke = (shareId) => {
    expelShare(shareId);
    relay?.share();
  };
  // Tell a run's owners that its Soul Link began or ended, so they look it up.
  const notifyLink = (runId) => {
    for (const [peer, a] of peers)
      if (a.role === "owner" && can(a, runId)) send(peer, { link: { run: runId } });
  };
  const linked = (...runIds) => {
    runIds.forEach(notifyLink);
    relay?.share();
  };
  // A local write is published here, then announced to other instances.
  const committed = (edit, previous) => {
    publish(edit, previous);
    relay?.edit();
  };
  // Catch up at most once at a time; a burst of announcements needs one more pass.
  let refreshing, again;
  const refreshSoon = () => {
    if (refreshing) return void (again = true);
    refreshing = run
      .refresh()
      .catch((error) => console.error("Catch-up failed", error))
      .finally(() => {
        refreshing = undefined;
        if (again) (again = false), refreshSoon();
      });
  };
  function connectRelay() {
    run.listen("edit", publish);
    run.listen("share", (row) => {
      if (row.revoked !== null) expelShare(row.id);
      if (row.link) notifyLink(row.run);
    });
    relay.on("edit", refreshSoon);
    relay.on("share", refreshSoon);
    relay.on("presence", () => presence(false));
    relay.on("cursor", ({ person, cursor }) => person && cursor && point(person, { cursor }));
  }
  http.on("upgrade", (req, socket, head) => {
    if (req.url !== "/sync") return;
    socket.on("error", () => socket.destroy());
    open()
      .then(() => run.refresh?.())
      .then(
        () => upgrade(req, socket, head),
        (error) => {
          console.error("Run store unavailable", error);
          socket.destroy();
        },
      );
  });
  const upgrade = (req, socket, head) => {
    const origin = req.headers.origin;
    const host = req.headers.host;
    const offered = req.headers["sec-websocket-protocol"]
      ?.split(",")
      .map((p) => p.trim())
      .find((p) => p.startsWith(shareProtocol) || p.startsWith(ownerProtocol));
    if (offered) {
      // A keyed client must open the page from the same origin it syncs with.
      let same = false;
      try {
        same = new URL(origin).host === host;
      } catch {}
      if (!same) return socket.destroy();
      if (offered.startsWith(ownerProtocol)) {
        const key = ownerKey(offered.slice(ownerProtocol.length));
        if (!key) return socket.destroy();
        const a = access(run, "owner", { owner: run.ownerHash(key) });
        a.head = Math.max(0, ...owned(run, a).map((r) => r.revision));
        return sockets.handleUpgrade(req, socket, head, (peer) =>
          sockets.emit("connection", peer, a),
        );
      }
      const share = run.grant(offered.slice(shareProtocol.length));
      return sockets.handleUpgrade(req, socket, head, (peer) => {
        // Accept, then close with a final code so the client stops retrying.
        if (!share) return peer.close(closeRevoked, "Access revoked");
        sockets.emit(
          "connection",
          peer,
          access(run, share.role, {
            name: share.label,
            run: share.run,
            share: share.id,
            head: run.runs.get(share.run).revision,
          }),
        );
      });
    }
    // A hosted server has no superuser. Locally, never accept cross-site or
    // remote superuser connections.
    const allowed = [
      `http://localhost:${http.address()?.port}`,
      `http://127.0.0.1:${http.address()?.port}`,
      "https://v2.nuzlocke-generator.localhost",
    ];
    if (
      hosted ||
      !loopback.includes(req.socket.remoteAddress) ||
      !allowed.includes(origin) ||
      (new URL(origin).host !== host && origin !== allowed[2])
    )
      return socket.destroy();
    sockets.handleUpgrade(req, socket, head, (peer) =>
      sockets.emit("connection", peer, access(run, "owner")),
    );
  };
  sockets.on("connection", (peer, a) => {
    a.id = randomUUID();
    peers.set(peer, a);
    peer.on("error", () => peer.terminate());
    peer.on("close", () => {
      peers.delete(peer);
      presence();
    });
    if (superuser(a)) {
      // Keep state for existing single-run clients while they finish syncing.
      send(peer, {
        state: run.state,
        others: [...run.runs.values()].filter((r) => r.id !== "red"),
        protocol: editProtocol,
        head: run.revision,
      });
    } else {
      send(peer, {
        scope: a.role === "owner" ? { role: "owner" } : { run: a.run, role: a.role },
        others: owned(run, a),
        protocol: editProtocol,
        head: a.head,
      });
    }
    presence();
    // Handle each peer's messages in order, even when a write has to wait.
    let pending = Promise.resolve();
    peer.on("message", (raw) => {
      pending = pending
        .then(() => receive(raw))
        .catch((error) => {
          console.error("Sync message failed", error);
          peer.close(1011);
        });
    });
    const receive = async (raw) => {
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
            : { pong: true, head: superuser(a) ? run.revision : a.head },
        );
      if (a.share && !run.active(a.share)) return expel(peer);
      // Presence: who this person is, and where their pointer is.
      if (edit && typeof edit === "object" && "identity" in edit) {
        const identity = readIdentity(edit.identity);
        if (!identity) return peer.close(1008);
        if (JSON.stringify(identity) === JSON.stringify(a.identity)) return;
        a.identity = identity;
        return presence();
      }
      if (edit && typeof edit === "object" && "cursor" in edit) {
        const now = Date.now();
        // At most about 30 a second; the rest are dropped.
        if (now - (a.pointed ?? 0) < 30) return;
        a.pointed = now;
        if (edit.cursor === null) {
          const gone = { cursor: { id: a.id, gone: true } };
          point(a, gone, peer);
          return relay?.cursor(a, gone.cursor);
        }
        const cursor = readCursor(edit.cursor);
        if (!cursor) return peer.close(1008);
        if (!can(a, cursor.run)) return;
        const message = { cursor: { id: a.id, ...cursor } };
        point(a, message, peer);
        return relay?.cursor(a, message.cursor);
      }
      if (!superuser(a)) {
        if (!edit || typeof edit !== "object" || typeof edit.id !== "string")
          return peer.close(1008);
        const runId = edit.action === "create" ? undefined : target(edit);
        // Owners may create runs and edit their own. Guests may edit their
        // run, but never create, delete or restore runs.
        const allowed =
          a.role === "owner"
            ? runId === undefined || can(a, runId)
            : a.role === "editor" &&
              runId === a.run &&
              !["create", "delete", "restore"].includes(edit.action);
        if (!allowed) {
          const replyRun = a.run ?? runId ?? edit.id;
          return send(peer, {
            id: edit.id,
            status: "forbidden",
            runId: replyRun,
            revision: can(a, replyRun) ? run.runs.get(replyRun).revision : 0,
          });
        }
      }
      let status;
      try {
        status = await run.submit(edit, undefined, committed, a.owner);
      } catch (error) {
        console.error("Run write failed", error);
        return peer.close(1011);
      }
      if (status === "invalid") return peer.close(1008);
      if (status === "accepted") return;
      if (!incremental.has(peer)) return send(peer, update(edit, status));
      const runId = target(edit);
      send(peer, {
        id: edit.id,
        status,
        runId,
        revision: can(a, runId) ? run.runs.get(runId).revision : 0,
      });
    };
  });
  http.once("close", () => {
    closing = true;
    for (const peer of sockets.clients) peer.terminate();
    sockets.close();
    opening?.then(() => Promise.all([relay?.close(), run.close()]), () => {});
  });
  // HTTP callers authenticate the same way: a local superuser where allowed,
  // otherwise an owner key as a bearer token.
  const authorize = (req, isLocal) => {
    const bearer = /^Bearer (\S+)$/.exec(req.headers.authorization ?? "")?.[1];
    if (bearer !== undefined) {
      const key = ownerKey(bearer);
      if (!key) return;
      return access(run, "owner", { owner: run.ownerHash(key) });
    }
    if (!hosted && isLocal) return access(run, "owner");
  };
  let api;
  const handler = () =>
    (api ??= open().then(
      () => apiMiddleware(http, run, committed, streams, revoke, authorize, hosted, linked),
      (error) => {
        api = undefined;
        throw error;
      },
    ));
  const middleware = (req, res, next) =>
    handler().then(
      (handle) => handle(req, res, next),
      () => {
        if (!req.url?.startsWith("/api/")) return next();
        res.statusCode = 503;
        res.end(JSON.stringify({ error: "Run store unavailable." }));
      },
    );
  // Lets a host wait for the store before it accepts traffic.
  Object.defineProperty(middleware, "ready", { get: open });
  return middleware;
}
