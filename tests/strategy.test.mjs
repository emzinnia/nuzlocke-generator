import assert from "node:assert/strict";
import test from "node:test";
import { loadEngine } from "../src/battle/engine.ts";
import { battleRules } from "../src/battle/generations.ts";
import { combatant, standing } from "../src/red/battle.ts";
import { bench, keyOf, oddsOf, playFight, seeded } from "../src/battle/fight.ts";
import { readFightPlan } from "../src/battle/fight-plan.ts";
import { runSearch, searchStrategies } from "../src/battle/strategy.ts";

await Promise.all(["black", "platinum"].map(loadEngine));

function mon(species, moves, { game = "black", level = 50, details, ...start } = {}) {
  const attacks = Object.fromEntries([moves].flat().map((m, i) => ["move" + (i + 1), m]));
  return standing(combatant({ species, level, details: { ...attacks, ...details } }, false, battleRules(game)), start);
}
function search(party, opponents, options = {}, field = {}, context = {}) {
  const teams = { party: [party].flat(), opponents: [opponents].flat() };
  const generator = searchStrategies(teams, field, { tries: 80, maxTurns: 4, ...options }, context);
  let step;
  do { step = generator.next(); } while (!step.done);
  return step.value;
}
const lead = { party: ["0"] };
const first = (strategy) => strategy.plan.turns[0].party["0"];
const bagUses = (plan) => plan.turns.flatMap(t => Object.values(t.party)).map(a => a.item).filter(Boolean);

test("a chance at a deathless win beats a guaranteed sacrifice, then wins outrank stalls", () => {
  const game = "platinum";
  const electrode = mon("Electrode", ["Explosion", "Thunder"], { game });
  const reserve = mon("Magikarp", "Splash", { game });
  const options = { leads: ["0"], tries: 120, maxTurns: 1 };
  const result = search([electrode, reserve], reserve, options);
  const [safe, sacrifice, stall] = result.strategies;
  assert.equal(first(safe).move, "Thunder");
  assert.ok(safe.deathless > 0 && safe.deathless < 1);
  assert.equal(first(sacrifice).move, "Explosion");
  assert.equal(sacrifice.won, 1);
  assert.equal(sacrifice.deathless, 0);
  assert.deepEqual(sacrifice.faints, [1, 0]);
  assert.equal(stall.unfinished, 1);
  assert.equal(stall.won, 0);
  assert.equal(stall.deathless, 0);
  assert.deepEqual(result, search([electrode, reserve], reserve, options));
});

test("the search compares leads and legal switches, preserving the IDs, moves, held items and current HP", () => {
  const party = [
    { ...mon("Rattata", "Tackle"), id: "scout" },
    { ...mon("Blastoise", "Surf", { hp: 90, details: { item: "Mystic Water" } }), id: "wave" },
  ];
  const foe = mon("Gastly", "Shadow Ball");
  const before = JSON.stringify(party);
  const [top] = search(party, foe).strategies;
  assert.deepEqual(top.plan.leads.party, ["wave"]);
  assert.deepEqual(top.plan.turns, [{ party: { wave: { move: "Surf" } } }]);
  const { plan } = search(party, foe, { leads: ["scout"] }).strategies[0];
  assert.deepEqual(plan.turns, [{ party: { scout: { switch: "wave" } } }, { party: { wave: { move: "Surf" } } }]);
  assert.equal(JSON.stringify(party), before);
});

test("when preserving HP just runs out the clock, the search still tests attacks that can win", () => {
  const party = ["Rattata", "Sentret", "Patrat", "Zigzagoon", "Poochyena"].map(species =>
    mon(species, ["Quick Attack", "Protect", "Detect", "Swords Dance"], { level: 25, details: { "Atk Stat": "48" } }));
  const foe = mon("Primeape", "Brick Break", { details: { "HP Stat": "60", "Def Stat": "48" } });
  const [best] = search(party, foe, { maxTurns: 6 }).strategies;
  assert.equal(best.deathless, 0);
  assert.ok(best.won > 0.9);
  assert.ok(best.plan.turns.every(t => Object.values(t.party).every(a => a.move === "Quick Attack")));
  assert.equal(best.won, oddsOf({ party, opponents: [foe] }, {}, best.plan, 80).won);
});

