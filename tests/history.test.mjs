import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openRun } from "../server.mjs";
import { inverse } from "../src/reverse.ts";
import { classicRules } from "../src/rulesets.ts";

const id = () => crypto.randomUUID();
const command = (edit) => ({ id: id(), runId: "red", ...edit });
const field = (field, value, base = "", member = "pidgey") =>
  command({ field, value, base, member });
// Exercise the whole undo suite with every previously committed row read-only.
function freeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return;
  Object.freeze(value);
  Object.values(value).forEach(freeze);
}
function submit(db, change) {
  const before = db.runs.get(change.runId ?? change.id);
  freeze(before);
  assert.equal(db.submit(change), "accepted", JSON.stringify(change));
  const after = db.runs.get(change.runId ?? change.id);
  return command({
    runId: after.id,
    action: "reverse",
    ref: change.id,
    patch: inverse(before, after, change),
  });
}
test("edits share untouched rows and failed writes cannot leak into a saved run", (t) => {
  const db = openRun(":memory:");
  t.after(() => db.close());
  const request = { key: id(), fingerprint: "first" };
  assert.equal(db.submit(field("move1", "Gust"), request), "accepted");
  const before = db.state;
  const moves = command({
    action: "moves",
    member: "pidgey",
    base: before.members[0].versions.move1 + ",",
    values: { move1: "Peck", move2: "Gust" },
  });
  assert.throws(() => db.submit(moves, request), /UNIQUE constraint failed/);
  assert.equal(db.state, before);
  assert.deepEqual(before.members[0].details, { move1: "Gust" });
  assert.equal(db.reversal("red", moves.id), undefined);
  const undo = submit(db, moves);
  assert.notEqual(db.state.members, before.members);
  assert.notEqual(db.state.members[0].versions, before.members[0].versions);
  assert.equal(db.state.members[1], before.members[1]);
  assert.equal(db.state.boxes, before.boxes);
  assert.deepEqual(db.state.members[0].details, moves.values);
  assert.equal(db.submit({ ...moves, id: id() }), "conflict");
  submit(db, undo);
  assert.deepEqual(db.state.members, before.members);
  assert.equal(db.state.members[1], before.members[1]);
  const trainer = command({ action: "trainer", key: "name", value: "Leaf", base: "" });
  submit(db, trainer);
  const saved = db.state;
  submit(db, { ...trainer, id: id(), value: "Blue", base: trainer.id });
  assert.equal(saved.trainer.name, "Leaf");
  assert.equal(db.state.members, saved.members);
  assert.equal(db.state.trainer.name, "Blue");
});
test("reversals are scoped, exact, single-use and survive server restart", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "undo-edits-")),
    path = join(dir, "test.sqlite");
  let db = openRun(path);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const one = field("level", 4);
  const undo = submit(db, one);
  const again = submit(db, field("level", 5, one.id));
  submit(db, field("name", "Other editor"));
  assert.equal(db.submit(undo), "conflict");
  const forged = structuredClone(again);
  forged.patch.parts[0].to = 55;
  assert.equal(db.submit(forged), "conflict");
  db.close();
  db = openRun(path);
  const redo = submit(db, again);
  assert.equal(db.submit(again), "duplicate");
  assert.equal(db.submit({ ...again, id: id() }), "conflict");
  assert.equal(db.state.members[0].level, 4);
  const first = submit(db, undo);
  assert.equal(db.state.members[0].level, 3);
  submit(db, first);
  submit(db, redo);
  db.close();
  db = openRun(path);
  assert.equal(db.state.members[0].level, 5);
  assert.equal(db.state.members[0].name, "Other editor");
  assert.equal(db.state.revision, 7);
});
test("undo and redo restore boxes, moves, game, rules, titles, flags, evolutions and manual deaths", (t) => {
  const db = openRun(":memory:");
  t.after(() => db.close());
  const box = command({
    action: "box",
    name: "Dead",
    assign: { member: "pidgey", base: "" },
    base: "",
  });
  const changes = [
    box,
    field("cause", "Recoil"),
    field("shiny", "1"),
    field("species", "Pidgeotto"),
    command({
      action: "moves",
      member: "pidgey",
      base: ",",
      values: { move1: "Gust", move2: "Peck" },
    }),
    command({
      action: "box",
      boxId: box.id,
      name: "Lost",
      base: "",
      style: { background: "sky", inheritFrom: "Dead" },
    }),
    command({ action: "game", game: "firered", base: "", customGame: { name: "Hack", gen: 9 } }),
    command({ action: "rename", title: "My run", base: "" }),
    command({ action: "rules", rules: classicRules, base: "" }),
    command({ action: "delete" }),
  ];
  const before = db.state;
  const undos = changes.map((c) => submit(db, c));
  const after = db.state;
  const redos = undos.reverse().map((c) => submit(db, c));
  assert.deepEqual(
    { ...db.state, revision: 0, journal: undefined },
    { ...before, journal: undefined },
  );
  assert.equal(db.state.journal?.length ?? 0, 0);
  redos.reverse().forEach((c) => submit(db, c));
  assert.deepEqual({ ...db.state, revision: after.revision }, after);
});
test("a catch and a badge fight each reverse atomically, including party slots and the Dead box", (t) => {
  const db = openRun(":memory:");
  t.after(() => db.close());
  const log = (values) => {
    const entry = { ...values, id: id() };
    return command({ id: entry.id, action: "log", entry });
  };
  const undoCatch = submit(
    db,
    log({ step: "Starter", kind: "catch", method: "Starter", level: 5, species: "Squirtle" }),
  );
  const undoFight = submit(
    db,
    log({
      step: "Brock",
      kind: "win",
      deaths: ["pidgey", "bulbasaur"],
      causes: { pidgey: "Bide" },
    }),
  );
  assert.equal(db.state.members[1].slot, 0);
  const redoFight = submit(db, undoFight);
  assert.deepEqual(
    db.state.members.slice(0, 2).map((m) => m.slot),
    [1, 2],
  );
  assert.equal(db.state.boxes.length, 1);
  assert.equal(db.state.journal.length, 1);
  const redoCatch = submit(db, undoCatch);
  assert.equal(db.state.members.length, 6);
  submit(db, redoCatch);
  submit(db, redoFight);
  assert.equal(db.state.journal.length, 2);
  assert.equal(db.state.journal[1].causes.pidgey, "Bide");
  assert.equal(db.state.members[0].box, db.state.boxes[1].id);
});
test("reversals cannot lose a collaborator's edits or orphan box contents", (t) => {
  const db = openRun(":memory:");
  t.after(() => db.close());
  const add = command({ action: "add", species: "Seel", destination: "0" });
  const undoAdd = submit(db, add);
  submit(db, field("name", "Ice", "", add.id));
  assert.equal(db.submit(undoAdd), "conflict");
  const box = command({ action: "box", name: "Reserve", base: "" });
  const undoBox = submit(db, box);
  const undoMove = submit(db, field("slot", box.id));
  submit(db, field("slot", 1, "", add.id));
  assert.equal(db.submit(undoBox), "conflict");
  assert.equal(db.submit(undoMove), "conflict");
  assert.equal(db.state.members[0].box, box.id);
});

