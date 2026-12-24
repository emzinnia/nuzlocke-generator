import { test } from "node:test";
import assert from "node:assert/strict";
import { familyRoot } from "../src/evolutions.ts";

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
