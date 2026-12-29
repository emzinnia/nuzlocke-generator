import { command } from "../src/api.ts";
import { inverse } from "../src/reverse.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openRun } from "../server.mjs";

function edit(field, value, member = "pidgey", base = "") {
  return { id: crypto.randomUUID(), field, value, member, base };
}
test("a commit survives restart and lost receipts, independent fields merge", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "red-run-"));
  const path = join(dir, "run.sqlite");
  let run = openRun(path);
  t.after(() => {
    run.close();
    rmSync(dir, { recursive: true });
  });
  const change = edit("level", 4);
  assert.equal(run.submit(change), "accepted");
  assert.equal(run.submit(edit("name", "Pippa")), "accepted");
  const before = run.state;
  run.close();
  run = openRun(path);
  assert.equal(run.submit(change), "duplicate");
  assert.equal(run.submit({ ...change, value: 5 }), "invalid");
  assert.deepEqual(run.state, before);
  assert.equal(run.state.revision, 2);
  assert.equal(run.state.members[0].name, "Pippa");
  assert.equal(run.state.members[0].level, 4);
  assert.equal(run.submit(edit("level", 6)), "conflict");
  assert.equal(run.submit(edit("level", 6, "pidgey", change.id)), "accepted");
});
test("two claims on a free slot leave the second member in place", (t) => {
  const run = openRun(":memory:");
  t.after(() => run.close());
  assert.equal(run.submit(edit("slot", 0)), "accepted");
  assert.equal(run.submit(edit("slot", 1, "rattata")), "accepted");
  assert.equal(run.submit(edit("slot", 1, "pikachu")), "conflict");
  assert.deepEqual(
    run.state.members.map((m) => m.slot),
    [0, 2, 1, 4, 5, 6],
  );
  for (const bad of [
    edit("name", "  "),
    edit("level", 0),
    edit("slot", 7),
    edit("species", "Ditto"),
    null,
  ])
    assert.equal(run.submit(bad), "invalid");
  assert.equal(run.state.revision, 2);
});

test("named runs, frozen copies, trash and old Red edits survive restart independently", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "library-"));
  const path = join(dir, "test.sqlite");
  let log = openRun(path);
  t.after(() => {
    log.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const id = () => crypto.randomUUID();
  assert.equal(log.submit(edit("level", 8)), "accepted");
  const create = { action: "create", id: id(), title: "Leaf", starter: "bulbasaur" };
  assert.equal(log.submit(create), "accepted");
  assert.equal(log.submit(create), "duplicate");
  const runId = create.id;
  const run = () => log.runs.get(runId);
  assert.deepEqual(
    run().members.map((m) => m.slot),
    [0, 1, 0, 0, 0, 0],
  );
  assert.equal(log.submit({ ...edit("level", 9, "bulbasaur"), runId }), "accepted");
  const copy = {
    action: "create",
    id: id(),
    title: "Second",
    copy: { members: run().members, activity: run().activity },
  };
  assert.equal(log.submit(copy), "accepted");
  assert.equal(log.submit({ ...edit("level", 11, "bulbasaur"), runId: copy.id }), "accepted");
  assert.equal(run().members[1].level, 9);
  const rename = { action: "rename", id: id(), runId, base: "", title: "Green" };
  assert.equal(log.submit(rename), "accepted");
  assert.equal(log.submit({ ...rename, id: id(), title: "Other" }), "conflict");
  assert.equal(log.submit({ action: "delete", runId, id: id() }), "accepted");
  log.close();
  log = openRun(path);
  assert.equal(log.submit(copy), "duplicate");
  assert.equal(log.state.members[0].level, 8);
  assert.equal(log.runs.get(copy.id).members[1].level, 11);
  assert.equal(run().deleted, true);
  assert.equal(log.submit({ action: "restore", runId, id: id() }), "accepted");
  assert.equal(run().deleted, false);
  assert.equal(run().title, "Green");
  assert.equal(run().members[1].level, 9);
  for (const bad of [
    { ...create, title: " " },
    { ...create, starter: "bad" },
    { ...copy, copy: { members: [] } },
    { ...rename, runId: "__proto__" },
    { ...edit("name", "Pip"), runId: id() },
  ])
    assert.equal(log.submit({ ...bad, id: id() }), "invalid");
});

test("game changes persist independently of team edits and custom titles", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "games-"));
  const path = join(dir, "runs.sqlite");
  let log = openRun(path);
  t.after(() => {
    log.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const id = () => crypto.randomUUID();
  const game = { action: "game", id: id(), runId: "red", base: "", game: "crystal" };
  assert.equal(log.state.game, "red");
  assert.equal(log.submit({ ...game, game: "constructor" }), "invalid");
  assert.equal(
    log.submit({ action: "create", title: "Unlisted", game: "oops", id: id() }),
    "invalid",
  );
  assert.equal(log.submit(game), "accepted");
  assert.equal(log.state.title, "Pokémon Crystal");
  assert.equal(log.submit({ ...game, id: id(), game: "green" }), "conflict");
  assert.equal(log.submit(edit("level", 18)), "accepted");
  const runId = id();
  assert.equal(
    log.submit({ action: "create", id: runId, title: "Forest", game: "emerald" }),
    "accepted",
  );
  assert.equal(log.submit({ ...game, id: id(), runId, game: "black-2" }), "accepted");
  log.close();
  log = openRun(path);
  assert.equal(log.state.game, "crystal");
  assert.equal(log.state.members[0].level, 18);
  assert.equal(log.runs.get(runId).title, "Forest");
  assert.equal(log.runs.get(runId).game, "black-2");
});

