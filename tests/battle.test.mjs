import { battleRules, typeList } from "../src/battle/generations.ts";
import { games } from "../src/games.ts";
import { test } from "node:test";
import { loadEngine } from "../src/battle/engine.ts";
import assert from "node:assert/strict";
import {
  combatant,
  coverage,
  hitRange,
  strongestHit,
  moveInfo,
  multiplier,
  opponentTeam,
  types,
} from "../src/red/battle.ts";
import { starters, trainers } from "../src/red/journey.ts";
import data from "../data/games/red/battle-data.json" with { type: "json" };

test("Red coverage respects Gen I types, immunities and opponent-specific moves", () => {
  assert.equal(Object.keys(data.species).length, 151);
  assert.equal(Object.keys(data.moves).length, 165);
  assert.equal(types.length, 15);
  assert.equal(multiplier("Ghost", ["Psychic"]), 0);
  assert.equal(multiplier("Bug", ["Grass", "Poison"]), 4);
  assert.equal(multiplier("Grass", ["Flying", "Fire"]), 0.25);
  assert.equal(multiplier("Ice", ["Fire"]), 1);
  assert.equal(moveInfo("Gust").type, "Normal");
  assert.deepEqual(combatant({ species: "Magnemite", level: 21 }).types, ["Electric"]);
  for (const step of Object.keys(trainers))
    for (const starter of starters) {
      for (const mon of opponentTeam(step, starter)) {
        assert.ok(mon.types.length && mon.types.every((t) => types.includes(t)), mon.species);
        assert.ok(mon.moves.length > 0 && mon.moves.length <= 4);
        for (const m of mon.moves) assert.ok(moveInfo(m), mon.species + " " + m);
        assert.ok(mon.stats.every((s) => Number(s.value) > 0 && !s.estimate));
      }
    }
  const onix = opponentTeam("Brock", "Squirtle")[1];
  assert.deepEqual(onix.moves, ["Tackle", "Screech", "Bide"]);
  assert.deepEqual(
    onix.stats.map((s) => s.value),
    ["36", "20", "52", "26", "15"],
  );
  assert.equal(opponentTeam("Lance", "Squirtle")[4].moves[2], "Barrier");
  assert.deepEqual(
    starters.map((s) => opponentTeam("Champion", s)[5].moves[2]),
    ["Fire Blast", "Blizzard", "Mega Drain"],
  );
});
test("recorded moves, custom types and stats take priority and unknowns stay unrated", () => {
  const foe = opponentTeam("Brock", "Bulbasaur")[0];
  const player = { species: "Bulbasaur", level: 13 };
  assert.deepEqual(coverage(combatant(player), foe), { name: "Vine Whip", factor: 4 });
  const custom = combatant({
    ...player,
    details: { type2: "None", move1: "Thunderbolt", move2: "My move", "HP Stat": "55" },
  });
  assert.deepEqual(custom.types, ["Grass"]);
  assert.equal(custom.estimatedMoves, false);
  assert.deepEqual(custom.stats[0], { value: "55", estimate: false });
  assert.equal(coverage(custom, foe).factor, 0);
  assert.equal(
    coverage(combatant({ ...player, details: { move1: "Growl", move2: "Dragon Rage" } }), foe),
    undefined,
  );
  assert.equal(coverage(foe, combatant({ species: "Custom", level: 5 })), undefined);
});
test("Gen I damage rolls use Special, both types, STAB, and per-step rounding", () => {
  const grass = combatant({ species: "Bulbasaur", level: 13 });
  const [rock] = opponentTeam("Brock", "Bulbasaur");
  assert.deepEqual(strongestHit(grass, rock), { name: "Vine Whip", hp: 33, min: 51, max: 60 });
  assert.deepEqual(hitRange(rock, combatant({ species: "Bulbasaur", level: 8 }), "Tackle"), {
    name: "Tackle",
    hp: 26,
    min: 7,
    max: 9,
  });
  assert.equal(hitRange(grass, rock, "Thunderbolt").max, 0);
  assert.equal(hitRange(grass, rock, "Leech Seed"), undefined);
  assert.equal(hitRange(grass, rock, "Seismic Toss").max, grass.level);
  assert.equal(hitRange(grass, rock, "Bide"), undefined);
  assert.equal(
    strongestHit(combatant({ species: "Custom", level: 4, details: { move1: "Surf" } }), rock),
    undefined,
  );
  const high = combatant({ species: "Pidgey", level: 50, details: { "Atk Stat": "256" } });
  const foe = combatant({ species: "Charmander", level: 50, details: { "Def Stat": "101" } });
  assert.equal(hitRange(high, foe, "Tackle").max, 61);
  assert.equal(hitRange(high, foe, "Explosion").max, 600);
});

