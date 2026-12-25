import { test } from "node:test";
import assert from "node:assert/strict";
import { activeRules, record } from "../src/record.ts";
import { classic, isTheme, readTheme } from "../src/themes/theme.ts";
import { validThemePatch } from "../src/library.ts";

const run = (more) => ({ boxes: [{ id: "0", name: "Box 1" }, { id: "d", name: "Dead" }], members: [], journal: [], ...more });
const mon = (id, level, more) => ({ id, name: id, species: "Pidgey", level, slot: 0, ...more });

test("the record counts visible Pokémon, deaths and fights", () => {
  const members = [
    mon("a", 10, { slot: 1 }), mon("b", 15, { slot: 2, details: { shiny: "true" } }),
    mon("c", 5, { box: "d" }), mon("e", 5, { box: "0" }), mon("f", 90, { box: "0", details: { hidden: "true" } }),
  ];
  const journal = [{ id: "1", step: "Brock", kind: "win" }, { id: "2", step: "Misty", kind: "loss" }, { id: "3", step: "Misty", kind: "win" }];
  assert.deepEqual(record(run({ members, journal })), [
    ["Pokémon", 4], ["Fallen", 1], ["Fights won", 2], ["Fights lost", 1], ["Shiny", 1], ["Average party level", 13],
  ]);
  assert.deepEqual(record(run()), [["Pokémon", 0], ["Fallen", 0]]);
});

test("active rules follow the ruleset, its clauses and checked custom rules", () => {
  assert.equal(activeRules(run()).length, 4);
  const rules = { enabled: ["faint"], notes: "No legendaries\nNo Fly", unchecked: [1] };
  assert.deepEqual(activeRules(run({ rules })), ["Fainted Pokémon retire", "No legendaries"]);
});

test("image sections are optional, checked and absent from older styles", () => {
  const { sections, ...older } = classic;
  assert.deepEqual(sections, []);
  assert(isTheme(older));
  assert.deepEqual(readTheme(older), classic);
  assert(validThemePatch({ sections: ["rules", "trainer"] }));
  for (const bad of [["rules", "rules"], ["css"], "rules", null]) assert(!validThemePatch({ sections: bad }));
});

test("image layout settings are optional and checked", () => {
  const { aside, rules, moves, width, height, band, header, ...older } = classic;
  assert.deepEqual(readTheme(older), classic);
  assert(validThemePatch({ aside: "Left", rules: "Trainer", moves: "Colors", width: 1080, height: 1920, band: true, header: "#7a1f2b" }));
  for (const bad of [{ aside: "Bottom" }, { rules: null }, { moves: "Grid" }, { width: 800 }, { width: 1440.5 }, { height: 9000 }, { height: "1080" }, { band: 1 }, { header: "red" }])
    assert(!validThemePatch(bad), JSON.stringify(bad));
});
