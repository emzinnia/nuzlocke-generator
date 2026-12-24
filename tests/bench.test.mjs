import { test } from "node:test";
import assert from "node:assert/strict";
import { bench, shown } from "../src/bench.ts";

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
  const { boxed, fallen } = bench(run);
  assert.deepEqual(boxed.map((m) => m.name), ["Rattata"]);
  assert.deepEqual(fallen.map((m) => m.name), ["Spearow", "Weedle"]);
  const many = Array.from({ length: 13 }, (_, i) => member("P" + i, 0));
  assert.equal(shown(many).members.length, 10);
  assert.equal(shown(many).more, 3);
});
