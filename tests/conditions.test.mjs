import { test } from "node:test";
import assert from "node:assert/strict";
import { loadEngine } from "../src/battle/engine.ts";
import { battleRules, laterRolls } from "../src/battle/generations.ts";
import { fieldOptions, tweaked } from "../src/battle/conditions.ts";
import { staged, stagesOf } from "../src/battle/stages.ts";
import { isDouble } from "../src/battle/doubles.ts";
import { lead } from "../src/battle/plan.ts";
import { combatant, damageOdds, hitRange, koChance, moveHits, opponentTeam, standing, unlistedIVs } from "../src/red/battle.ts";
import { analysis } from "../src/api-analysis.ts";
import { newRun } from "../src/api.ts";
import { createRun } from "../src/library.ts";

const mon = (game, species, tweak = {}, details = {}) =>
  standing(combatant(tweaked({ species, level: 50, details }, tweak), false, battleRules(game)), tweak);
const max = (a, b, move, at) => hitRange(a, b, move, at).max;
const near = (value, target) => assert.ok(Math.abs(value - target) < 0.05, `${value} is not about ${target}`);

test("Gen V and VI criticals apply to later hits without reusing a resist berry or Multiscale", () => {
  for (const game of ["black", "x"]) {
    const user = mon(game, "Pignite");
    const rolls = details => {
      const target = mon(game, "Snorlax", {}, details);
      return laterRolls(user.model, target.model, "Arm Thrust", user.rules, { crit: true, hits: 4 });
    };
    const all = rolls({});
    assert.deepEqual(all, [all[0], all[0], all[0], all[0]]);
    for (const details of [{ item: "Chople Berry" }, { ability: "Multiscale" }]) {
      const shield = rolls(details);
      assert.ok(Math.max(...shield[0]) < Math.min(...all[0]));
      assert.deepEqual(shield.slice(1), all.slice(1));
    }
    const weak = rolls({ ability: "Weak Armor" });
    assert.ok(Math.max(...weak[0]) < Math.max(...weak[1]));
    assert.ok(Math.max(...weak[1]) < Math.max(...weak[2]));
    assert.deepEqual(rolls({}), all);
  }
});

test("a critical preview affects only the selected Pokémon and attack, including rolls and KOs", () => {
  for (const game of ["red", "gold", "emerald", "platinum", "black", "x", "scarlet"]) {
    const target = mon(game, "Snorlax");
    const plain = mon(game, "Blastoise");
    const selected = mon(game, "Blastoise", { crits: ["SURF"] });
    const forced = { crit: true };
    assert.ok(max(selected, target, "Surf") > max(plain, target, "Surf"), game);
    for (const calc of [hitRange, damageOdds, koChance]) {
      assert.deepEqual(calc(selected, target, "Surf"), calc(plain, target, "Surf", forced), game);
      assert.deepEqual(calc(selected, target, "Tackle"), calc(plain, target, "Tackle"), game);
      assert.deepEqual(calc(selected, target, "Tackle", forced), calc(plain, target, "Tackle", forced), game);
      assert.deepEqual(calc(target, selected, "Surf"), calc(target, plain, "Surf"), game);
    }
  }
  for (const game of ["black", "x", "scarlet"]) {
    const defender = mon(game, "Snorlax");
    const selected = mon(game, "Cloyster", { crits: ["Rock Blast"], hits: { rockblast: 5 } });
    const hit = hitRange(selected, defender, "Rock Blast");
    assert.equal(hit.hits, 5);
    assert.equal(hit.max, max(selected, defender, "Rock Blast", { hits: 2 }) * 5 / 2);
    assert.equal(hit.max, Math.max(...damageOdds(selected, defender, "Rock Blast").odds.keys()));
    assert.deepEqual(hit, hitRange(mon(game, "Cloyster"), defender, "Rock Blast", { crit: true, hits: 5 }));
  }
  const emolga = mon("white", "Emolga", { crits: ["Volt Switch"] });
  const palpitoad = mon("white", "Palpitoad");
  assert.equal(max(emolga, palpitoad, "Volt Switch"), 0, "a critical hit still respects type immunity");
  assert.equal(koChance(emolga, palpitoad, "Volt Switch"), undefined);
});

