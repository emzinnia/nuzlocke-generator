import { test } from "node:test";
import assert from "node:assert/strict";
import species from "../data/core/pokemon.json" with { type: "json" };
import pack from "../src/assets/bw-art.json" with { type: "json" };
import { battleSprite, typeIcons } from "../src/themes/bw-art.ts";

const data = (id) => "data:image/png;base64," + pack[id];
test("Black and White artwork covers every National Dex entry through Genesect in both palettes", () => {
  for (let i = 1; i <= 649; i++) {
    for (const shiny of [false, true]) {
      const key = (shiny ? "shiny/" : "") + i;
      assert.ok(pack[key].startsWith("iVBOR"), key);
      assert.equal(battleSprite({ species: species[i - 1], details: shiny ? { shiny: "1" } : {} }), data(key));
    }
  }
});

test("fronts follow the species, forms, gender and sprite override without substituting unsupported art", () => {
  const art = (species, details) => battleSprite({ species, details });
  assert.equal(art("Lillipup", { number: "501" }), data(506));
  assert.equal(art("Herdier"), data(507));
  assert.equal(art("Stoutland"), data(508));
  assert.equal(art("Unfezant", { gender: "Female" }), data("female/521"));
  assert.equal(art("Jellicent", { gender: "Female", shiny: "1" }), data("shiny/female/593"));
  assert.equal(art("Deerling", { form: "Winter" }), data("585-winter"));
  assert.equal(art("Zorua", { sprite: "Samurott" }), data(503));
  assert.equal(art("Kyurem", { form: "Black" }), data("646-black"));
  assert.equal(art("Oshawott", { egg: "1" }), undefined);
  assert.equal(art("Samurott", { form: "Hisuian" }), undefined);
  assert.equal(art("Chespin"), undefined);
  assert.equal(art("MissingNo."), undefined);
});

test("all 17 type badges retain their order and unknown types preserve the entire text label", () => {
  const types = "Normal Fighting Flying Poison Ground Rock Bug Ghost Steel Fire Water Grass Electric Psychic Ice Dragon Dark";
  for (const type of types.split(" ")) assert.match(typeIcons(type)[0], /^data:image\/png;base64,iVBOR/);
  assert.deepEqual(typeIcons("Bug / Steel"), [data("type/bug"), data("type/steel")]);
  for (const label of ["", "Water / Light", "Fairy"]) assert.deepEqual(typeIcons(label), []);
});
