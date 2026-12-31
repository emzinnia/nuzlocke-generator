import test from "node:test";
import assert from "node:assert/strict";
import { Draft, groupsFor } from "../src/bulk-sheet.ts";
import { bulkFields } from "../src/api-bulk.ts";
import { command, newRun } from "../src/api.ts";
import { changedRun, conflicts, createRun, validChange } from "../src/library.ts";
import { inverse, reversed, flip } from "../src/reverse.ts";
import { initial, locationOf } from "../src/run.ts";
import { advance } from "../src/publication.ts";
import { encodeSave, decodeSave } from "../src/save.ts";
import { maxRoster } from "../src/utils/pokemon.ts";

const edit = (run, input) => changedRun(run, command(run, input));
const set = (run, member, field, value) => edit(run, { action: "set", member, field, value });
function roundTrip(before, input) {
  const saved = structuredClone(before);
  const change = command(before, input);
  assert.ok(validChange(change));
  const after = changedRun(before, change);
  const undo = inverse(before, after, change);
  assert.deepEqual(before, saved);
  assert.deepEqual(reversed(after, undo), before);
  assert.deepEqual(reversed(before, flip(undo)), after);
  assert.deepEqual(advance(before, { previous: 0, revision: 1, edit: change }), { ...after, revision: 1 });
  return { after, change, undo };
}

test("bulk changes touch just selected fields and resolve different edits without overwriting a teammate", () => {
  const run = set(initial(), "pidgey", "shiny", "1");
  const { after, change, undo } = roundTrip(run, {
    action: "bulk", members: ["pidgey", "geodude"], values: { level: 20, shiny: "1", notes: "party" }, destination: "0",
  });
  for (const [i, m] of after.members.entries()) {
    if (i === 0 || i === 5) {
      assert.equal(m.level, 20);
      assert.equal(m.slot, 0);
      assert.equal(m.details.shiny, "1");
      assert.equal(m.details.notes, "party");
    } else assert.equal(m, run.members[i]);
  }
  assert.equal(after.activity.length, run.activity.length + 1);
  assert.equal(after.members[0].versions.shiny, run.members[0].versions.shiny);
  assert.ok(conflicts(set(run, "pidgey", "level", 55), change));
  assert.ok(!conflicts(set(run, "pidgey", "name", "Bird"), change));
  assert.equal(reversed(set(after, "geodude", "notes", "Other"), undo), undefined);
  const named = set(after, "pidgey", "name", "Bird");
  assert.deepEqual(reversed(named, undo).members[0].name, "Bird");
  const cleared = edit(after, { action: "bulk", members: ["geodude"], values: { shiny: "", notes: "" } });
  assert.equal(cleared.members.at(-1).details, undefined);
});

test("spreadsheet rows swap places in a full party, preserve nicknames and version automatic species names", () => {
  let run = edit(initial(), { action: "add", species: "Mew" });
  run = edit(run, { action: "box", name: "Reserve" });
  const id = run.members.at(-1).id, box = run.boxes.at(-1);
  assert.throws(() => command(run, { action: "bulk", members: [id], destination: "party" }), /room for 0/);
  const { after, change } = roundTrip(run, { action: "bulk", rows: [
    { id, values: { species: "Ditto" }, destination: "party" },
    { id: "pikachu", values: { species: "Raichu" }, destination: box.id },
  ] });
  assert.equal(after.members.at(-1).slot, 4);
  assert.equal(after.members.at(-1).name, "Ditto");
  assert.equal(after.members.at(-1).versions.name, change.id);
  assert.equal(after.members[3].name, "Watt");
  assert.equal(locationOf(after.members[3]), box.id);
  assert.ok(conflicts(set(run, id, "name", "Someone"), change));
  assert.ok(conflicts(set(run, "pikachu", "name", "Pikachu"), change));
  assert.ok(conflicts(edit(run, { action: "box", boxId: box.id, name: "Dead" }), change));
  assert.ok(conflicts(edit(run, { action: "partySize", size: 7 }), change));
  assert.equal(edit(run, { action: "bulk", rows: [
    { id, values: { name: "Pink", species: "Ditto" } },
  ] }).members.at(-1).name, "Pink");
});

