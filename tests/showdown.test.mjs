import { test } from "node:test";
import assert from "node:assert/strict";
import { command, newRun } from "../src/api.ts";
import { changedRun } from "../src/library.ts";
import { createRun } from "../src/library.ts";
import { readTeam, writeTeam } from "../src/showdown.ts";

const start = (game, more = {}) => createRun(newRun({ game, title: "T", guided: true, ...more }));
const text = `=== [gen9ou] Untitled ===

Kudzu (Venusaur) (M) @ Leftovers
Ability: Overgrow
Level: 36
Shiny: Yes
Tera Type: Water
EVs: 252 HP / 4 Def / 252 SpA
Modest Nature
IVs: 0 Atk
- Giga Drain
- Sludge Bomb / Earth Power
- Hidden Power [Fire]
- Synthesis

Raichu-Alola

Ho-Oh @ Life Orb

:) (Porygon-Z)
Level: 50

Meowstic-F

Urshifu-Rapid-Strike (M)

(o_o) (Mr. Mime) (F)
Level: 12
- Barrier

Not A Pokémon @ Potion
- Splash`;

test("Showdown teams read names, forms, spreads and moves", () => {
  const { pokemon, skipped } = readTeam(text, start("scarlet"));
  assert.deepEqual(pokemon.map((p) => [p.name, p.species, p.level, p.details.form, p.details.gender]), [
    ["Kudzu", "Venusaur", 36, undefined, "Male"], ["Raichu", "Raichu", 100, "Alolan", undefined], ["Ho-Oh", "Ho-Oh", 100, undefined, undefined],
    [":)", "Porygon-Z", 50, undefined, undefined], ["Meowstic", "Meowstic", 100, undefined, "Female"],
    ["Urshifu", "Urshifu", 100, "Rapid-Strike", "Male"], ["(o_o)", "Mr. Mime", 12, undefined, "Female"],
  ]);
  assert.deepEqual(pokemon[0].details, {
    gender: "Male", item: "Leftovers", ability: "Overgrow", shiny: "1", teraType: "Water", "HP EV": "252", "Def EV": "4", "SpA EV": "252",
    nature: "Modest", "Atk IV": "0", move1: "Giga Drain", move2: "Sludge Bomb", move3: "Hidden Power Fire", move4: "Synthesis",
  });
  assert.deepEqual(skipped.map((s) => s.text), ["Not A Pokémon @ Potion"]);
  assert.deepEqual(readTeam("", start("red")), { pokemon: [], skipped: [] });
  assert.deepEqual(readTeam("Pidgey\r\nLevel: 7\r\n\r\nMew", start("red")).pokemon.map((p) => p.level), [7, 100]);
});

test("a party survives a round trip through Showdown text", () => {
  let run = start("scarlet");
  const { pokemon } = readTeam(text, run);
  for (const { notes, ...p } of pokemon.slice(0, 6)) run = changedRun(run, command(run, { action: "add", ...p }));
  const party = run.members.filter((m) => m.slot);
  const again = readTeam(writeTeam(party), run);
  assert.deepEqual(again.skipped, []);
  assert.deepEqual(again.pokemon.map(({ species, name, level, details }) => ({ species, name, level, details })),
    party.map(({ species, name, level, details = {} }) => ({ species, name, level, details })));
});

test("strict runs leave out what the game doesn't have, and refuse it from the API", () => {
  const run = start("red", { strict: true });
  const { pokemon, skipped } = readTeam("Bulbasaur @ Leftovers\nLevel: 20\nAbility: Overgrow\n- Vine Whip\n- Moonblast\n\nSceptile", run);
  assert.deepEqual(pokemon[0].details, { move1: "Vine Whip" });
  assert(pokemon[0].notes.length >= 2);
  assert.equal(skipped.length, 1);
  command(run, { action: "add", species: "Bulbasaur", level: 20, details: pokemon[0].details });
  assert.throws(() => command(run, { action: "add", species: "Bulbasaur", details: { move1: "Moonblast" } }), { status: 422 });
});

test("added details are checked", () => {
  const run = start("scarlet");
  for (const bad of [{ details: { nonsense: "x" } }, { details: { linkedId: "red/pidgey" } }, { details: { move1: "" } }, { name: " " }])
    assert.throws(() => command(run, { action: "add", species: "Mew", ...bad }), { status: 422 }, JSON.stringify(bad));
});

test("odd text never throws", () => {
  const run = start("emerald");
  for (const odd of ["@", "()", "-", " @ Item", "(M)", "\n\n\n", "Pikachu (Pikachu (Pikachu)", "Pidgey\nLevel: x\nEVs: 9 9 / / HP\n-\n- ", "a".repeat(1e5), "\u0000Mew", "-".repeat(5000)])
    for (const p of readTeam(odd, run).pokemon) command(run, { action: "add", species: p.species, name: p.name, level: p.level, details: p.details });
});
