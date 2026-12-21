import assert from "node:assert/strict";
import { test } from "node:test";
import { multiplier } from "../src/red/battle.ts";
import charts from "../data/generated/matchups.json" with { type: "json" };
import red from "../data/games/red/battle-data.json" with { type: "json" };
import { Generations } from "@smogon/calc";

test("compiled attack rows preserve every standard matchup across generations", () => {
  for (let gen = 1; gen <= 9; gen++) {
    const types = [...Generations.get(gen).types].filter(t => !["???", "Stellar"].includes(t.name));
    const chart = charts[gen === 1 ? 1 : gen <= 5 ? 2 : 6];
    assert.equal(Object.keys(chart).length, types.length);
    for (const attack of types) {
      for (const { name } of types) {
        const factor = gen === 1 ? red.chart[attack.name][name] ?? 1 : attack.effectiveness[name];
        assert.equal(chart[attack.name][name], factor);
        assert.equal(multiplier(attack.name, [name], gen), factor);
      }
    }
  }
});