test("a slower alternative includes its finishing moves after another opening wins early", () => {
  const hero = mon("Persian", ["Fake Out", "Absorb"]);
  const foe = mon("Caterpie", "Splash", { details: { "HP Stat": "42" } });
  const teams = { party: [hero], opponents: [foe] };
  const { strategies } = search(hero, foe, { maxTurns: 9 });
  const slower = strategies.find(s => first(s).move === "Absorb");
  assert.ok(slower.plan.turns.length > 3);
  assert.ok(slower.plan.turns.every(t => t.party[0].move === "Absorb"));
  assert.equal(playFight(teams, {}, slower.plan).over, "party");
  assert.equal(oddsOf(teams, {}, slower.plan, 80).won, slower.won);
});

test("the search favors the accurate finish over setup and reruns a missed KO to a common horizon", () => {
  const foe = mon("Caterpie", "Splash");
  const hero = mon("Charizard", ["Fire Blast", "Dragon Dance", "Flamethrower"]);
  const [best] = search(hero, foe).strategies;
  assert.equal(first(best).move, "Flamethrower");
  assert.equal(best.plan.turns.length, 1);
  assert.equal(best.meanTurns, 1);
  assert.equal(best.deathless, 1);
  const blast = mon("Charizard", "Fire Blast");
  const [short] = search(blast, foe, { maxTurns: 1 }).strategies;
  const [long] = search(blast, foe).strategies;
  assert.ok(short.unfinished > 0);
  assert.ok(long.won > short.won && long.meanTurns > short.meanTurns);
  assert.equal(long.plan.turns.length, 1);
  assert.equal(long.plan.finishBy, 4);
  assert.equal(Object.hasOwn(first(long), "result"), false);
  const odds = oddsOf({ party: [blast], opponents: [foe] }, {}, long.plan, 80);
  assert.equal(odds.won, long.won);
  assert.deepEqual(odds.party, long.faints);
});

test("only supplied items are available, and the run’s rule and each quantity cover the entire fight", () => {
  const hero = mon("Blastoise", "Surf", { hp: 1 });
  const foe = mon("Raticate", "Quick Attack", { level: 40 });
  assert.equal(search(hero, foe).strategies[0].lost, 1);
  const bag = { "Hyper Potion": 1 };
  const [healed] = search(hero, foe, { bag }).strategies;
  assert.equal(healed.deathless, 1);
  assert.equal(first(healed).item, "Hyper Potion");
  assert.deepEqual(bagUses(healed.plan), ["Hyper Potion"]);
  const after = { leads: lead, turns: healed.plan.turns.slice(0, 1) };
  const rest = search(hero, foe, { bag, after }).strategies;
  for (const { plan } of rest) assert.deepEqual(bagUses(plan), ["Hyper Potion"]);
  assert.throws(() => search(hero, foe, { after }), /more items/);
  assert.deepEqual(bag, { "Hyper Potion": 1 });
  const hardcore = { rules: { enabled: ["items"], notes: "" } };
  assert.deepEqual(search(hero, foe, {}, {}, hardcore).bagItems, []);
  assert.throws(() => search(hero, foe, { bag }, {}, hardcore), /prohibit/);
  assert.throws(() => search(hero, foe, { bag: { "X Special": 1 } }), /Unknown battle item/);
  for (const count of [0, -1, 1.5, 1000, "1", null]) {
    assert.throws(() => search(hero, foe, { bag: { Potion: count } }), /whole quantity/);
  }
});

test("double battles can split targets but never use the last potion or a reserve twice", () => {
  const double = { double: true };
  const mine = [mon("Charizard", "Flamethrower"), mon("Pikachu", "Thunderbolt")];
  const enemies = [mon("Magikarp", "Splash"), mon("Caterpie", "Splash")];
  const [best] = search(mine, enemies, { maxTurns: 1 }, double).strategies;
  assert.deepEqual(best.plan.leads.party, ["0", "1"]);
  assert.deepEqual(new Set(Object.values(best.plan.turns[0].party).map(a => a.target)), new Set(["0", "1"]));
  const hurt = mon("Blastoise", "Surf", { hp: 1 });
  const fast = mon("Raticate", "Quick Attack", { level: 40 });
  const options = { leads: ["0", "1"], bag: { "Hyper Potion": 1 }, maxTurns: 3 };
  const { strategies } = search([hurt, hurt, mine[0]], [fast, fast], options, double);
  for (const { plan } of strategies) {
    assert.ok(bagUses(plan).length <= 1);
    for (const turn of plan.turns) {
      const switches = Object.values(turn.party).map(a => a.switch ?? a.to).filter(Boolean);
      assert.equal(switches.length, new Set(switches).size);
    }
  }
});

