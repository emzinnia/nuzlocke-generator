// The hosted run store. It keeps the same contract as openRun in server.mjs:
// one global, gap-free revision order, durable receipts and reversals, and
// checkpoints. Several server instances can share one database, so each one
// catches up from the edit log before it validates a write, and writes are
// serialized by a transaction-scoped advisory lock.
import pg from "pg";
import { constants, zstdCompressSync, zstdDecompressSync } from "node:zlib";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { inverse } from "./src/reverse.ts";
import { memberById } from "./src/positions.ts";
import { initial } from "./src/run.ts";
import { changedRun, conflicts, createRun, target, validChange, maxRoster } from "./src/library.ts";

const checkpointInterval = 128;
// Any constant works, as long as every writer uses the same one.
const writeLock = 0x6e757a;
const bigint = 20;
const types = {
  getTypeParser: (oid, format) =>
    oid === bigint ? Number : pg.types.getTypeParser(oid, format),
};

const schemaSql = `
  CREATE TABLE IF NOT EXISTS edits(
    revision bigint PRIMARY KEY, id text UNIQUE NOT NULL, run text NOT NULL,
    body text NOT NULL, owner text);
  CREATE INDEX IF NOT EXISTS edits_by_run ON edits(run, revision);
  CREATE TABLE IF NOT EXISTS run_checkpoints(
    run text PRIMARY KEY, revision bigint NOT NULL, edit text NOT NULL, payload bytea NOT NULL);
  CREATE TABLE IF NOT EXISTS api_requests(
    key text PRIMARY KEY, fingerprint text NOT NULL, edit text NOT NULL,
    run text NOT NULL, revision bigint NOT NULL);
  CREATE TABLE IF NOT EXISTS reversals(id text PRIMARY KEY, run text NOT NULL, patch text NOT NULL);
  CREATE TABLE IF NOT EXISTS shares(
    id text PRIMARY KEY, secret text UNIQUE NOT NULL, run text NOT NULL,
    role text NOT NULL CHECK(role IN ('editor','viewer')), label text NOT NULL,
    created bigint NOT NULL, revoked bigint, version bigint NOT NULL);
  ALTER TABLE shares ADD COLUMN IF NOT EXISTS link boolean;
  ALTER TABLE shares ADD COLUMN IF NOT EXISTS partner text;
  ALTER TABLE shares ADD COLUMN IF NOT EXISTS partner_secret text;
  CREATE TABLE IF NOT EXISTS share_requests(
    key text PRIMARY KEY, fingerprint text NOT NULL, reply text NOT NULL);`;

const digest = (secret) => createHash("sha256").update(secret).digest("hex");

function compress(run) {
  return zstdCompressSync(JSON.stringify(run), {
    params: { [constants.ZSTD_c_compressionLevel]: 1, [constants.ZSTD_c_checksumFlag]: 1 },
  });
}
function decode(id, row) {
  try {
    const run = JSON.parse(zstdDecompressSync(row.payload).toString());
    if (run.id === id && run.revision === row.revision) return run;
  } catch {
    // A damaged cache can always be rebuilt from the full log.
  }
}

// { url } connects to Postgres. { schema } keeps a test's tables apart.
export async function openPostgres(options = {}) {
  const { url, schema, pool: given } = options;
  const pool =
    given ??
    new pg.Pool({
      connectionString: url,
      types,
      max: 5,
      ...(schema ? { options: "-c search_path=" + schema } : {}),
    });
  try {
    return await openWith(pool, options);
  } catch (error) {
    // A failed open must not leave connections behind, since the caller retries.
    if (!given) await pool.end().catch(() => {});
    throw error;
  }
}

