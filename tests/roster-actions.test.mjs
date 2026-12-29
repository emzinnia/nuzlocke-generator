import { test } from "node:test";
import assert from "node:assert/strict";
import { command, fromSave, importRun } from "../src/api.ts";
import { changedRun, conflicts, createRun, validChange } from "../src/library.ts";
import { flip, inverse, reversed } from "../src/reverse.ts";
import { encodeSave } from "../src/save.ts";

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [boxA, boxB] = [id(90), id(91)];
function sample() {
  const mon = (n, species, more) => ({ id: id(n), species, name: species + n, level: n, slot: 0, ...more });
  return createRun({
    action: "create", id: id(99), title: "Test", game: "red",
    copy: {
      activity: [],
      boxes: [{ id: "0", name: "Box 1" }, { id: boxA, name: "Dead" }, { id: boxB, name: "Bench" }],
      members: [
        mon(1, "Pidgey", { slot: 1, details: { nature: "Bold", linkedTo: "Pal", linkedId: id(50) + "/" + id(51) } }), mon(2, "Rattata", { slot: 3 }), mon(3, "Pikachu", { slot: 4 }),
        mon(4, "Zubat"), mon(5, "Geodude", { box: boxA }), mon(6, "Onix"), mon(7, "Abra", { box: boxA }), mon(8, "Mew"),
      ],
      journal: [
        { id: id(1), kind: "catch", step: "Route 1", species: "Pidgey", level: 3, method: "Walk" },
        { id: id(20), kind: "win", step: "Brock", deaths: [id(5), id(7)], causes: { [id(5)]: "Onix", [id(7)]: "Crit" } },
        { id: id(5), kind: "catch", step: "Route 3", species: "Jigglypuff", level: 3, method: "Walk" },
        { id: id(21), kind: "death", step: "Dead", deaths: [id(4)] },
      ],
    },
  });
}
const state = ({ members, boxes, journal }) => JSON.parse(JSON.stringify({ members, boxes, journal }));
const names = (run, box) => run.members.filter((m) => (box === "party" ? m.slot : !m.slot && (m.box ?? "0") === box))
  .sort((a, b) => a.slot - b.slot).map((m) => m.species);
function step(run, input) {
  const change = command(run, input);
  const frozen = JSON.stringify(run);
  const next = changedRun(run, change);
  assert.equal(JSON.stringify(run), frozen, "the confirmed run changed");
  const patch = inverse(run, next, change);
  // Stores keep the patch as text and compare it with the client's.
  assert.deepEqual(JSON.parse(JSON.stringify(patch)), patch);
  // Moving something to where it already is changes nothing, and adds no undo step.
  if (!patch.parts.length) {
    assert.equal(input.action, "order");
    assert.deepEqual(state(next), state(run));
    return next;
  }
  const undone = reversed(next, patch);
  assert(undone, "can't undo " + JSON.stringify([input, patch.parts]));
  assert.deepEqual(state(undone), state(run), "undo " + input.action);
  assert.deepEqual(state(reversed(undone, flip(patch))), state(next), "redo " + input.action);
  // Every result must still save and load.
  assert(validChange(fromSave(next)));
  importRun(encodeSave(next));
  return next;
}

test("a standalone death keeps its cause and can move independently of its Pokémon", () => {
  const run = sample();
  const [catchEntry, battle, laterCatch, death] = run.journal;
  death.deaths = [catchEntry.id];
  death.causes = { [catchEntry.id]: "Critical hit" };
  const input = { action: "order", deathId: death.id, before: laterCatch.id };
  const edit = command(run, input);
  const moved = step(run, input);
  assert.deepEqual(moved.journal, [catchEntry, battle, death, laterCatch]);
  assert.deepEqual(moved.members, run.members);
  assert.deepEqual(moved.boxes, run.boxes);
  assert.deepEqual(step(moved, { ...input, before: null }).journal, run.journal);
  const undo = inverse(run, moved, edit);
  const corrected = structuredClone(moved);
  corrected.journal[2].causes[catchEntry.id] = "Poison";
  assert.equal(reversed(corrected, undo).journal.at(-1).causes[catchEntry.id], "Poison");

  const earlier = step(run, { ...input, before: battle.id });
  assert.ok(conflicts(earlier, edit));
  assert.equal(reversed(earlier, undo), undefined);
  assert.ok(conflicts(step(run, { action: "remove", member: laterCatch.id }), edit));
  assert.ok(conflicts(step(run, { action: "remove", member: catchEntry.id }), edit));
  assert.ok(!validChange({ ...edit, boxId: boxA }));
  assert.ok(!validChange({ ...edit, action: "remove", member: catchEntry.id }));
  assert.ok(!validChange({ ...edit, base: "bad" }));
  assert.throws(() => command(run, { ...input, before: catchEntry.id }), /conflict/);
  assert.throws(() => command(run, { ...input, deathId: battle.id }), /conflict/);
  const carried = { id: id(4), kind: "death", step: "Dead", deaths: [id(4)] };
  run.journal.unshift(carried);
  assert.throws(() => command(run, { ...input, deathId: carried.id }), /conflict/);
});

