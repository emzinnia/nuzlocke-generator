import { test } from "node:test";
import assert from "node:assert/strict";
import { bench, benchGroups, lostMembers, storedBoxes } from "../src/bench.ts";

const member = (name, slot, box, details) => ({ id: crypto.randomUUID(), species: name, name, level: 5, slot, box, details });

test("Pokémon outside the party are boxed or fallen, and hidden ones stay out", () => {
  const dead = crypto.randomUUID();
  const lost = member("Spearow", 0);
  const run = {
    boxes: [{ id: "0", name: "Box 1" }, { id: dead, name: "Dead" }],
    members: [
      member("Bulbasaur", 1),
      member("Rattata", 0),
      lost,
      member("Weedle", 0, dead),
      member("Caterpie", 0, undefined, { hidden: "1" }),
    ],
    // A death logged by the journal counts even outside a dead box.
    journal: [{ id: crypto.randomUUID(), step: "Route 3", kind: "death", deaths: [lost.id] }],
  };
  const { champs, boxed, fallen } = bench(run);
  assert.deepEqual(champs, []);
  assert.deepEqual(boxed.map((m) => m.name), ["Rattata"]);
  assert.deepEqual(fallen.map((m) => m.name), ["Spearow", "Weedle"]);
});

test("Champs come first, and each group is capped so one line fits", () => {
  const hall = crypto.randomUUID(), dead = crypto.randomUUID();
  const run = {
    boxes: [
      { id: "0", name: "Box 1" },
      { id: hall, name: "Red", style: { inheritFrom: "Champs", background: "route-1" } },
      { id: dead, name: "Dead" },
    ],
    members: [
      ...Array.from({ length: 8 }, (_, i) => member("Champ" + i, 0, hall)),
      ...Array.from({ length: 3 }, (_, i) => member("Box" + i, 0)),
      member("Gone", 0, dead),
    ],
    journal: [],
  };
  const groups = benchGroups(run);
  assert.deepEqual(groups.map((g) => [g.name, g.members.length, g.more, g.gray]), [
    ["Red", 6, 2, false],
    ["Box 1", 3, 0, false],
    ["Dead", 1, 0, true],
  ]);
  // A box simply named Champs counts too.
  run.boxes[1] = { id: hall, name: "Champs" };
  assert.equal(bench(run).champs.length, 8);
});

test("boxes list who they hold in box order, and the fallen go by when they were lost", () => {
  const [dead, gifts, empty] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  const [first, second, third] = [member("Spearow", 0), member("Weedle", 0, dead), member("Abra", 0, dead)];
  const run = {
    boxes: [{ id: gifts, name: "Gifts" }, { id: "0", name: "Box 1" }, { id: empty, name: "Empty" }, { id: dead, name: "Dead" }],
    members: [member("Bulbasaur", 1), member("Zubat", 0, dead), third, second, first, member("Rattata", 0), member("Eevee", 0, gifts), member("Mew", 0, gifts, { hidden: "1" })],
    journal: [
      { id: crypto.randomUUID(), step: "Route 3", kind: "loss", deaths: [first.id], causes: { [first.id]: "Crit" } },
      { id: crypto.randomUUID(), step: "Brock", kind: "win", deaths: [second.id] },
      { id: crypto.randomUUID(), step: "Dead", kind: "death", deaths: [third.id], causes: { [third.id]: "Poison" } },
    ],
  };
  assert.deepEqual(storedBoxes(run).map((b) => [b.name, b.members.map((m) => m.name)]), [["Gifts", ["Eevee"]], ["Box 1", ["Rattata"]]]);
  assert.deepEqual(lostMembers(run).map((l) => [l.member.name, l.step, l.cause]), [["Spearow", "Route 3", "Crit"], ["Weedle", "Brock", undefined], ["Abra", undefined, "Poison"], ["Zubat", undefined, undefined]]);
  const names = (options) => benchGroups(run, options).map((g) => g.name);
  assert.deepEqual([names(), names({ boxes: true }), names({ fallen: true }), names({ boxes: true, fallen: true })], [["Boxed", "Dead"], ["Dead"], ["Boxed"], []]);
  run.boxes.at(-1).name = "Graveyard";
  run.boxes.at(-1).style = { background: "stars", inheritFrom: "Dead" };
  assert.deepEqual(names(), ["Boxed", "Graveyard"]);
});

test("a custom opponent at a story battle gets their own casualties", () => {
  const first = member("Roggenrola", 0), second = member("Herdier", 0);
  const step = "N · Nimbasa City";
  const run = {
    game: "black", boxes: [], members: [first, second],
    journal: [
      { kind: "win", step, deaths: [first.id], causes: { [first.id]: "Psybeam" } },
      { kind: "win", step, opponent: "Lady Colette", deaths: [second.id], causes: { [second.id]: "Pursuit" } },
    ],
  };
  assert.deepEqual(lostMembers(run).map(({ member, step, cause }) => [member.name, step, cause]), [
    ["Roggenrola", "N · Nimbasa City", "Psybeam"],
    ["Herdier", "Lady Colette", "Pursuit"],
  ]);
});
