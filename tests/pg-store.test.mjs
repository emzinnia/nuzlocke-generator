import { command } from "../src/api.ts";
import { inverse } from "../src/reverse.ts";
// Several hosted server instances share one Postgres database. These tests
// open two stores on the same schema to stand in for two instances.
import assert from "node:assert/strict";
import { test } from "node:test";
import { openPostgres } from "../pg-store.mjs";
import { database, postgres } from "./database.mjs";

const id = () => crypto.randomUUID();
const skip = !postgres && "Set TEST_DATABASE_URL to test the Postgres store.";

async function instances(t, count = 2, options = {}) {
  const { database: config } = database();
  const open = () => openPostgres({ ...config, ...options });
  const stores = [];
  for (let i = 0; i < count; i++) stores.push(await open());
  t.after(() => Promise.all(stores.map((s) => s.close())));
  return { stores, open: async () => (stores.push(await open()), stores.at(-1)) };
}
const rename = (store, runId, title) => ({
  action: "rename",
  id: id(),
  runId,
  title,
  base: store.runs.get(runId).titleVersion,
});
const level = (run, value) => {
  const member = run.members[0];
  return { id: id(), runId: run.id, member: member.id, field: "level", value, base: member.versions.level };
};

test("two instances share one gap-free revision order", { skip }, async (t) => {
  const {
    stores: [a, b],
  } = await instances(t);
  const owner = a.ownerHash("x".repeat(32));
  const create = { action: "create", id: id(), title: "Shared", game: "red" };
  assert.equal(await a.submit(create, undefined, undefined, owner), "accepted");
  await b.refresh();
  assert.equal(b.owner(create.id), owner, "ownership reaches the other instance");
  assert.equal(b.runs.get(create.id).title, "Shared");

  // Both write at once, each on top of whatever the other committed.
  const made = Array.from({ length: 6 }, (_, i) => ({
    action: "create",
    id: id(),
    title: "Run " + i,
    game: "red",
  }));
  const statuses = await Promise.all(made.map((edit, i) => (i % 2 ? b : a).submit(edit)));
  assert.deepEqual(statuses, made.map(() => "accepted"));
  await a.refresh();
  await b.refresh();
  assert.equal(a.revision, 7);
  assert.equal(b.revision, 7);
  for (const edit of [create, ...made]) assert.deepEqual(a.runs.get(edit.id), b.runs.get(edit.id));
  assert.deepEqual(
    [create, ...made].map((edit) => a.runs.get(edit.id).revision).sort((x, y) => x - y),
    [1, 2, 3, 4, 5, 6, 7],
  );

  // A retry that lands on the other instance is recognized.
  const once = rename(a, create.id, "Once");
  assert.equal(await a.submit(once), "accepted");
  assert.equal(await b.submit(once), "duplicate");
  assert.equal(await b.submit({ ...once, title: "Twice" }), "invalid");

  // An HTTP caller's revision is checked after catching up.
  const read = a.runs.get(create.id).revision;
  assert.equal(await b.submit(rename(b, create.id, "B")), "accepted");
  assert.equal(
    await a.submit(
      rename(a, create.id, "A"),
      undefined,
      undefined,
      undefined,
      read,
    ),
    "stale",
  );
});

test("field conflicts and undo records hold across instances", { skip }, async (t) => {
  const {
    stores: [a, b],
  } = await instances(t);
  const red = a.runs.get("red");
  const first = level(red, 20);
  const second = level(red, 30); // based on the same version as `first`
  assert.equal(await a.submit(first), "accepted");
  assert.equal(await b.submit(second), "conflict", "b catches up before validating");
  const patch = await b.reversal("red", first.id);
  assert.ok(patch, "the undo record is visible to the other instance");
  const undo = { action: "reverse", id: id(), runId: "red", ref: first.id, patch };
  assert.equal(await b.submit(undo), "accepted");
  assert.equal(b.runs.get("red").members[0].level, red.members[0].level);
  assert.equal(await a.submit({ ...undo, id: id() }), "conflict", "an undo is used once");
});