test("strict bulk editing checks the completed rows together without requiring cleanup of unrelated old fields", () => {
  let run = set(initial(), "pidgey", "ability", "Custom");
  run = edit(run, { action: "game", game: "red", strict: true });
  const bulk = (values) => command(run, { action: "bulk", members: ["pidgey", "bulbasaur"], values });
  assert.doesNotThrow(() => bulk({ level: 17, notes: "Plan" }));
  assert.throws(() => bulk({ level: 101 }), /100/);
  assert.throws(() => bulk({ species: "Snivy" }), /available/);
  assert.throws(() => bulk({ shiny: "1" }), /unavailable/);
  assert.throws(() => bulk({ move1: "Flamethrower" }), /learn/);
  assert.throws(() => bulk({ "HP Stat": "0" }), /999/);
  run = createRun(newRun({ game: "black", strict: true, guided: true, starter: "Oshawott" }));
  const id = run.members[0].id;
  const fill = (values) => ({ action: "bulk", members: [id], values });
  run = edit(run, fill({ "HP EV": "252", "Def EV": "252", move1: "Tackle", move2: "Water Gun" }));
  assert.throws(() => edit(run, fill({ "Spe EV": "252" })), /510/);
  roundTrip(run, fill({ "Spe EV": "252", "HP EV": "", move1: "Water Gun", move2: "Tackle" }));
  assert.throws(() => edit(run, fill({ move1: "Water Gun" })), /different/);
});

test("clear keeps box settings and restores original rows, catches, battle deaths and causes in one undo", () => {
  let run = createRun(newRun({ game: "red", guided: true, starter: "Squirtle" }));
  run = edit(run, { action: "log", entry: { kind: "catch", step: "Route 1", method: "Grass", species: "Pidgey", level: 4 } });
  run = edit(run, { action: "add", species: "Pikachu" });
  const [a, b, c] = run.members.map((m) => m.id);
  run = edit(run, { action: "log", entry: { kind: "win", step: "Brock", deaths: [a, b, c],
    causes: { [a]: "Bide", [b]: "Tackle", [c]: "Tackle" } } });
  const boxId = run.boxes.at(-1).id;
  run = set(run, b, "slot", 0);
  const { after, change, undo } = roundTrip(run, { action: "removeMany", boxId });
  assert.deepEqual(after.boxes, run.boxes);
  assert.deepEqual(after.members.map((m) => m.id), [b]);
  assert.deepEqual(after.journal.at(-1).deaths, [b]);
  assert.deepEqual(after.journal.at(-1).causes, { [b]: "Tackle" });
  assert.equal(after.journal.at(-1).team.length, 3);
  assert.equal(decodeSave(encodeSave(after)).members.length, 1);
  assert.equal(reversed(set(after, b, "cause", "Poison"), undo), undefined);
  assert.ok(conflicts(set(run, a, "notes", "New note"), change));
  assert.ok(conflicts(set(run, b, "slot", boxId), change));
  assert.ok(!conflicts(set(run, b, "notes", "Unrelated"), change));
  const empty = roundTrip(after, { action: "removeMany", boxId: "0" }).after;
  assert.deepEqual(empty.members, []);
  assert.equal(empty.journal.length, 1);
  assert.deepEqual(empty.journal[0].deaths, []);
  assert.throws(() => command(empty, { action: "removeMany", boxId: "0" }), /empty/);
});

