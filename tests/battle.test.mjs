import { test } from "node:test";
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
import data from "../src/red/battle-data.json" with { type: "json" };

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
  assert.equal(hitRange(grass, rock, "Seismic Toss"), undefined);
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