const mon = (game, species, details = {}) =>
  combatant({ species, level: 50, details }, false, battleRules(game));
test("every game resolves its own generation, stats, and level-up attacks", async () => {
  for (const game of Object.keys(games)) await loadEngine(game);
  for (const [game, { gen }] of Object.entries(games)) {
    const pikachu = mon(game, "Pikachu");
    assert.equal(pikachu.rules.gen, gen, game);
    assert.equal(pikachu.stats.length, gen === 1 ? 5 : 6, game);
    assert.ok(pikachu.moves.length > 0, game);
    assert.ok(hitRange(pikachu, mon(game, "Gyarados"), "Thunderbolt").max > 0, game);
  }
  assert.equal(battleRules("firered", 9).gen, 9);
  assert.deepEqual(battleRules("firered", 9), battleRules("scarlet"));
  assert.notDeepEqual(mon("red", "Pikachu").moves, mon("yellow", "Pikachu").moves);
});
test("Bite switches category in Gen IV and Fairy changes the matchup in Gen VI", () => {
  for (const [game, min, max] of [
    ["gold", 22, 26],
    ["emerald", 22, 26],
    ["platinum", 52, 62],
    ["black", 52, 62],
    ["x", 26, 31],
    ["moon", 26, 31],
    ["sword", 26, 31],
    ["scarlet", 26, 31],
  ]) {
    const a = mon(game, "Gyarados", { move1: "Bite" }),
      b = mon(game, "Clefairy");
    const hit = hitRange(a, b, "Bite");
    assert.deepEqual([hit.min, hit.max], [min, max], game);
    assert.equal(coverage(a, b).factor, games[game].gen >= 6 ? 0.5 : 1);
    assert.equal(moveInfo("Bite", a.rules).kind, games[game].gen < 4 ? "Special" : "Physical");
  }
  assert.equal(moveInfo("Thunderbolt", battleRules("black")).power, 95);
  assert.equal(moveInfo("Thunderbolt", battleRules("x")).power, 90);
  assert.equal(multiplier("Ghost", ["Steel"], 5), 0.5);
  assert.equal(multiplier("Ghost", ["Steel"], 6), 1);
  assert.ok(!typeList(5).includes("Fairy"));
  assert.equal(moveInfo("Moonblast", battleRules("black")), undefined);
});
test("recorded Special Defense, items, nature, IVs, EVs and abilities affect eligible generations only", () => {
  const attack = mon("scarlet", "Pikachu"),
    def = mon("scarlet", "Gyarados");
  const high = hitRange(attack, def, "Thunderbolt").max;
  const incoming = (details) =>
    hitRange(attack, mon("scarlet", "Gyarados", details), "Thunderbolt").max;
  assert.equal(incoming({ "SpA Stat": "200" }), high);
  assert.equal(incoming({ "SpD Stat": "200" }), 84);
  assert.equal(incoming({ ability: "Volt Absorb" }), 0);
  assert.ok(incoming({ "SpD IV": "31", "SpD EV": "252", nature: "Calm" }) < high);
  assert.ok(
    hitRange(mon("scarlet", "Pikachu", { item: "Light Ball" }), def, "Thunderbolt").max > high,
  );
  assert.equal(
    hitRange(
      mon("gold", "Pikachu"),
      mon("gold", "Gyarados", { ability: "Volt Absorb" }),
      "Thunderbolt",
    ).max,
    148,
  );
  assert.equal(hitRange(attack, mon("red", "Pikachu"), "Surf"), undefined);
  assert.equal(hitRange(attack, mon("scarlet", "FakeMon"), "Surf"), undefined);
  assert.equal(hitRange(attack, def, "Fake Move"), undefined);
});

test("a name the calculator's tables mistake for their own is only unknown", async () => {
  for (const game of ["crystal", "emerald", "violet", "radical-red"]) {
    await loadEngine(game);
    const details = { nature: "constructor", item: "constructor", ability: "constructor", move1: "constructor" };
    for (const species of ["constructor", "Pikachu"]) {
      const mon = combatant({ species, level: 20, details }, false, battleRules(game));
      assert.equal(mon.stats.length > 0, true);
      assert.equal(moveInfo("constructor", battleRules(game)), undefined);
    }
  }
});