test("deleting a Pokémon takes its log entries along, and undo returns everything to its place", () => {
  let run = step(sample(), { action: "remove", member: id(5) });
  assert.deepEqual(names(run, boxA), ["Abra"]);
  assert.deepEqual(run.journal.map((e) => e.id), [id(1), id(20), id(21)]);
  assert.deepEqual([run.journal[1].deaths, run.journal[1].causes], [[id(7)], { [id(7)]: "Crit" }]);
  run = step(run, { action: "remove", member: id(7) });
  assert.deepEqual(run.journal[1], { id: id(20), kind: "win", step: "Brock", deaths: [] });
  // A death with nobody left to mourn has no reason to stay.
  run = step(run, { action: "remove", member: id(4) });
  assert.deepEqual(run.journal.map((e) => e.id), [id(1), id(20)]);
});

test("a copy sits beside the original, without its Soul Link", () => {
  let run = step(sample(), { action: "duplicate", member: id(1) });
  assert.deepEqual([run.members[1].slot, run.members[1].details, run.members[1].name], [2, { nature: "Bold" }, "Pidgey1"]);
  for (let i = 0; i < 2; i++) run = step(run, { action: "duplicate", member: id(2) });
  assert.equal(names(run, "party").length, 6);
  // With a full party, the copy goes to the first box.
  run = step(run, { action: "duplicate", member: id(2) });
  assert.deepEqual(names(run, "0"), ["Rattata", "Zubat", "Onix", "Mew"]);
});

test("Pokémon and boxes reorder, and the party keeps its slots", () => {
  let run = step(sample(), { action: "order", member: id(3), before: id(1) });
  assert.deepEqual(names(run, "party"), ["Pikachu", "Pidgey", "Rattata"]);
  assert.deepEqual(run.members.filter((m) => m.slot).map((m) => m.slot).sort(), [1, 3, 4]);
  run = step(run, { action: "order", member: id(4), before: null });
  run = step(run, { action: "order", member: id(8), before: id(6) });
  assert.deepEqual(names(run, "0"), ["Mew", "Onix", "Zubat"]);
  run = step(run, { action: "order", boxId: boxB, before: boxA });
  assert.deepEqual(run.boxes.map((b) => b.name), ["Box 1", "Bench", "Dead"]);
  for (const bad of [{ member: id(1), before: id(4) }, { member: id(1), before: id(1) }, { boxId: boxA, before: "0" }])
    assert.throws(() => command(run, { action: "order", ...bad }), (e) => [409, 422].includes(e.status), JSON.stringify(bad));
  assert.throws(() => command(run, { action: "order", boxId: "0", before: null }), { status: 422 });
});

test("deleting a box keeps its Pokémon", () => {
  const run = step(sample(), { action: "remove", boxId: boxA });
  assert.deepEqual(names(run, "0"), ["Zubat", "Geodude", "Onix", "Abra", "Mew"]);
  assert.throws(() => command(run, { action: "remove", boxId: "0" }), { status: 422 });
  assert.throws(() => command(run, { action: "remove", boxId: boxA }), { status: 404 });
  assert.throws(() => command(run, { action: "remove" }), { status: 400 });
});

test("a teammate's change blocks a stale delete, and malformed changes are refused", () => {
  const run = sample();
  const change = command(run, { action: "remove", member: id(2) });
  const moved = changedRun(run, command(run, { action: "set", member: id(2), field: "slot", value: boxB }));
  assert(conflicts(moved, change));
  assert(!conflicts(run, change));
  assert(!validChange({ ...change, boxId: boxA }));
  assert(!validChange({ ...change, member: "nobody" }));
  assert(!validChange({ ...change, action: "order", before: 4 }));
});

test("hundreds of random edits all undo and redo exactly", () => {
  let seed = 7;
  const pick = (list) => list[(seed = (seed * 48271) % 2147483647) % list.length];
  let run = sample();
  const done = {};
  for (let i = 0; i < 600; i++) {
    const m = pick(run.members), box = pick(run.boxes);
    const input = pick([
      { action: "remove", member: m.id }, { action: "duplicate", member: m.id }, { action: "duplicate", member: m.id },
      { action: "order", member: m.id, before: pick([null, pick(run.members).id]) },
      { action: "order", boxId: box.id, before: pick([null, pick(run.boxes).id]) },
      { action: "remove", boxId: box.id }, { action: "box", name: "Box " + i },
      { action: "set", member: m.id, field: "slot", value: box.id === "0" ? 0 : box.id },
      { action: "set", member: m.id, field: "slot", value: "party" },
    ]);
    done[input.action] ??= 0;
    if (run.members.length < 3 && input.action === "remove") continue;
    try {
      command(run, input);
    } catch (error) {
      assert(error.status, String(error.stack));
      continue;
    }
    run = step(run, input);
    done[input.action]++;
  }
  for (const [action, n] of Object.entries(done)) assert(n > 20, action + " ran " + n + " times");
});
