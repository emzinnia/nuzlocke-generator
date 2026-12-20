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
function submit(db, change) {
  const before = db.runs.get(change.runId ?? change.id);
  assert.equal(db.submit(change), "accepted", JSON.stringify(change));
  const after = db.runs.get(change.runId ?? change.id);
  return command({
    runId: after.id,
    action: "reverse",
    ref: change.id,
    patch: inverse(before, after, change),
  });
}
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
