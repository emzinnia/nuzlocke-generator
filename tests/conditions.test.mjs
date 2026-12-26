import { test } from "node:test";
import assert from "node:assert/strict";
import { loadEngine } from "../src/battle/engine.ts";
import { battleRules } from "../src/battle/generations.ts";
import { fieldOptions, tweaked } from "../src/battle/conditions.ts";
import { staged, stagesOf } from "../src/battle/stages.ts";
import { isDouble } from "../src/battle/doubles.ts";
import { lead } from "../src/battle/plan.ts";
import { combatant, hitRange, koChance, opponentTeam, standing, unlistedIVs } from "../src/red/battle.ts";
import { analysis } from "../src/api-analysis.ts";
import { newRun } from "../src/api.ts";
import { createRun } from "../src/library.ts";

const mon = (game, species, tweak = {}, details = {}) =>
  standing(combatant(tweaked({ species, level: 50, details }, tweak), false, battleRules(game)), tweak);
const max = (a, b, move, at) => hitRange(a, b, move, at).max;
const near = (value, target) => assert.ok(Math.abs(value - target) < 0.05, `${value} is not about ${target}`);

test("trainers have the IVs their game gives them", async () => {
  for (const game of ["emerald", "gold", "heartgold", "platinum", "black", "xd"]) await loadEngine(game);
  assert.deepEqual(opponentTeam("Roxanne", "Mudkip", "emerald").map((m) => m.model.ivs.atk), [12, 12, 24]);
  assert.ok(opponentTeam("Falkner", "", "heartgold").every((m) => m.model.ivs.hp === 6));
  assert.ok(!opponentTeam("Falkner", "", "heartgold").some(unlistedIVs));
  assert.ok(opponentTeam("Lenora", "", "black").every((m) => unlistedIVs(m) && m.model.ivs.hp === 31));
});

test("field conditions change damage as the games do", async () => {
  for (const game of ["red", "emerald", "platinum", "scarlet", "radical-red"]) await loadEngine(game);
  for (const game of ["red", "emerald", "platinum", "scarlet", "radical-red"]) {
    const [a, b] = [mon(game, "Gyarados"), mon(game, "Snorlax")];
    const plain = max(a, b, "Surf");
    near(max(a, b, "Surf", { defender: { lightScreen: true } }) / plain, 0.5);
    assert.equal(max(a, b, "Surf", { defender: { reflect: true } }), plain, game);
    // Screens don't stop a critical hit.
    assert.equal(max(a, b, "Surf", { crit: true, defender: { lightScreen: true } }), max(a, b, "Surf", { crit: true }), game);
    assert.ok(max(a, b, "Surf", { crit: true }) > plain * 1.4, game);
    if (game === "red") continue;
    near(max(a, b, "Surf", { weather: "Rain" }) / plain, 1.5);
    near(max(a, b, "Surf", { weather: "Sun" }) / plain, 0.5);
  }
  assert.deepEqual(fieldOptions({ gen: 1 }).weather, []);
  assert.ok(!fieldOptions({ gen: 3 }).side.includes("stealthRock"));
});

test("stages, burns, health and hazards count toward a KO", async () => {
  await loadEngine("platinum");
  for (const game of ["red", "platinum"]) {
    const foe = mon(game, "Snorlax");
    const plain = max(mon(game, "Gyarados"), foe, "Strength");
    near(max(mon(game, "Gyarados", { boosts: { Atk: 2 } }), foe, "Strength") / plain, 2);
    near(max(mon(game, "Gyarados", { status: "brn" }), foe, "Strength") / plain, 0.5);
    const full = koChance(mon(game, "Gyarados"), foe, "Strength");
    const hurt = koChance(mon(game, "Gyarados"), mon(game, "Snorlax", { hp: 5 }), "Strength");
    assert.ok(full.n > 1, game);
    assert.deepEqual([hurt.n, hurt.chance], [1, 1], game);
  }
  const rocks = koChance(mon("platinum", "Gyarados"), mon("platinum", "Charizard"), "Strength", { defender: { stealthRock: true } });
  assert.match(rocks.text, /after Stealth Rock/);
  // A recorded stat gives way once its nature or training changes.
  const recorded = { "Atk Stat": "300" };
  assert.equal(mon("platinum", "Gyarados", { details: { item: "Leftovers" } }, recorded).stats[1].value, "300");
  assert.notEqual(mon("platinum", "Gyarados", { details: { nature: "Adamant" } }, recorded).stats[1].value, "300");
});

