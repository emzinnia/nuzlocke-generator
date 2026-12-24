import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveRoster } from "../src/roster-assets.js";

test("every species has Sugimori art, not only the first generation", () => {
  const art = resolveRoster();
  const names = Object.keys(art);
  assert.equal(names.length, 1025);
  assert.deepEqual(names.filter((name) => !art[name].illustration), []);
  assert.equal(art.Bulbasaur.illustration, "/img/sugimori/1.png");
  assert.equal(art.Exploud.illustration, "/img/sugimori/295.png");
  assert.equal(art.Pecharunt.illustration, "/img/sugimori/1025.png");
});

test("forms and female Pokémon use their own art, and shinies keep their sprite", async () => {
  const { chooseArt } = await import("../src/art-choice.ts");
  const art = resolveRoster();
  const pick = (species, details) => chooseArt(art, "egg", "unknown", species, details);
  const drawn = Object.values(art).flatMap((a) => Object.values(a.forms ?? {})).filter((f) => f.illustration);
  assert.equal(drawn.length, 102);
  assert.equal(pick("Charizard", { form: "Mega-X" }).illustration, "/img/sugimori/6-mega-x.png");
  assert.equal(pick("Rotom", { form: "Wash" }).illustration, "/img/sugimori/479-wash.png");
  assert.equal(pick("Wishiwashi", { form: "School" }).illustration, "/img/sugimori/746-schooling.png");
  assert.equal(pick("Pyroar", { gender: "Female" }).illustration, "/img/sugimori/female/668.png");
  assert.equal(pick("Pyroar", { gender: "Male" }).illustration, "/img/sugimori/668.png");
  assert.equal(pick("Rotom", { form: "Wash", shiny: "1" }).illustration, undefined);
  assert.equal(pick("Bulbasaur", { shiny: "1" }).illustration, undefined);
});
