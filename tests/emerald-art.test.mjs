import { test } from "node:test";
import assert from "node:assert/strict";
import dex from "../data/core/pokemon.json" with { type: "json" };
import pack from "../src/assets/emerald-art.json" with { type: "json" };
import { badge, battleSprite, boxSprite, cardArt, item, trainer } from "../src/themes/emerald-art.ts";

function data(key, w, h = w) {
  const bytes = Buffer.from(pack[key], "base64");
  assert.equal(bytes.toString("ascii", 1, 4), "PNG", key);
  assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [w, h], key);
  return "data:image/png;base64," + pack[key];
}

test("Emerald has both front palettes and the original PC icon through Deoxys", () => {
  for (const [i, species] of dex.slice(0, 386).entries()) {
    const key = species === "Unown" ? "201-a" : i + 1;
    const shiny = { species, details: { shiny: "1" } };
    assert.equal(battleSprite({ species }), data("normal/" + key, 64));
    assert.equal(battleSprite(shiny), data("shiny/" + key, 64));
    assert.equal(boxSprite({ species }), data("icon/" + key, 32));
    assert.equal(boxSprite(shiny), boxSprite({ species }));
  }
  assert.notEqual(battleSprite({ species: "Treecko" }), battleSprite({ species: "Treecko", details: { shiny: "1" } }));
});

test("Emerald forms, Eggs and sprite overrides preserve identity and leave unavailable artwork alone", () => {
  const art = (species, details) => battleSprite({ species, details });
  assert.equal(art("Mudkip", { number: "1" }), data("normal/258", 64));
  assert.equal(art("Mudkip", { sprite: "Torchic" }), data("normal/255", 64));
  assert.equal(art("Unown", { form: "Z" }), data("normal/201-z", 64));
  assert.equal(art("Unown", { form: "?" }), data("normal/201-question", 64));
  assert.equal(art("Deoxys", { form: "Speed" }), data("normal/386-speed", 64));
  const egg = { species: "Wynaut", details: { egg: "1", shiny: "1" } };
  assert.equal(battleSprite(egg), data("normal/egg", 64));
  assert.equal(boxSprite(egg), data("icon/egg", 32));
  for (const form of ["Sunny", "Rainy", "Snowy"]) {
    const mon = { species: "Castform", details: { form, shiny: "1" } };
    assert.equal(battleSprite(mon), data("shiny/351-" + form.toLowerCase(), 64));
    assert.equal(boxSprite(mon), data("icon/351", 32));
  }
  for (const mon of [{ species: "Turtwig" }, { species: "Vulpix", details: { form: "Alolan" } }, { species: "MissingNo." }]) {
    assert.equal(battleSprite(mon), undefined);
    assert.equal(boxSprite(mon), undefined);
  }
});

test("type labels stay paired and Emerald badges, items and trainers use their own sheets", () => {
  const mon = { species: "Flygon" };
  const css = cardArt(mon, "Ground / Dragon");
  assert.ok(css.includes("--emerald-type-1:url(" + data("type/ground", 32, 16) + ")"));
  assert.ok(css.includes("--emerald-type-2:url(" + data("type/dragon", 32, 16) + ")"));
  assert.ok(!cardArt(mon, "Ground / Fairy").includes("--emerald-type"));
  for (const name of "Stone Knuckle Dynamo Heat Balance Feather Mind Rain".split(" "))
    assert.equal(badge(name), data("badge/" + name, 16));
  assert.equal(trainer("may"), data("trainer/may", 64));
  assert.equal(trainer("Tate and Liza · Mossdeep Gym rematch"), data("trainer/tateandliza", 64));
  assert.equal(item("Poké Ball"), data("item/pokeball", 24));
  assert.equal(item("Sitrus Berry"), data("item/sitrusberry", 24));
  assert.notEqual(item("Red Shard"), item("Blue Shard"));
  assert.equal(item("Dusk Ball"), undefined);
  assert.equal(trainer("Unknown"), undefined);
});
