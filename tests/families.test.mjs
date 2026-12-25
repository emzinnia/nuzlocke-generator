import { test } from "node:test";
import assert from "node:assert/strict";
import { evolutionOptions, evolutionsOf, familyRoot, nextSpecies } from "../src/evolutions.ts";

test("evolution families share one root for the dupes clause", () => {
  assert.equal(familyRoot("Gloom"), "Oddish");
  assert.equal(familyRoot("Bellossom"), "Oddish");
  assert.equal(familyRoot("Oddish"), "Oddish");
  assert.equal(familyRoot("Umbreon"), familyRoot("Eevee"));
  assert.equal(familyRoot("Sudowoodo"), "Bonsly");
  assert.equal(familyRoot("Raichu"), familyRoot("Pikachu"));
  assert.notEqual(familyRoot("Pidgey"), familyRoot("Rattata"));
  assert.equal(familyRoot("Missingno."), "Missingno.");
});

test("the Champs subclause is a valid rule key", async () => {
  const { validRules, describeRules } = await import("../src/rulesets.ts");
  const rules = { enabled: ["dupes", "dupeChamps"], notes: "" };
  assert.ok(validRules(rules));
  assert.match(describeRules(rules), /Count Champs' lines as dupes/);
});

test("a regional form decides what a Pokémon becomes", () => {
  const next = (species, form) => evolutionsOf(evolutionOptions(species), form);
  assert.deepEqual(next("Meowth", "Galarian"), ["Perrserker"]);
  assert.deepEqual(next("Meowth", "Alolan"), ["Persian"]);
  assert.deepEqual(next("Meowth", "Normal"), ["Persian"]);
  assert.deepEqual(next("Meowth"), ["Persian", "Perrserker"]);
  assert.deepEqual(next("Wooper", "Paldean"), ["Clodsire"]);
  assert.deepEqual(next("Sneasel", "Hisuian"), ["Sneasler"]);
  assert.deepEqual(next("Slowpoke", "Galarian"), ["Slowking", "Slowbro"]);
  assert.deepEqual(next("Farfetch'd", "Normal"), []);
  assert.deepEqual(next("Farfetch'd"), ["Sirfetch'd"]);
  // Every regional evolution is one the table knows.
  const known = new Set(Object.values(nextSpecies).flat());
  for (const name of ["Perrserker", "Sirfetch'd", "Mr. Rime", "Cursola", "Runerigus", "Obstagoon", "Overqwil", "Sneasler", "Clodsire"]) assert(known.has(name), name);
});