test("party moves and named boxes replay, merge and copy independently", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "nuz-boxes-"));
  const path = join(dir, "boxes.sqlite");
  let log = openRun(path);
  t.after(() => {
    log.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const box = { action: "box", runId: "red", id: crypto.randomUUID(), name: "Champs", base: "" };
  assert.equal(log.submit({ ...box, name: " " }), "invalid");
  assert.equal(log.submit(box), "accepted");
  assert.equal(log.submit(box), "duplicate");
  const move = edit("slot", box.id);
  assert.equal(log.submit(move), "accepted");
  assert.equal(log.submit(edit("slot", crypto.randomUUID(), "pikachu")), "conflict");
  const rename = { ...box, id: crypto.randomUUID(), boxId: box.id, name: "Hall of Fame" };
  assert.equal(log.submit(rename), "accepted");
  assert.equal(log.submit({ ...rename, id: crypto.randomUUID() }), "conflict");
  const copy = { action: "create", id: crypto.randomUUID(), title: "Next", copy: log.state };
  assert.equal(log.submit(copy), "accepted");
  assert.equal(log.submit({ ...edit("slot", "party"), base: move.id }), "accepted");
  log.close();
  log = openRun(path);
  assert.equal(log.state.members[0].slot, 1);
  assert.equal(log.state.members[0].box, undefined);
  assert.equal(log.state.activity[0].text, "Pip → Party");
  const next = log.runs.get(copy.id);
  assert.equal(next.boxes[1].name, "Hall of Fame");
  assert.equal(next.boxes[1].version, "");
  assert.equal(next.members[0].box, box.id);
  assert.equal(next.members[0].slot, 0);
});

test("new catches have independent IDs and survive full parties, retries, copies and restarts", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "nuz-catch-"));
  const path = join(dir, "db");
  let log = openRun(path);
  t.after(() => {
    log.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const add = () => ({
    id: crypto.randomUUID(),
    runId: "red",
    action: "add",
    species: "Eevee",
    destination: "party",
  });
  assert.equal(log.submit({ ...add(), species: "  " }), "invalid");
  assert.equal(log.submit(edit("level", 50, crypto.randomUUID())), "invalid");
  assert.equal(log.submit(edit("slot", 0)), "accepted");
  const first = add(),
    second = add();
  assert.equal(log.submit(first), "accepted");
  assert.equal(log.submit(first), "duplicate");
  assert.equal(log.submit(second), "accepted");
  assert.equal(log.state.members[6].slot, 1);
  assert.equal(log.state.members[7].slot, 0);
  assert.equal(log.submit(edit("slot", "party", second.id)), "conflict");
  assert.equal(log.submit(edit("name", "Fluff", first.id)), "accepted");
  const copy = { action: "create", title: "Next", id: crypto.randomUUID(), copy: log.state };
  assert.equal(log.submit(copy), "accepted");
  const bad = structuredClone(copy);
  bad.id = crypto.randomUUID();
  bad.copy.members[7].id = first.id;
  assert.equal(log.submit(bad), "invalid");
  log.close();
  log = openRun(path);
  const members = log.runs.get(copy.id).members;
  assert.equal(members.length, 8);
  assert.equal(members[6].name, "Fluff");
  assert.equal(members[7].name, "Eevee");
  assert.equal(members[7].id, second.id);
});

test("evolutions keep identity, respect nicknames and conflict separately from level", t => {
  const log = openRun(":memory:");
  t.after(() => log.close());
  const evolve = { ...edit("species", "Pidgeotto"), runId: "red" };
  assert.equal(log.submit({...evolve, value: "a".repeat(33)}), "invalid");
  assert.equal(log.submit(evolve), "accepted");
  assert.equal(log.submit(evolve), "duplicate");
  assert.equal(log.submit({...evolve, id: crypto.randomUUID(), value:"Ditto"}), "conflict");
  assert.equal(log.submit(edit("level", 15)), "accepted");
  const pip = log.state.members[0];
  assert.deepEqual([pip.id, pip.species, pip.name, pip.level], ["pidgey", "Pidgeotto", "Pip", 15]);
});

