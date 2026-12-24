import { test } from "node:test";
import assert from "node:assert/strict";
import { bench, benchGroups } from "../src/bench.ts";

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
    ["Champs", 6, 2, false],
    ["Boxed", 3, 0, false],
    ["Fallen", 1, 0, true],
  ]);
  // A box simply named Champs counts too.
  run.boxes[1] = { id: hall, name: "Champs" };
  assert.equal(bench(run).champs.length, 8);
});
