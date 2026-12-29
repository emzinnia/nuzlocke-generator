import test from "node:test";
import assert from "node:assert/strict";
import { crc32 } from "node:zlib";
import { command, importRun, newRun } from "../src/api.ts";
import { changedRun, conflicts, createRun } from "../src/library.ts";
import { inverse, reversed, flip } from "../src/reverse.ts";
import { initial } from "../src/run.ts";
import { decodeSave, encodeSave } from "../src/save.ts";
import { readV1 } from "../src/v1-save.ts";
import { planUpdate } from "../src/save-update.ts";
import { duoRows } from "../src/links.ts";
import { layouts, slots, streamDefaults, streamImage } from "../src/stream.ts";
import { openPartySlot, partyMembers, partyLimit } from "../src/utils/pokemon.ts";

const apply = (run, edit) => changedRun(run, command(run, edit));
const resize = (run, size, boxId) => apply(run, { action: "partySize", size, boxId });
const order = (run) => partyMembers(run.members).map((m) => m.id);

test("resizing reviews the current lineup, compacts holes and undoes the whole move", () => {
  let run = apply(initial(), { action: "box", name: "Reserves" });
  run = apply(run, { action: "set", member: "bulbasaur", field: "slot", value: 0 });
  const boxId = run.boxes[1].id;
  const change = command(run, { action: "partySize", size: 3, boxId });
  const old = structuredClone(run);
  const next = changedRun(run, change);
  assert.deepEqual(run, old);
  assert.deepEqual(order(next), ["pidgey", "rattata", "pikachu"]);
  assert.deepEqual(next.members.map((m) => m.slot), [1, 0, 2, 3, 0, 0]);
  assert.deepEqual(next.members.filter((m) => m.box === boxId).map((m) => m.id), ["butterfree", "geodude"]);
  const undo = inverse(run, next, change);
  assert.deepEqual(reversed(next, undo), run);
  assert.deepEqual(reversed(run, flip(undo)), next);
  assert.equal(conflicts(apply(run, { action: "order", member: "geodude", before: "pidgey" }), change), true);
  assert.equal(conflicts(apply(run, { action: "box", boxId, name: "New name" }), change), true);
  assert.equal(conflicts(apply(run, { action: "set", member: "geodude", field: "level", value: 12 }), change), false);
  // Fewer members than the new limit, but the last one occupied a high slot.
  assert.deepEqual(resize(run, 5).members.map((m) => m.slot), [1, 0, 2, 3, 4, 5]);
});

test("an occupied extra slot blocks undo, over-cap writes are atomic and the next free place is reused", () => {
  const start = initial();
  const edit = command(start, { action: "partySize", size: 7 });
  let run = changedRun(start, edit);
  run = apply(run, { action: "duplicate", member: "geodude" });
  assert.equal(order(run).length, 7);
  assert.equal(reversed(run, inverse(start, changedRun(start, edit), edit)), undefined);
  run = apply(run, { action: "add", species: "Oddish" });
  const last = run.members.at(-1);
  assert.equal(last.slot, 0);
  assert.throws(() => apply(run, { action: "set", member: last.id, field: "slot", value: 8 }));
  assert.throws(() => apply(run, { action: "update", members: [{ id: last.id, values: { slot: 8 } }] }));
  run = apply(run, { action: "set", member: "pikachu", field: "slot", value: 0 });
  run = apply(run, { action: "set", member: last.id, field: "slot", value: "party" });
  assert.equal(run.members.at(-1).slot, 4);
  assert.equal(partyLimit(run), 7);
  assert.equal(partyLimit(resize(run, 6, "0")), 6);
});

test("all 30 slots and 250 boxes survive a portable file, copies, shared teams, and victory snapshots", () => {
  let run = resize(initial(), 30);
  const boxes = Array.from({ length: 249 }, (_, i) => ({ id: crypto.randomUUID(), name: i === 0 ? "Dead" : "Extra " + i }));
  const added = Array.from({ length: 24 }, (_, i) => ({
    id: crypto.randomUUID(), species: "Squirtle", name: "Turtle " + i, slot: 7 + i, level: 5,
  }));
  run = apply(run, { action: "update", boxes, added });
  run = apply(run, { action: "add", destination: boxes.at(-1).id, species: "Mew" });
  assert.equal(openPartySlot(run.members, 30), 0);
  const data = encodeSave(run);
  assert.equal(data[4], 17);
  const copy = createRun(importRun(data));
  assert.deepEqual(order(copy), order(run));
  assert.equal(copy.members.at(-1).box, boxes.at(-1).id);
  assert.equal(copy.partySize, 30);
  assert.equal(createRun(command(run, { action: "copy" })).partySize, 30);
  assert.equal(duoRows(run, initial()).length, 30);
  assert.equal(duoRows(initial(), run).length, 30);
  const team = slots(run);
  for (const layout of Object.keys(layouts)) {
    const image = streamImage({ ...streamDefaults(), layout }, team, team.map(() => ({ src: "local" })));
    assert.equal(image.match(/class="slot"/g).length, 30);
    assert.doesNotMatch(image, /NaN|Infinity/);
  }
  // Even a valid checksum can't turn a party slot into an out-of-range storage location.
  const bad = data.slice();
  const view = new DataView(bad.buffer);
  view.setUint16(22, 280, true);
  view.setUint32(12, crc32(bad.subarray(16)), true);
  assert.throws(() => decodeSave(bad));
  const won = apply(run, { action: "log", entry: { kind: "win", step: "Brock", deaths: order(run).slice(0, 8) } });
  const smaller = resize(won, 6, "0");
  const restored = decodeSave(encodeSave(smaller));
  assert.equal(restored.partySize, undefined);
  assert.equal(restored.journal[0].team.length, 30);
  assert.equal(restored.journal[0].deaths.length, 8);
  assert.deepEqual(encodeSave(resize(resize(initial(), 8), 6)).slice(4, 6), encodeSave(initial()).slice(4, 6));
});

test("v1 expands to fit a large team and never drops a Pokémon beyond the limit", () => {
  const pokemon = Array.from({ length: 31 }, (_, i) => ({
    id: crypto.randomUUID(), nickname: "Bird " + i, species: "Pidgey", level: 10, status: "Team", position: i,
  }));
  const { runs: [first] } = readV1(JSON.stringify({ pokemon }));
  assert.equal(first.party, 30);
  assert.equal(first.boxed, 1);
  assert.match(first.notes.join(" "), /Bird 30/);
  const run = createRun(importRun(encodeSave(createRun(first.change))));
  assert.equal(run.members.length, 31);
  assert.equal(run.members.at(-1).slot, 0);
  assert.equal(run.partySize, 30);
});

test("a cartridge update respects smaller parties and later catches go into storage", () => {
  const run = createRun(newRun({ partySize: 1, game: "red", guided: true }));
  const game = newRun({ game: "red", guided: true });
  game.copy.members = initial().members.map(({ species, name, level, slot }) => ({
    species, name, level, slot, id: crypto.randomUUID(),
  }));
  const { parts } = planUpdate(run, game);
  const updated = apply(run, { action: "update", ...parts });
  assert.deepEqual(updated.members.map((m) => m.slot), [1, 0, 0, 0, 0, 0]);
  const caught = apply(updated, { action: "log", entry: { kind: "catch", step: "Route 1", method: "Grass", species: "Pidgey", level: 3 } });
  assert.equal(caught.members.at(-1).slot, 0);
});
