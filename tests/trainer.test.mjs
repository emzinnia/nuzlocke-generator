import { test } from "node:test";
import assert from "node:assert/strict";
import { openRun } from "../server.mjs";
import { initial } from "../src/run.ts";
import { createRun, validChange } from "../src/library.ts";
import { inverse } from "../src/reverse.ts";
import { encodeSave, decodeSave } from "../src/save.ts";

const id = () => crypto.randomUUID();
const change = (key, value, base = "") => ({
  action: "trainer",
  id: id(),
  runId: "red",
  key,
  value,
  base,
});
const trainer = {
  name: "Émilie",
  id: "00012",
  title: "Ace Trainer",
  image: "Dawn",
  notes: "Café\nRoute 3 🌱",
  money: "₽5,200",
  time: "04:33",
  totalTime: "190:33",
  expShareStatus: "Off",
};

test("schema 11 and copies keep trainer text without carrying field versions", () => {
  const run = initial();
  for (const styled of [false, true]) {
    if (styled) run.boxes[0].style = { background: "sky", inheritFrom: "Boxed" };
    const legacy = encodeSave(run);
    assert.equal(legacy[4], styled ? 10 : 3);
    const bytes = encodeSave({ ...run, trainer, trainerVersions: { name: id() } });
    assert.equal(bytes[4], 11);
    const saved = decodeSave(bytes);
    assert.deepEqual(saved, { ...decodeSave(legacy), trainer });
    const clone = {
      action: "create",
      id: id(),
      title: run.title,
      trainer: saved.trainer,
      copy: saved,
    };
    assert.ok(validChange(clone));
    const copy = createRun(clone);
    assert.deepEqual(copy.trainer, trainer);
    assert.equal(copy.trainerVersions, undefined);
    assert.deepEqual(encodeSave(copy), bytes);
    bytes[4] = legacy[4];
    assert.throws(() => decodeSave(bytes));
  }
});

test("trainer validation applies to edits, copies and portable files", () => {
  for (const [key, value] of [
    ["badges", "Boulder"],
    ["__proto__", "x"],
    ["id", 123],
    ["name", "a\nb"],
    ["title", "a\0b"],
    ["notes", "x".repeat(2001)],
    ["image", "javascript:alert(1)"],
    ["image", "https://a:b@example.org/a.png"],
  ]) {
    const data = { [key]: value };
    assert.equal(validChange(change(key, value)), false);
    assert.equal(validChange({ action: "create", id: id(), title: "Run", trainer: data }), false);
    assert.throws(() => encodeSave({ ...initial(), trainer: data }));
  }
  assert.ok(validChange(change("image", "https://example.org/person.jpg")));
  assert.ok(validChange(change("image", "")));
});

test("concurrent edits and reversals affect only the chosen trainer field", (t) => {
  const db = openRun(":memory:");
  t.after(() => db.close());
  const submit = (edit) => {
    const before = db.state;
    assert.equal(db.submit(edit), "accepted");
    return {
      action: "reverse",
      id: id(),
      runId: "red",
      ref: edit.id,
      patch: inverse(before, db.state, edit),
    };
  };
  const name = change("name", "Leaf");
  const undo = submit(name);
  submit(change("id", "00010"));
  assert.equal(db.submit(change("name", "Red")), "conflict");
  const redo = submit(undo);
  assert.deepEqual(db.state.trainer, { id: "00010" });
  submit(redo);
  assert.deepEqual(db.state.trainer, { name: "Leaf", id: "00010" });
  submit(change("name", "", name.id));
  submit(change("id", "", db.state.trainerVersions.id));
  assert.equal(db.state.trainer, undefined);
  assert.equal(db.submit(change("name", "Red")), "conflict");
  assert.equal(encodeSave(db.state)[4], 3);
});