async function openWith(pool, { schema, pool: given, checkpointEvery = checkpointInterval }) {
  if (schema) await pool.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
  await pool.query(schemaSql);

  const runs = new Map([["red", initial()]]);
  const owners = new Map();
  const shares = new Map(); // id → row, including the secret's hash
  const bySecret = new Map();
  const sinceCheckpoint = new Map();
  let revision = 0;
  let shareVersion = 0;
  // Told about writes this instance learns from the database rather than
  // makes itself, so it can pass them on to its own connections.
  const listeners = { edit: () => {}, share: () => {} };
  let loaded = false;

  // Apply committed edits in revision order. Gaps never appear, because
  // every write holds the lock until it commits.
  function apply(row) {
    const edit = JSON.parse(row.body);
    const previous = runs.get(target(edit))?.revision ?? 0;
    const next =
      edit.action === "create" ? createRun(edit) : changedRun(runs.get(target(edit)), edit);
    next.revision = row.revision;
    runs.set(next.id, next);
    if (row.owner) owners.set(next.id, row.owner);
    sinceCheckpoint.set(next.id, (sinceCheckpoint.get(next.id) ?? 0) + 1);
    revision = row.revision;
    if (loaded) listeners.edit(edit, previous);
  }
  function remember(row, learned = loaded) {
    shares.set(row.id, row);
    bySecret.set(row.secret, row.id);
    shareVersion = Math.max(shareVersion, row.version);
    if (learned) listeners.share(row);
  }
  // One round trip: new edits, changed shares, and any already-stored edits
  // among `ids`, which a write uses to detect retries.
  async function catchUp(client = pool, ids = []) {
    const { rows } = await client.query(
      `SELECT
        (SELECT coalesce(json_agg(e ORDER BY e.revision), '[]') FROM
          (SELECT revision,id,body,owner FROM edits WHERE revision > $1) e) AS edits,
        (SELECT coalesce(json_agg(s), '[]') FROM shares s WHERE version > $2) AS shares,
        (SELECT coalesce(json_agg(k), '[]') FROM
          (SELECT id,body FROM edits WHERE id = ANY($3)) k) AS known`,
      [revision, shareVersion, ids],
    );
    for (const row of rows[0].edits) apply(row);
    for (const row of rows[0].shares) remember(row);
    return rows[0].known;
  }

  // Load each run from its checkpoint, then replay only its newer edits.
  {
    const cached = await pool.query(`SELECT c.run,c.revision,c.payload FROM run_checkpoints c
      JOIN edits e ON e.revision=c.revision AND e.id=c.edit`);
    const start = new Map();
    for (const row of cached.rows) {
      const run = decode(row.run, row);
      if (run) {
        runs.set(row.run, run);
        start.set(row.run, row.revision);
        revision = Math.max(revision, row.revision);
        sinceCheckpoint.set(row.run, 0);
      }
    }
    const created = await pool.query(
      "SELECT run, owner FROM edits WHERE owner IS NOT NULL",
    );
    for (const row of created.rows) owners.set(row.run, row.owner);
    const top = revision;
    // A run whose checkpoint failed to decode replays from its first edit.
    const damaged = cached.rows.map((r) => r.run).filter((run) => !start.has(run));
    const tail = await pool.query(
      `SELECT revision,id,run,body,owner FROM edits e
       WHERE e.run = ANY($1) OR e.revision > coalesce(
         (SELECT c.revision FROM run_checkpoints c WHERE c.run = e.run), 0)
       ORDER BY revision`,
      [damaged],
    );
    for (const row of tail.rows) {
      if (row.revision <= (start.get(row.run) ?? 0)) continue;
      apply(row);
    }
    revision = Math.max(revision, top);
    const all = await pool.query("SELECT * FROM shares");
    for (const row of all.rows) remember(row);
    loaded = true;
  }

  // Calls that read or change the in-memory mirror run one at a time, in the
  // order they were made.
  let queue = Promise.resolve();
  const serial = (task) => {
    const result = queue.then(task);
    queue = result.catch(() => {});
    return result;
  };
  async function transaction(work, ids) {
    const client = await pool.connect();
    try {
      await client.query(`BEGIN; SELECT pg_advisory_xact_lock(${writeLock})`);
      const known = await catchUp(client, ids);
      const result = await work(client, known);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }
  const publicShare = ({ id, run, role, label, created, revoked, link }) => ({
    id,
    run,
    role,
    label,
    created,
    revoked,
    ...(link && { link: true }),
  });
  // Each side of a Soul Link holds the secret that opens its partner.
  function linkOf(runId) {
    const side = (id) =>
      [...shares.values()].find((s) => s.run === id && s.revoked === null && s.link && s.partner);
    const mine = side(runId);
    if (!mine || side(mine.partner)?.partner !== runId) return;
    return {
      share: mine.id,
      partner: mine.partner,
      secret: mine.partner_secret,
      created: mine.created,
    };
  }

  return {
    runs,
    // OBS sources only exist on a local server.
    outputs: {
      withdraw() {},
      receipt() {},
    },
    get revision() {
      return revision;
    },
    get state() {
      return runs.get("red");
    },
    // `edit(edit, previous)` and `share(row)` hear about writes from other instances.
    listen(type, handler) {
      listeners[type] = handler;
    },
    // Pick up edits and share changes that other instances committed.
    refresh() {
      return serial(() => catchUp());
    },
    async close() {
      await queue;
      if (!given) await pool.end();
    },
    async receipt(key) {
      const { rows } = await pool.query("SELECT * FROM api_requests WHERE key=$1", [key]);
      return rows[0];
    },
    invite(runId, role, label, request, link = false) {
      return serial(() =>
        transaction(async (client) => {
          if (request) {
            const { rows } = await client.query(
              "SELECT fingerprint,reply FROM share_requests WHERE key=$1",
              [request.key],
            );
            if (rows[0])
              return rows[0].fingerprint === request.fingerprint
                ? { status: "duplicate", ...JSON.parse(rows[0].reply) }
                : { status: "reused" };
          }
          const secret = randomBytes(24).toString("base64url");
          const share = {
            id: randomUUID(),
            run: runId,
            role,
            label,
            created: Date.now(),
            revoked: null,
            ...(link && { link }),
          };
          const version = shareVersion + 1;
          await client.query("INSERT INTO shares VALUES($1,$2,$3,$4,$5,$6,NULL,$7,$8)", [
            share.id,
            digest(secret),
            runId,
            role,
            label,
            share.created,
            version,
            link || null,
          ]);
          if (request)
            await client.query("INSERT INTO share_requests VALUES($1,$2,$3)", [
              request.key,
              request.fingerprint,
              JSON.stringify({ share, secret }),
            ]);
          return { status: "accepted", share, secret, version };
        }).then((result) => {
          if (result.version)
            remember(
              { ...result.share, secret: digest(result.secret), version: result.version },
              false,
            );
          delete result.version;
          return result;
        }),
      );
    },
    shares(runId) {
      return [...shares.values()]
        .filter((s) => s.run === runId)
        .sort((a, b) => a.created - b.created || a.id.localeCompare(b.id))
        .map(publicShare);
    },
    link: linkOf,
    join(runId, secret) {
      return serial(() =>
        transaction(async (client) => {
          const share = shares.get(bySecret.get(digest(secret)));
          const run = share && runs.get(share.run);
          if (!share?.link || share.revoked !== null || !run || run.deleted)
            return { status: "missing" };
          if (share.run === runId) return { status: "self" };
          const mine = linkOf(runId);
          if (share.partner === runId && mine?.partner === share.run)
            return { status: "duplicate", link: mine };
          if (share.partner) return { status: "used" };
          if (mine || linkOf(share.run)) return { status: "linked" };
          const reply = randomBytes(24).toString("base64url");
          const version = shareVersion + 1;
          const back = await client.query(
            `INSERT INTO shares VALUES($1,$2,$3,'viewer','Soul Link',$4,NULL,$5,true,$6,$7)
             RETURNING *`,
            [randomUUID(), digest(reply), runId, Date.now(), version, share.run, secret],
          );
          const claimed = await client.query(
            "UPDATE shares SET partner=$1, partner_secret=$2, version=$3 WHERE id=$4 RETURNING *",
            [runId, reply, version + 1, share.id],
          );
          return { status: "accepted", rows: [back.rows[0], claimed.rows[0]] };
        }).then(({ rows, ...result }) => {
          if (!rows) return result;
          for (const row of rows) remember(row, false);
          return { ...result, link: linkOf(runId) };
        }),
      );
    },
    revoke(runId, shareId) {
      return serial(() =>
        transaction(async (client) => {
          const share = shares.get(shareId);
          if (!share || share.run !== runId) return;
          if (share.revoked !== null) return { row: share };
          const version = shareVersion + 1;
          const { rows } = await client.query(
            "UPDATE shares SET revoked=$1, version=$2 WHERE id=$3 RETURNING *",
            [Date.now(), version, shareId],
          );
          return { row: rows[0] };
        }).then((result) => {
          if (!result) return;
          remember(result.row, false);
          return publicShare(result.row);
        }),
      );
    },
    grant(secret) {
      if (typeof secret !== "string" || !/^[\w-]{32}$/.test(secret)) return;
      const share = shares.get(bySecret.get(digest(secret)));
      const run = share && runs.get(share.run);
      if (!share || share.revoked !== null || !run || run.deleted) return;
      const { id, run: runId, role, label } = share;
      return { id, run: runId, role, label };
    },
    active(shareId) {
      const share = shares.get(shareId);
      return !!share && share.revoked === null && !runs.get(share.run)?.deleted;
    },
    async reversal(runId, editId) {
      const { rows } = await pool.query("SELECT patch FROM reversals WHERE id=$1 AND run=$2", [
        editId,
        runId,
      ]);
      return rows[0] && JSON.parse(rows[0].patch);
    },
    async history(runId, after) {
      const { rows } = await pool.query(
        "SELECT revision,id,body FROM edits WHERE run=$1 AND revision > $2 ORDER BY revision LIMIT 100",
        [runId, after],
      );
      return rows.map(({ revision, id, body }) => {
        const { action, member, field, ref } = JSON.parse(body);
        return { revision, id, action: action ?? "set", member, field, ref };
      });
    },
    owner(runId) {
      return owners.get(runId);
    },
    ownerHash: digest,
    // `expected` is the run revision an HTTP caller read. A local server checks
    // it before submitting; here another instance may have written since.
    submit(edit, request, publish, owner, expected) {
      return serial(async () => {
        if (!validChange(edit)) return "invalid";
        const { id, member, field, value, base } = edit;
        const body = JSON.stringify(
          edit.action || edit.runId ? edit : { id, member, field, value, base },
        );
        let current, next;
        const status = await transaction(async (client, known) => {
          const existing = known.find((r) => r.id === id);
          if (existing) return existing.body === body ? "duplicate" : "invalid";
          current = runs.get(target(edit));
          if (expected !== undefined && edit.action !== "create" && current?.revision !== expected)
        return "stale";
          if (edit.action !== "create") {
            if (!current) return "invalid";
            if (!edit.action && !memberById(current, edit.member)) {
              // An edit to a Pokémon someone deleted needs review. One to an unknown ID is a mistake.
              if (known.some((r) => r.id === edit.member)) return "conflict";
              const { rows } = await client.query(
                `SELECT 1 FROM edits WHERE run=$1 AND (body::json->>'action'='remove'
                 AND body::json->>'member'=$2
                 OR body::json->>'action'='removeMany' AND (body::jsonb->'members') ? $2
                 OR body::json->>'action'='update' AND strpos(body, $2) > 0) LIMIT 1`,
                [current.id, edit.member],
              );
              return rows.length ? "conflict" : "invalid";
            }
            if (edit.action === "reverse") {
              const { rows } = await client.query(
                "SELECT patch FROM reversals WHERE id=$1 AND run=$2",
                [edit.ref, edit.runId],
              );
              if (rows[0]?.patch !== JSON.stringify(edit.patch)) return "conflict";
            }
            if (
              edit.action === "add" &&
              (current.members.length >= maxRoster || memberById(current, edit.id))
            )
              return "invalid";
            if (conflicts(current, edit)) return "conflict";
          }
          next = edit.action === "create" ? createRun(edit) : changedRun(current, edit);
          next.revision = revision + 1;
          const patch = inverse(current, next, edit);
          const claim = owner && edit.action === "create" ? owner : null;
          // The edit, its retry receipt and its undo record in one statement.
          await client.query(
            `WITH edit AS (INSERT INTO edits VALUES($1,$2,$3,$4,$5)),
              receipt AS (INSERT INTO api_requests SELECT $6::text,$7::text,$2,$3,$1
                WHERE $6::text IS NOT NULL),
              used AS (DELETE FROM reversals WHERE id = $8::text),
              undo AS (INSERT INTO reversals SELECT $2,$3,$9::text WHERE $9::text IS NOT NULL)
             SELECT 1`,
            [
              next.revision,
              id,
              next.id,
              body,
              claim,
              request?.key ?? null,
              request?.fingerprint ?? null,
              edit.action === "reverse" ? edit.ref : null,
              patch.parts.length ? JSON.stringify(patch) : null,
            ],
          );
          if ((sinceCheckpoint.get(next.id) ?? 0) + 1 >= checkpointEvery)
            await client.query(
              `INSERT INTO run_checkpoints VALUES($1,$2,$3,$4) ON CONFLICT(run) DO UPDATE
               SET revision=excluded.revision, edit=excluded.edit, payload=excluded.payload
               WHERE run_checkpoints.revision < excluded.revision`,
              [next.id, next.revision, id, compress(next)],
            );
          return "accepted";
        }, [id, edit.member ?? id]);
        if (status !== "accepted") return status;
        revision = next.revision;
        runs.set(next.id, next);
        if (owner && edit.action === "create") owners.set(next.id, owner);
        const count = (sinceCheckpoint.get(next.id) ?? 0) + 1;
        sinceCheckpoint.set(next.id, count >= checkpointEvery ? 0 : count);
        // Only publish after the edit, reversal and retry receipt are durable.
        publish?.(edit, current?.revision ?? 0);
        return "accepted";
      });
    },
  };
}