test("turn order follows paralysis, Tailwind, Trick Room and weather abilities", async () => {
  await loadEngine("platinum");
  const [fast, slow] = [mon("platinum", "Jolteon"), mon("platinum", "Kingdra", {}, { ability: "Swift Swim" })];
  assert.ok(lead(fast, slow) > 0);
  assert.ok(lead(fast, slow, { trickRoom: true }) < 0);
  assert.ok(lead(fast, slow, { weather: "Rain" }) < 0);
  assert.ok(lead(fast, slow, { opponents: { tailwind: true } }) < 0);
  assert.ok(lead(mon("platinum", "Jolteon", { status: "par" }), slow) < 0);
});

test("the analysis API answers what-ifs and turns down what a generation lacks", async () => {
  await loadEngine("platinum");
  const run = createRun(newRun({ game: "platinum", guided: true }));
  const id = crypto.randomUUID();
  run.members.push({ id, species: "Garchomp", name: "", level: 61, slot: 1, version: "", details: { move1: "Dragon Claw" } });
  const ask = (conditions) => analysis(run, { step: "Cynthia", conditions });
  const hit = (result) => result.matchups.find((m) => m.opponent === 2).deal[0];
  const plain = hit(ask());
  const banded = hit(ask({ party: { [id]: { details: { item: "Choice Band" } } }, field: { opponents: { stealthRock: true } } }));
  assert.ok(banded.damage.max > plain.damage.max * 1.4);
  assert.match(banded.ko.text, /Stealth Rock/);
  assert.equal(run.members[0].details.item, undefined);
  for (const bad of [
    { field: { terrain: "Grassy" } },
    { field: { weather: "Snow" } },
    { field: { party: { auroraVeil: true } } },
    { party: { [id]: { tera: "Fire" } } },
    { party: { [id]: { hp: 0 } } },
    { party: { [id]: { boosts: { Atk: 7 } } } },
    { opponents: { 9: { hp: 50 } } },
    { party: { nobody: { hp: 50 } } },
  ])
    assert.throws(() => ask(bad), undefined, JSON.stringify(bad));
});

test("double battles weaken spread moves and screens, and the game's own doubles are known", async () => {
  await Promise.all(["emerald", "platinum", "radical-red"].map(loadEngine));
  for (const [game, spread] of [["emerald", 0.5], ["platinum", 0.75], ["radical-red", 0.75]]) {
    const [a, b] = [mon(game, "Gyarados"), mon(game, "Snorlax")];
    near(max(a, b, "Surf", { double: true }) / max(a, b, "Surf"), spread);
    assert.equal(max(a, b, "Waterfall", { double: true }), max(a, b, "Waterfall"), game);
    near(max(a, b, "Waterfall", { double: true, defender: { reflect: true, lightScreen: true } }) / max(a, b, "Waterfall"), 2 / 3);
    near(max(a, b, "Waterfall", { double: true, attacker: { helpingHand: true } }) / max(a, b, "Waterfall"), 1.5);
  }
  for (const game of ["ruby", "sapphire", "emerald", "omega-ruby", "alpha-sapphire"]) assert.ok(isDouble(game, "Tate and Liza"), game);
  assert.ok(isDouble("emerald", "Roxanne · Rustboro Gym rematch") && !isDouble("emerald", "Roxanne"));
  assert.ok(!isDouble("emerald", "Wally · Victory Road rematch") && !isDouble("yellow", "Jessie & James · Mt. Moon"));
  const run = createRun(newRun({ game: "emerald", guided: true }));
  assert.equal(analysis(run, { step: "Tate and Liza" }).double, true);
  assert.equal(analysis(run, { step: "Tate and Liza", conditions: { field: { double: false } } }).double, false);
});

test("moves change the stages their generation says", async () => {
  await Promise.all(["red", "platinum", "scarlet"].map(loadEngine));
  const of = (game, move, user = {}, foe = {}) => stagesOf(move, mon(game, "Gyarados", {}, user), mon(game, "Snorlax", {}, foe));
  assert.deepEqual(of("platinum", "Swords Dance"), { self: { Atk: 2 } });
  assert.deepEqual(of("red", "Amnesia"), { self: { SpA: 2 } });
  assert.deepEqual(of("platinum", "Growth"), { self: { SpA: 1 } });
  assert.deepEqual(of("scarlet", "Growth"), { self: { Atk: 1, SpA: 1 } });
  assert.deepEqual(of("scarlet", "Shell Smash"), { self: { Atk: 2, SpA: 2, Spe: 2, Def: -1, SpD: -1 } });
  assert.deepEqual(of("scarlet", "Overheat", { ability: "Contrary" }), { self: { SpA: 2 } });
  assert.deepEqual(of("platinum", "Screech"), { foe: { Def: -2 } });
  assert.deepEqual(of("platinum", "Screech", {}, { ability: "Clear Body" }), {});
  assert.deepEqual(of("platinum", "Rapid Spin"), {});
  assert.deepEqual(of("platinum", "Waterfall"), {});
  assert.deepEqual(staged({ Atk: 5 }, { Atk: 2, Def: -1 }), { Atk: 6, Def: -1 });
});