test("custom Pokémon details merge per field, clear, copy and replay", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "profile-"));
  const db = join(dir, "db");
  let log = openRun(db);
  t.after(() => {
    log.close();
    rmSync(dir, { recursive: true });
  });
  const member = crypto.randomUUID();
  assert.equal(log.submit({ action: "add", id: member, species: "Firfinch", runId: "red",
    destination: "0", level: 160 }), "accepted");
  const write = (field, value, base) => ({ ...edit(field, value, member, base), runId: "red" });
  const move = write("move1", "Spirit Song");
  assert.equal(log.submit(move), "accepted");
  assert.equal(log.submit(move), "duplicate");
  assert.equal(log.submit(write("move2", "Bramble")), "accepted");
  assert.equal(log.submit(write("move1", "Splash")), "conflict");
  assert.equal(log.submit(write("species", "Firfalcon")), "accepted");
  assert.equal(log.submit(write("Atk EV", "400")), "accepted");
  const copy = { action: "create", id: crypto.randomUUID(), title: "Branch", copy: log.state };
  assert.equal(log.submit(copy), "accepted");
  assert.equal(log.submit(write("move1", "", move.id)), "accepted");
  assert.equal(log.submit(write("move1", "Late")), "conflict");
  for (const bad of [write("notes", "a".repeat(2001)), write("hidden", "false"),
    write("constructor", "yes"), write("type1", "a\nb"), write("level", 256),
    write("ability", 8), write("form", "a\0b")]) assert.equal(log.submit(bad), "invalid");
  log.close();
  log = openRun(db);
  const original = log.state.members.at(-1);
  assert.equal(original.name, "Firfalcon");
  assert.deepEqual(original.details, { move2: "Bramble", "Atk EV": "400" });
  const clone = log.runs.get(copy.id).members.at(-1);
  assert.equal(clone.details.move1, "Spirit Song");
  assert.equal(clone.versions.move1, undefined);
});

test("custom games and rules sync independently and replay after restart", t => {
  const dir = mkdtempSync(join(tmpdir(), "game-config-"));
  const path = join(dir, "run.sqlite");
  let db = openRun(path);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true });
  });
  const customGame = { name: "Radical Red", gen: 9 };
  const game = { action: "game", game: "firered", customGame, runId: "red", id: crypto.randomUUID(), base: "" };
  const rules = { enabled: ["first", "caps"], notes: "No gifts" };
  const editRules = { action: "rules", runId: "red", id: crypto.randomUUID(), base: "", rules };
  assert.equal(db.submit({ ...game, customGame: { name: " ", gen: 9 } }), "invalid");
  assert.equal(db.submit({ ...editRules, rules: { enabled: ["bad"], notes: "" } }), "invalid");
  assert.equal(db.submit(game), "accepted");
  assert.equal(db.submit(editRules), "accepted");
  assert.equal(db.submit({ ...editRules, id: crypto.randomUUID() }), "conflict");
  db.close();
  db = openRun(path);
  assert.equal(db.state.title, "Radical Red");
  assert.deepEqual(db.state.customGame, customGame);
  assert.deepEqual(db.state.rules, rules);
  assert.equal(db.submit({ ...game, base: game.id, id: crypto.randomUUID(), customGame: undefined }), "accepted");
  assert.equal(db.state.title, "Pokémon FireRed");
  assert.equal(db.state.customGame, undefined);
  assert.deepEqual(db.state.rules, rules);
});

test("a late edit to a deleted Pokémon conflicts, even after a restart, while unknown IDs stay invalid", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "nuz-remove-"));
  const path = join(dir, "db");
  let run = openRun(path);
  t.after(() => {
    run.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const remove = { action: "remove", id: crypto.randomUUID(), runId: "red", member: "pikachu", base: "" };
  assert.equal(run.submit(remove), "accepted");
  assert.equal(run.submit(edit("level", 9, "pikachu")), "conflict");
  assert.equal(run.submit(edit("level", 9, crypto.randomUUID())), "invalid");
  run.close();
  run = openRun(path);
  assert.equal(run.state.members.length, 5);
  assert.equal(run.submit(edit("level", 9, "pikachu")), "conflict");
  assert.equal(run.submit(command(run.state, { action: "removeMany", members: ["geodude", "pidgey"] })), "accepted");
  run.close();
  run = openRun(path);
  assert.equal(run.submit(edit("level", 9, "geodude")), "conflict");
  assert.equal(run.submit(edit("level", 9, crypto.randomUUID())), "invalid");
});

test("a late edit to a Pokémon an undone update had added conflicts", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "nuz-update-"));
  const run = openRun(join(dir, "db"));
  t.after(() => {
    run.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const member = crypto.randomUUID();
  const update = { action: "update", id: crypto.randomUUID(), runId: "red", added: [{ id: member, species: "Abra", name: "Abra", level: 9, slot: 0 }] };
  const before = run.state;
  assert.equal(run.submit(update), "accepted");
  const patch = inverse(before, run.state, update);
  assert.equal(run.submit({ action: "reverse", id: crypto.randomUUID(), runId: "red", ref: update.id, patch }), "accepted");
  assert.equal(run.submit(edit("level", 10, member)), "conflict");
});