test("invites and revocations reach every instance", { skip }, async (t) => {
  const {
    stores: [a, b],
  } = await instances(t);
  const create = { action: "create", id: id(), title: "Guests", game: "red" };
  await a.submit(create);
  const request = { key: id(), fingerprint: "f" };
  const { share, secret } = await a.invite(create.id, "editor", "Sam", request);
  assert.equal((await b.invite(create.id, "editor", "Sam", request)).secret, secret);
  assert.equal(
    (await b.invite(create.id, "viewer", "Sam", { ...request, fingerprint: "g" })).status,
    "reused",
  );
  await b.refresh();
  assert.equal(b.grant(secret)?.id, share.id);
  assert.deepEqual(b.shares(create.id), a.shares(create.id));
  assert.equal((await b.revoke(create.id, share.id)).id, share.id);
  await a.refresh();
  assert.equal(a.active(share.id), false);
  assert.equal(a.grant(secret), undefined);
});

test("a new instance starts from checkpoints and the log", { skip }, async (t) => {
  const { stores, open } = await instances(t, 1, { checkpointEvery: 4 });
  const [a] = stores;
  const create = { action: "create", id: id(), title: "Long", game: "red" };
  await a.submit(create, undefined, undefined, a.ownerHash("k".repeat(32)));
  for (let i = 0; i < 9; i++)
    assert.equal(await a.submit(rename(a, create.id, "R" + i)), "accepted");
  await a.submit(level(a.runs.get("red"), 44));
  const c = await open();
  assert.equal(c.revision, a.revision);
  assert.deepEqual(c.runs.get(create.id), a.runs.get(create.id));
  assert.deepEqual(c.runs.get("red"), a.runs.get("red"));
  assert.equal(c.owner(create.id), a.owner(create.id));
});

test("a late edit to a Pokémon deleted elsewhere conflicts, and unknown IDs stay invalid", { skip }, async (t) => {
  const {
    stores: [a, b],
  } = await instances(t);
  const create = { action: "create", id: id(), title: "Shared", game: "red" };
  assert.equal(await a.submit(create), "accepted");
  await b.refresh();
  const run = b.runs.get(create.id);
  const late = level(run, 9);
  const { id: member, versions } = run.members[0];
  const remove = { action: "remove", id: id(), runId: run.id, member, base: versions.slot };
  assert.equal(await a.submit(remove), "accepted");
  assert.equal(await b.submit(late), "conflict");
  assert.equal(await b.submit({ ...late, id: id(), member: id() }), "invalid");
  const remaining = a.runs.get(run.id);
  const members = remaining.members.slice(0, 2).map((m) => m.id);
  assert.equal(await a.submit(command(remaining, { action: "removeMany", members })), "accepted");
  assert.equal(await b.submit({ ...late, id: id(), member: members[1] }), "conflict");
  assert.equal(await b.submit({ ...late, id: id(), member: id() }), "invalid");
});

test("an update applies as one edit, and a late edit after its undo conflicts", { skip }, async (t) => {
  const {
    stores: [a, b],
  } = await instances(t);
  const create = { action: "create", id: id(), title: "Shared", game: "red" };
  await a.submit(create);
  const before = a.runs.get(create.id);
  const member = id();
  const update = {
    action: "update", id: id(), runId: create.id,
    members: [{ id: before.members[0].id, values: { level: 40, notes: "Hi" }, base: "," }],
    added: [{ id: member, species: "Abra", name: "Abra", level: 9, slot: 0 }],
  };
  assert.equal(await a.submit(update), "accepted");
  await b.refresh();
  const after = b.runs.get(create.id);
  assert.deepEqual([after.members[0].level, after.members.at(-1).species], [40, "Abra"]);
  assert.equal(await b.submit({ ...update, id: id(), added: undefined }), "conflict");
  const patch = inverse(before, a.runs.get(create.id), update);
  assert.equal(await b.submit({ action: "reverse", id: id(), runId: create.id, ref: update.id, patch }), "accepted");
  const late = { id: id(), runId: create.id, member, field: "level", value: 10, base: "" };
  assert.equal(await a.submit(late), "conflict");
  assert.equal(await a.submit({ ...late, id: id(), member: id() }), "invalid");
});
