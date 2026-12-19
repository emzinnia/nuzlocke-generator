import { test } from "node:test";
import assert from "node:assert/strict";
import { initial } from "../src/run.ts";
import { cardData, classic, presets, isTheme } from "../src/themes/theme.ts";

test("theme values stay within supported bounds", () => {
  assert.ok(presets.every(isTheme));
  for (const unsafe of [
    { layout: "Wide" },
    { background: "red;}" },
    { font: "constructor" },
    { radius: -1 },
    { css: "x".repeat(16001) },
    { title: "yes" },
  ])
    assert.equal(isTheme({ ...classic, ...unsafe }), false);
});

test("templates use current species, recorded details and only selected fields", () => {
  const run = initial();
  const member = run.members[0];
  member.details = {
    number: "111",
    nature: "Timid",
    notes: "private",
    move1: "Gust",
    "HP Stat": "35",
  };
  const template = "{dex} {name} {species} {types} {nature} {moves} {HP Stat} {game}";
  assert.equal(
    cardData(run, member, template).line,
    "#016 Pip Pidgey Normal / Flying Timid Gust 35 Red",
  );
  member.species = "Pikachu";
  assert.equal(cardData(run, member, "{number} {types}").line, "025 Electric");
  member.species = "CustomMon";
  assert.equal(cardData(run, member, "{dex}{number}{missing}{constructor}").line, "");
  member.details.type1 = "Fire";
  assert.equal(cardData(run, member, "{types}").line, "Fire");
});
