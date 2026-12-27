import { test } from "node:test";
import assert from "node:assert/strict";
import { loadEngine } from "../src/battle/engine.ts";
import { battleRules, laterHit } from "../src/battle/generations.ts";
import { combatant, standing } from "../src/red/battle.ts";
import { playFight } from "../src/battle/fight.ts";

await Promise.all(["gold", "emerald", "platinum", "black", "sword", "scarlet"].map(loadEngine));
const mon = (game, species, move, details = {}, tweak = {}) => standing(combatant({ species, level: 50, details: { move1: move, ...details } }, false, battleRules(game)), tweak);

test("a copy of a copy keeps recorded stats and doesn't guess an ability", () => {
  for (const game of ["gold", "emerald", "platinum", "black", "sword", "scarlet"]) {
    const rules = battleRules(game);
    const { model } = mon(game, "Snorlax", "Body Slam", { "Atk Stat": "300", "HP Stat": "400" });
    const again = model.clone().clone().clone();
    assert.deepEqual([again.stats.atk, again.rawStats.hp, again.ability], [300, 400, undefined], game);
    const foe = mon(game, "Gengar", "Splash").model;
    const quake = (a, b) => laterHit(a, b, "Earthquake", rules);
    assert.deepEqual(quake(model.clone().clone(), foe.clone().clone()), quake(model, foe), game);
  }
});

test("a fight plan hits as hard as the matchup says, with recorded stats", () => {
  const strong = mon("platinum", "Snorlax", "Body Slam", { "Atk Stat": "300" });
  const foe = mon("platinum", "Bronzong", "Splash");
  const { min, max } = laterHit(strong.model, foe.model, "Body Slam", battleRules("platinum"));
  const { turns } = playFight({ party: [strong], opponents: [foe] }, {}, { turns: [{ party: { 0: { move: "Body Slam" } }, opponents: { 0: { move: null } } }] });
  const [strike] = turns[0].steps.find((s) => s.side === "party").strikes;
  assert.deepEqual([strike.min, strike.max], [min, max]);
});