test("replan preserves a missed attack, opponent action and observed state, then rolls only future turns", () => {
  const hero = mon("Charizard", ["Fire Blast", "Flamethrower"]);
  const foe = mon("Caterpie", ["Tackle", "String Shot"]);
  const after = {
    leads: lead,
    turns: [{ party: { 0: { move: "Fire Blast", result: "miss" } }, opponents: { 0: { move: "String Shot" } } }],
  };
  const { strategies: [{ plan, won }] } = search(hero, foe, { after });
  assert.equal(plan.observed, 1);
  assert.deepEqual(plan.turns[0], after.turns[0]);
  assert.equal(plan.turns[1].party[0].move, "Flamethrower");
  assert.equal(won, 1);
  const teams = { party: [hero], opponents: [foe] };
  const known = { party: ["0"], opponents: 1, rules: hero.rules };
  const validated = readFightPlan(plan, known);
  const preview = playFight(teams, {}, validated);
  assert.equal(preview.turns[1].before.party[0].boosts.Spe, -1);
  assert.equal(preview.turns[1].before.opponents[0].hp, preview.turns[0].before.opponents[0].max);
  assert.equal(preview.over, "party");
  let rolls = 0;
  const random = () => { rolls++; return 0.999; };
  playFight(teams, {}, { ...validated, turns: after.turns, finishBy: 1 }, { random });
  assert.equal(rolls, 0);
  playFight(teams, {}, validated, { random });
  assert.ok(rolls > 0);
  assert.throws(() => readFightPlan({ ...plan, observed: 3 }, known), /Observed turns/);
  assert.throws(() => readFightPlan({ ...plan, finishBy: 51 }, known), /final simulation turn/);
  assert.throws(() => search(hero, foe, { after: { leads: lead, turns: [{ party: { 0: { move: "Surf" } } }] } }), /unavailable/);
  assert.throws(() => search(hero, foe, { after: { leads: lead, turns: [{ party: { 0: { move: "Flamethrower" } } }] } }), /No more turns/);
});

test("invalid and unplayable scenarios fail before ranking, and an aborted search leaves no plan", async () => {
  const hero = mon("Charizard", "Fire Blast");
  const foe = mon("Caterpie", "Splash");
  for (const options of [{ leads: ["1"] }, { leads: [] }, { leads: ["0", "0"] }, { ai: true }, { ai: "no" },
    { maxTurns: 0 }, { maxTurns: 31 }, { maxTurns: 1.1 }, { tries: 501 }, { tries: -1 }, { tries: 2.1 }, { after: {} }])
    assert.throws(() => search(hero, foe, options), { status: 422 });
  assert.throws(() => search([], foe), /both teams/);
  assert.throws(() => search(hero, []), /both teams/);
  assert.throws(() => search(mon("Charizard", "Made Up Move"), foe), /supported move/);
  assert.throws(() => search(mon("Charizard", "Fire Blast", { details: { egg: "1" } }), foe), /Eggs/);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(runSearch(searchStrategies({ party: [hero], opponents: [foe] }, {}, {}), undefined, controller.signal), { name: "AbortError" });
});

test("randomized trials do not let a replacement reuse a result from a different plan", () => {
  const teams = { party: [mon("Blastoise", "Surf")], opponents: [mon("Caterpie", "Tackle"), mon("Weedle", "Splash")] };
  const plan = search(teams.party, teams.opponents).strategies[0].plan;
  const desk = bench();
  const simulate = () => playFight(teams, {}, plan, { desk, random: seeded() });
  const first = simulate();
  playFight(teams, {}, { ...plan, turns: [{ party: { [keyOf(teams, "party", 0)]: { move: "Surf", result: "miss" } } }] }, { desk });
  assert.deepEqual(simulate(), first);
});

test("if a sacrifice is unavoidable, a replacement can finish the fight without spending a turn switching", () => {
  const party = [mon("Electrode", "Explosion"), mon("Magikarp", "Splash"), mon("Charizard", "Flamethrower")];
  const opponents = [mon("Caterpie", "Splash"), mon("Weedle", "Splash")];
  const [best] = search(party, opponents, { leads: ["0"], maxTurns: 2 }).strategies;
  assert.equal(best.won, 1);
  assert.equal(best.deathless, 0);
  assert.deepEqual(best.plan.turns[0].next.party, ["2"]);
  assert.equal(best.plan.turns[1].party[2].move, "Flamethrower");
});

test("variable hits roll in trials unless the player has pinned the matchup count", () => {
  const foe = mon("Caterpie", "String Shot");
  const move = "Rock Blast";
  const loose = mon("Golem", move);
  const fixed = mon("Golem", move, { hits: { [move]: 4 } });
  assert.equal(first(search(loose, foe).strategies[0]).hits, "roll");
  assert.equal(first(search(fixed, foe).strategies[0]).hits, undefined);
});