test("strict bulk gender defaults follow the draft species while respecting explicit cells", () => {
  const empty = createRun(newRun({ game: "black", guided: true, strict: true }));
  const run = edit(empty, { action: "add", species: "Rufflet" });
  const [bird] = run.members;
  const draft = new Draft(run);
  const apply = () => roundTrip(run, { action: "bulk", rows: draft.rows() }).after.members[0].details.gender;
  draft.fill([bird], "species", "Vullaby");
  assert.equal(draft.read(bird, "gender"), "Female");
  assert.equal(apply(), "Female");
  draft.paste([bird], ["species", "gender"], 0, 0, "Vullaby\tMale");
  assert.equal(draft.read(bird, "gender"), "Male");
  assert.equal(apply(), "Male");
  draft.write(bird, "species", "Rufflet");
  assert.deepEqual(draft.rows(), []);
  assert.equal(bird.species, "Rufflet");
});

test("relative levels, column groups and rectangular paste share validation without applying partial drafts", () => {
  const run = initial();
  const draft = new Draft(run);
  const columns = groupsFor(run)[0].keys;
  const fields = new Set(groupsFor(run).flatMap((g) => g.keys));
  assert.deepEqual(fields, new Set([...bulkFields, "slot"]));
  const members = run.members.map((m) => m.id);
  draft.fill(run.members, "level", "+2");
  const fromSheet = edit(run, { action: "bulk", rows: draft.rows() });
  const direct = edit(run, { action: "bulk", members, values: { level: "+2" } });
  assert.deepEqual(fromSheet.members.map((m) => m.level), direct.members.map((m) => m.level));
  assert.equal(direct.members[0].level, 5);
  const pending = structuredClone(draft.rows());
  assert.throws(() => draft.fill(run.members, "level", "+250"), /255/);
  assert.throws(() => draft.fill(run.members, "level", "-5"), /Pip/);
  assert.deepEqual(draft.rows(), pending);
  assert.throws(() => draft.paste(run.members, columns, 0, 0, "Nick\tPidgey\t1\nFern\tBulbasaur\t401"), /Fern/);
  assert.deepEqual(draft.rows(), pending);
  assert.equal(draft.paste(run.members, columns, 0, 2, "8\tBox 1\tNeutral\tyes\r\n6\tParty\tNone\tno\r\n"), 8);
  assert.equal(draft.read(run.members[0], "slot"), "0");
  assert.equal(draft.read(run.members[0], "gender"), "Genderless");
  assert.equal(draft.read(run.members[0], "shiny"), "1");
  assert.throws(() => draft.paste(run.members, columns, 0, 0, "x\t".repeat(9)), /last column/);
  const next = edit(run, { action: "bulk", rows: draft.rows() });
  assert.equal(next.members[0].slot, 0);
  assert.equal(next.members[1].level, 6);
  assert.equal(next.members[1].details, undefined);
});

test("a short fill that would exceed the sync frame or undo budget fails before it can enter the queue", () => {
  const run = initial();
  run.members = Array.from({ length: 1000 }, () => ({ ...run.members[0], id: crypto.randomUUID(), slot: 0 }));
  const members = run.members.map((m) => m.id);
  const notes = "草".repeat(1800);
  assert.throws(() => command(run, { action: "bulk", members, values: { notes } }), { status: 413 });
  for (const m of run.members) m.details = { notes };
  assert.throws(() => command(run, { action: "removeMany", boxId: "0" }), { status: 413 });
  assert.equal(run.members.length, 1000);
});

test("an entire full-sized roster can be filled, cleared and restored without a separate edit per Pokémon", () => {
  const run = initial();
  run.members = Array.from({ length: maxRoster }, (_, i) => ({
    ...run.members[0], name: "Bird " + i, id: crypto.randomUUID(), slot: 0,
  }));
  const ids = run.members.map((m) => m.id);
  const filled = edit(run, { action: "bulk", members: ids, values: { level: 100 } });
  assert.ok(filled.members.every((m) => m.level === 100));
  const change = command(filled, { action: "removeMany", boxId: "0" });
  const empty = changedRun(filled, change);
  assert.equal(empty.members.length, 0);
  const undo = inverse(filled, empty, change);
  const back = reversed(empty, undo);
  assert.deepEqual(back.members.map((m) => m.id), ids);
  assert.equal(reversed(back, flip(undo)).members.length, 0);
});