test("large roster lookups survive shifts, undo, redo and replay without changing identity", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "roster-index-"));
  const path = join(dir, "test.sqlite");
  let db = openRun(path);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const members = Array.from({ length: 300 }, (_, i) => ({
    id: id(), species: "Pidgey", name: "P" + i, level: 2, slot: 0,
  }));
  const runId = id();
  const run = () => db.runs.get(runId);
  const create = { action: "create", id: runId, title: "Long roster", copy: { members, activity: [] } };
  assert.equal(db.submit(create), "accepted");
  const one = { id: id(), action: "add", runId, species: "Seel", destination: "0" };
  const two = { ...one, id: id(), species: "Rattata" };
  const undo = submit(db, one);
  submit(db, two);
  const prior = run();
  const rename = { ...field("name", "Last", "", two.id), runId };
  submit(db, rename);
  assert.equal(run().members[301].name, "Last");
  assert.equal(prior.members[301].name, "Rattata");
  const redo = submit(db, undo);
  assert.equal(run().members[300].id, two.id);
  assert.equal(db.submit({ ...field("level", 19, "", one.id), runId }), "conflict");
  const change = { ...field("level", 10, "", two.id), runId };
  const undoLevel = submit(db, change);
  assert.equal(run().members[300].level, 10);
  submit(db, redo);
  assert.equal(run().members[301].id, one.id);
  submit(db, undoLevel);
  submit(db, { ...field("level", 7, "", one.id), runId });
  assert.equal(run().members[300].name, "Last");
  assert.equal(run().members[300].level, 1);
  assert.equal(run().members[301].level, 7);
  assert.equal(run().members[299].name, "P299");
  const saved = run();
  db.close();
  db = openRun(path);
  assert.deepEqual(run(), saved);
});
