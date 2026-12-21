import { test } from "node:test";
import assert from "node:assert/strict";
import { Generations } from "@smogon/calc";
import { moveName, moveType, moveID, moveChoices } from "../src/move-catalog.ts";
import { speciesTypes } from "../src/species-types.ts";
import { searchKey } from "../src/utils/pokemon.ts";
import { battleRules } from "../src/battle/generations.ts";
import { moveInfo, combatant, hitRange } from "../src/red/battle.ts";
import { cardData } from "../src/themes/theme.ts";
import { initial } from "../src/run.ts";
import species from "../data/core/species.json" with { type: "json" };
import red from "../data/games/red/battle-data.json" with { type: "json" };

test("the compact editor catalog agrees with battle data in all nine generations", () => {
  for (let gen = 1; gen <= 9; gen++) {
    const catalog = Generations.get(gen);
    const options = moveChoices(gen);
    assert.equal(options.length, new Set(options.map((m) => moveID(m.value))).size);
    for (const name of Object.keys(species)) {
      const canonical = catalog.species.get(searchKey(name));
      if (canonical) assert.deepEqual(speciesTypes(name, gen), canonical.types, gen + " " + name);
    }
    if (gen === 1) {
      for (const [name, entry] of Object.entries(red.moves)) {
        assert.equal(moveType(name, 1), entry.type, name);
        assert.equal(moveInfo(moveName(name, 1)).type, entry.type, name);
      }
    } else {
      for (const item of catalog.moves) {
        if (["(No Move)", "Paleo Wave", "Polar Flare", "Shadow Strike"].includes(item.name))
          continue;
        const display = moveName(item.name, gen);
        assert.equal(moveType(display, gen), item.type, gen + " " + display);
        assert.equal(moveID(display), item.id, display);
      }
    }
  }
});
test("generation boundaries, version-specific types and historical names work in both directions", () => {
  for (const name of ["Charm", "Moonlight", "Sweet Kiss"]) {
    assert.equal(moveType(name, 5), "Normal");
    assert.equal(moveType(name, 6), "Fairy");
  }
  assert.equal(moveType("Curse", 4), "???");
  assert.equal(moveType("Curse", 5), "Ghost");
  assert.equal(moveType("Gust", 1), "Normal");
  assert.equal(moveType("Gust", 2), "Flying");
  assert.equal(moveInfo("Growth", battleRules("scarlet")).type, "Normal");
  assert.equal(moveInfo("Growth", battleRules("legends-za")).type, "Grass");
  assert.deepEqual(
    [5, 6, 7, 8].map((g) => moveName("ViceGrip", g)),
    ["ViceGrip", "Vice Grip", "Vice Grip", "Vise Grip"],
  );
  for (const [old, current] of [
    ["Faint Attack", "Feint Attack"],
    ["Hi Jump Kick", "High Jump Kick"],
    ["SmellingSalt", "Smelling Salts"],
    ["Sand-Attack", "Sand Attack"],
    ["AncientPower", "Ancient Power"],
    ["Selfdestruct", "Self-Destruct"],
  ]) {
    assert.equal(moveName(old, 6), current);
    assert.equal(moveName(current, 5), old);
    const rules = battleRules("black");
    assert.equal(moveInfo(current, rules).name, old);
    assert.ok(moveInfo(old, rules).pp);
    const mon = combatant({ species: "Clefairy", level: 40 }, false, rules);
    if (moveInfo(current, rules).power > 1) {
      const oldHit = hitRange(mon, mon, old);
      assert.ok(oldHit);
      assert.equal(oldHit.max, hitRange(mon, mon, current).max);
    }
  }
  assert.deepEqual(speciesTypes("Rotom", 4, "Wash"), ["Electric", "Ghost"]);
  assert.deepEqual(speciesTypes("Rotom", 5, "Wash"), ["Electric", "Water"]);
  assert.deepEqual(speciesTypes("Magnemite", 1), ["Electric"]);
  assert.deepEqual(speciesTypes("Magnemite", 2), ["Electric", "Steel"]);
});
test("portraits use the roster generation without rewriting legacy names or custom overrides", () => {
  const run = initial();
  const mon = run.members[0];
  mon.species = "Clefairy";
  mon.details = { move1: "Faint Attack", move2: "My Move", extraMoves: "ViceGrip, Solar Beam" };
  const original = structuredClone(mon);
  const line = () => cardData(run, mon, "{types} | {moves} | {move1}").line;
  assert.equal(line(), "Normal | Faint Attack · My Move · ViceGrip · SolarBeam | Faint Attack");
  run.customGame = { name: "Hack", gen: 9 };
  assert.equal(line(), "Fairy | Feint Attack · My Move · Vise Grip · Solar Beam | Feint Attack");
  assert.deepEqual(mon, original);
  mon.details.type1 = "Sound";
  assert.match(line(), /^Sound /);
});