test("counts follow the move, generation, ability and held item", () => {
  const user = mon("scarlet", "Cloyster", { hits: { "Rock Blast": 5, "Triple Axel": 2 } });
  const defender = mon("scarlet", "Snorlax");
  const rock = "Rock Blast";
  assert.deepEqual(moveHits(user, rock), { min: 2, max: 5, usual: 3, count: 5 });
  assert.deepEqual(moveHits(user, "Triple Axel"), { min: 1, max: 3, usual: 3, count: 2 });
  assert.deepEqual(moveHits(user, "Population Bomb"), { min: 1, max: 10, usual: 10, count: 10 });
  assert.deepEqual(moveHits(user, "Double Kick"), { min: 2, max: 2, usual: 2, count: 2 });
  assert.equal(moveHits(user, "Surf"), undefined);
  assert.equal(moveHits(mon("gold", "Cloyster"), rock), undefined);
  assert.equal(moveHits(mon("gold", "Hitmontop"), "Triple Kick").count, 2);
  const linked = mon("scarlet", "Cloyster", {}, { ability: "Skill Link" });
  const dice = mon("scarlet", "Cloyster", {}, { item: "Loaded Dice" });
  assert.deepEqual(moveHits(linked, rock, 2), { min: 5, max: 5, usual: 5, count: 5 });
  assert.deepEqual(moveHits(dice, rock), { min: 4, max: 5, usual: 4, count: 4 });
  assert.equal(moveHits(dice, "Population Bomb").min, 4);
  assert.equal(moveHits(dice, "Triple Axel").min, 3);
  assert.equal(max(linked, defender, rock), max(user, defender, rock));
  assert.equal(max(dice, defender, rock) * 5, max(user, defender, rock) * 4);
  // The second strike has more power than the first.
  assert.ok(max(user, defender, "Triple Axel") > max(user, defender, "Triple Axel", { hits: 1 }) * 2);
  assert.equal(max(user, defender, "Population Bomb", { hits: 1 }) * 10, max(user, defender, "Population Bomb"));
});

test("each successive Triple Kick does more damage than the previous one", () => {
  for (const game of ["gold", "emerald", "platinum", "black", "x", "sun", "scarlet"]) {
    const user = mon(game, "Hitmontop");
    const foe = mon(game, "Snorlax");
    const [one, two, three] = [1, 2, 3].map((hits) => max(user, foe, "Triple Kick", { hits }));
    assert.ok(two - one > one && three - two > two - one, game);
    assert.equal(Math.max(...damageOdds(user, foe, "Triple Kick", { hits: 3 }).odds.keys()), three);
  }
});

test("one use sums its strikes in ranges, rolls and KO estimates", async () => {
  await loadEngine("radical-red");
  for (const game of ["red", "gold", "emerald", "scarlet", "radical-red"]) {
    const move = ["red", "gold"].includes(game) ? "Fury Attack" : "Rock Blast";
    const attacks = (count) => mon(game, "Gyarados", { hits: { [move]: count } });
    const defender = mon(game, "Snorlax");
    const two = hitRange(attacks(2), defender, move);
    const five = hitRange(attacks(5), defender, move);
    assert.equal(two.hits, 2);
    assert.equal(five.hits, 5);
    assert.equal(two.min * 5, five.min * 2);
    assert.equal(two.max * 5, five.max * 2);
    assert.equal(max(mon(game, "Gyarados"), defender, move) * 2, two.max * 3);
    const { odds, once } = damageOdds(attacks(5), defender, move);
    assert.equal(once, false);
    assert.equal(Math.min(...odds.keys()), five.min);
    assert.equal(Math.max(...odds.keys()), five.max);
    assert.ok(Math.abs([...odds.values()].reduce((a, b) => a + b) - 1) < 1e-9);
    if (game === "red") assert.ok([...odds.keys()].every((roll) => roll % 5 === 0));
    if (game === "gold") assert.ok([...odds.keys()].some((roll) => roll % 5 !== 0));
    const hurt = mon(game, "Snorlax", { hp: (five.min / five.hp) * 100 });
    assert.equal(koChance(attacks(5), hurt, move).n, 1, game);
    assert.ok(koChance(attacks(2), hurt, move).n > 1, game);
  }
});

test("trainers have the IVs their game gives them", async () => {
  for (const game of ["emerald", "gold", "heartgold", "platinum", "x", "xd"]) await loadEngine(game);
  assert.deepEqual(opponentTeam("Roxanne", "Mudkip", "emerald").map((m) => m.model.ivs.atk), [12, 12, 24]);
  assert.ok(opponentTeam("Falkner", "", "heartgold").every((m) => m.model.ivs.hp === 6));
  assert.ok(!opponentTeam("Falkner", "", "heartgold").some(unlistedIVs));
  const unknown = opponentTeam("Viola", "", "x");
  assert.equal(unknown.length, 2);
  assert.ok(unknown.every((m) => unlistedIVs(m) && m.model.ivs.hp === 31));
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
