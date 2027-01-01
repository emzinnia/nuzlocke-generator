import { test } from "node:test";
import assert from "node:assert/strict";
import { loadEngine } from "../src/battle/engine.ts";
import { battleRules, rollHits } from "../src/battle/generations.ts";
import { combatant, damageOdds, hitRange, standing } from "../src/red/battle.ts";
import { analysis } from "../src/api-analysis.ts";
import { newRun } from "../src/api.ts";
import { createRun } from "../src/library.ts";
import { bench, choices, oddsOf, playFight, seeded } from "../src/battle/fight.ts";

await Promise.all(["red", "emerald", "platinum", "black", "sword", "scarlet", "radical-red"].map(loadEngine));
const mon = (game, species, moves = "Splash", details = {}, { level = 50, ...tweak } = {}) =>
  standing(combatant({ species, level, details: { ...Object.fromEntries([moves].flat().map((m, i) => ["move" + (i + 1), m])), ...details } }, false, battleRules(game)), tweak);
const play = (party, opponents, turns, { field = {}, ...plan } = {}) => playFight({ party: [party].flat(), opponents: [opponents].flat() }, field, { turns, ...plan });
const wait = { move: null };
const still = { party: { 0: wait }, opponents: { 0: wait } };
const mine = (act) => ({ party: { 0: act }, opponents: { 0: wait } });
const said = (list) => list.map((n) => n.text).join("; ");
const last = (fight) => fight.turns.at(-1).after;

test("a turn can override the matchup count without changing the next attack or sharing a cached roll", () => {
  const move = "Rock Blast";
  const a = mon("scarlet", "Cloyster", move, {}, { level: 25, hits: { [move]: 4 } });
  const b = mon("scarlet", "Snorlax");
  const counts = [2, 5, undefined, 2];
  const fight = play(a, b, counts.map((hits) => mine({ move, hits, result: "high" })));
  const steps = fight.turns.map((t) => t.steps.find((s) => s.side === "party"));
  assert.deepEqual(steps.map((s) => s.hits), [2, 5, 4, 2]);
  assert.deepEqual(steps.map((s) => s.strikes[0].dealt), counts.map((hits) => hitRange(a, b, move, { hits }).max));
  const called = play(a, b, [mine({ move: "Metronome", calls: move, hits: 5 })]);
  assert.equal(called.turns[0].steps.find((s) => s.side === "party").hits, 5);
  const miss = play(a, b, [mine({ move, hits: 5, result: "miss" })]);
  assert.equal(miss.turns[0].steps.find((s) => s.side === "party").hits, undefined);
});

test("two-to-five hit rolls use the generation’s distribution, including Loaded Dice", () => {
  const counts = (gen, min) => {
    const hits = Array.from({ length: 40 }, (_, i) => rollHits(gen, min, i / 40));
    return [2, 3, 4, 5].map(n => hits.filter(x => x === n).length);
  };
  assert.deepEqual(counts(4, 2), [15, 15, 5, 5]);
  assert.deepEqual(counts(5, 2), [14, 14, 6, 6]);
  assert.deepEqual(counts(9, 4), [0, 0, 20, 20]);
});

test("rolling hits changes trials only, honors the user’s current ability and item and stays local to the turn", () => {
  const move = "Arm Thrust";
  const act = { move, hits: "roll" };
  const plan = { turns: [mine(act), mine({ move, hits: 3 })] };
  const target = mon("scarlet", "Snorlax", "Splash", {}, { level: 100 });
  const sample = (details = {}) => {
    const user = mon("scarlet", "Pignite", move, details, { level: 18, hits: { [move]: 4 } });
    const teams = { party: [user], opponents: [target] };
    const hits = fight => fight.turns.map(t => t.steps.find(s => s.side === "party").hits);
    const random = seeded();
    const tried = Array.from({ length: 60 }, () => hits(playFight(teams, {}, plan, { random })));
    return [hits(playFight(teams, {}, plan)), ...[0, 1].map(i => [...new Set(tried.map(t => t[i]))].sort())];
  };
  assert.deepEqual(sample(), [[4, 3], [2, 3, 4, 5], [3]]);
  assert.deepEqual(sample({ item: "Loaded Dice" }), [[4, 4], [4, 5], [4]]);
  assert.deepEqual(sample({ ability: "Skill Link" }), [[5, 5], [5], [5]]);
});

test("Fury Attack repeats one critical check in Gen I and can mix criticals from Gen II", () => {
  for (const game of ["red", "gold"]) {
    const move = "Fury Attack";
    const teams = { party: [mon(game, "Fearow", move)], opponents: [mon(game, "Snorlax")] };
    const plan = { turns: [mine({ move, hits: 4 })] };
    const random = seeded(), desk = bench(), ranges = new Set();
    for (let n = 0; n < 150; n++) {
      const attack = playFight(teams, {}, plan, { random, desk }).turns[0].steps.find(s => s.name === move);
      if (attack.strikes.length) ranges.add(attack.strikes[0].min);
    }
    if (game === "red") assert.equal(ranges.size, 2);
    else assert.ok(ranges.size > 2);
  }
});

test("four Arm Thrust strikes against Lenora can mix critical and ordinary damage in any order", () => {
  const move = "Arm Thrust";
  const user = mon("black", "Pignite", move, { "Atk Stat": "36" }, { level: 17, boosts: { Atk: -1 } });
  const foe = mon("black", "Herdier", "Leer", { "HP Stat": "52", "Def Stat": "29" }, { level: 18 });
  const range = checks => {
    const { odds } = damageOdds(user, foe, move, { hits: 4, crit: checks[0] }, checks);
    return [Math.min(...odds.keys()), Math.max(...odds.keys())];
  };
  // White dealt 18 + 6 + 6 + 6, then 6 + 20 + 6 + 20 in another opening.
  assert.deepEqual(range([true, false, false, false]), [36, 48]);
  assert.deepEqual(range([false, false, false, true]), [36, 48]);
  assert.deepEqual(range([false, true, false, true]), [48, 64]);
  const plan = { turns: [mine({ move, hits: 4 })] };
  const random = seeded(), desk = bench(), seen = new Set();
  for (let n = 0; n < 200; n++) {
    const f = playFight({ party: [user], opponents: [foe] }, {}, plan, { random, desk });
    const strike = f.turns[0].steps.find(s => s.side === "party").strikes[0];
    seen.add(strike.min);
    assert.equal(strike.crit, strike.min > 24);
  }
  assert.ok(seen.has(24) && seen.has(36) && seen.has(48));
  const fixed = play(user, foe, [mine({ move, hits: 4, result: "crit" })]);
  assert.equal(fixed.turns[0].steps.find(s => s.side === "party").strikes[0].min, 72);
});

test("Retaliate looks back just one turn on its own side, even with consecutive faints in doubles", () => {
  const ret = mon("black", "Watchog", "Retaliate", {}, { level: 25 });
  const fast = mon("black", "Garchomp", ["Dragon Claw", "Retaliate"], {}, { level: 100 });
  const ally = mon("black", "Patrat", "Splash", {}, { level: 1 });
  const other = mon("black", "Snorlax", "Splash", {}, { level: 100 });
  const turns = ["0", "2", null, null].map(target => ({
    party: { 0: wait, 1: { move: "Retaliate", target: "0" }, 2: wait },
    opponents: { 0: target ? { move: "Dragon Claw", target } : wait, 1: wait },
  }));
  const fight = play([ally, ret, ally], [fast, other], turns, { field: { double: true } });
  const range = ({ min, max }) => [min, max];
  const normal = range(hitRange(ret, fast, "Retaliate"));
  const boosted = range(hitRange(ret, fast, "Retaliate", { power: 2 }));
  assert.ok(boosted[0] > normal[1]);
  assert.deepEqual(fight.turns.map(t => range(t.steps.find(s => s.name === "Retaliate").strikes[0])), [normal, boosted, boosted, normal]);
  const answer = play(fast, [ally, other], [mine({ move: "Dragon Claw" }), mine({ move: "Retaliate" })]);
  assert.deepEqual(range(answer.turns[1].steps.find(s => s.name === "Retaliate").strikes[0]), range(hitRange(fast, other, "Retaliate")));
});

test("Strongest accounts for Retaliate after a recoil KO when picking the next attack", () => {
  const lead = mon("black", "Herdier", "Take Down", {}, { hp: 1 });
  const next = mon("black", "Watchog", ["Body Slam", "Retaliate"], {}, { level: 30 });
  const waitForIt = { party: { 0: wait } };
  const fight = play(mon("black", "Snorlax"), [lead, next], [waitForIt, waitForIt, waitForIt]);
  assert.deepEqual(fight.turns.map(t => t.steps.find(s => s.side === "opponents").name), ["Take Down", "Retaliate", "Body Slam"]);
});

test("a Focus Sash saves the target from one strike but a second can KO", () => {
  const move = "Population Bomb";
  const a = mon("scarlet", "Maushold", move);
  const b = mon("scarlet", "Pikachu", "Splash", { item: "Focus Sash" }, { level: 5 });
  const after = (hits) => last(play(a, b, [mine({ move, hits })])).opponents[0].hp;
  assert.equal(after(1), 1);
  assert.equal(after(2), 0);
});

test("each turn starts from where the last one ended", () => {
  const party = mon("platinum", "Garchomp", ["Swords Dance", "Dragon Claw"]),
    foe = mon("platinum", "Snorlax");
  const fight = play(party, foe, [mine({ move: "Swords Dance" }), mine({ move: "Dragon Claw", result: "low" }), mine({ move: "Dragon Claw", result: "high" })]);
  assert.equal(fight.turns[0].after.party[0].boosts.Atk, 2);
  const hit = hitRange(mon("platinum", "Garchomp", "Dragon Claw", {}, { boosts: { Atk: 2 } }), foe, "Dragon Claw");
  const { max } = fight.turns[0].before.opponents[0];
  assert.equal(fight.turns[1].after.opponents[0].hp, max - hit.min);
  assert.equal(fight.turns[2].after.opponents[0].hp, Math.max(0, max - hit.min - hit.max));
  assert.deepEqual(fight.turns[1].after, fight.turns[2].before);
  // Playing it changes neither team, and gives the same fight again.
  assert.equal(party.model.boosts.atk, 0);
  assert.deepEqual(play(party, foe, [mine({ move: "Swords Dance" })]).turns, fight.turns.slice(0, 1));
});

test("Crunch can crit, take a particular damage roll and lower Defense on the same hit", () => {
  const move = "Crunch";
  const a = mon("platinum", "Garchomp", move, {}, { level: 52 });
  const b = mon("platinum", "Spiritomb", "Splash", {}, { level: 58 });
  const { min, max } = hitRange(a, b, move, { crit: true });
  const hit = (result) => mine({ move, result });
  const fight = play(a, b, [hit(["works", "high", "crit"]), hit("average")], { luck: "worst" });
  const [first, next] = fight.turns;
  const strike = first.steps.find((s) => s.side === "party").strikes[0];
  assert.deepEqual([strike.crit, strike.min, strike.max, strike.dealt], [true, min, max, max]);
  assert.equal(next.before.opponents[0].boosts.Def, -1);
  const second = next.steps.find((s) => s.side === "party").strikes[0];
  assert.equal(second.crit, false);
  assert.ok(second.dealt > hitRange(a, b, move).max);
  // Even the randomized runs honor all three choices, on either side.
  const theirHit = { party: { 0: wait }, opponents: { 0: { move, result: ["crit", "works", "low"] } } };
  const teams = { party: [b], opponents: [a] };
  const simulated = playFight(teams, {}, { turns: [theirHit] }, { random: () => 0.99 });
  const theirs = simulated.turns[0].steps.find((s) => s.side === "opponents").strikes[0];
  assert.deepEqual([theirs.crit, theirs.dealt, last(simulated).party[0].boosts.Def], [true, min, -1]);
  const average = play(a, b, [hit(["average", "crit"])], { luck: "best" });
  assert.equal(last(average).opponents[0].hp, last(play(a, b, [hit("crit")])).opponents[0].hp);
  assert.equal(last(average).opponents[0].boosts.Def, undefined);

  // At 90% HP the second hit only finishes Spiritomb if the first dropped Defense.
  const wins = (result) => oddsOf({ party: [a], opponents: [standing(b, { hp: 90 })] }, {}, { turns: [hit(result), hit("average")] }, 100).won;
  const chance = wins(["high", "crit"]);
  assert.ok(chance > 0 && chance < 1);
  assert.equal(wins(["high", "crit", "works"]), 1);
});

test("the extra effect offered for a critical Crunch lowers the right defense for the game", () => {
  for (const game of ["crystal", "emerald", "platinum", "black", "black-2"]) {
    const special = game === "crystal" || game === "emerald";
    const stat = special ? "SpD" : "Def";
    const attacker = mon(game, "Houndoom", "Crunch", {}, { level: 30 });
    const target = mon(game, "Snorlax", "Splash");
    const fight = play(attacker, target, [mine({ move: "Crunch", result: ["high", "crit", "works"] })]);
    const step = fight.turns[0].steps.find((s) => s.side === "party");
    assert.equal(step.strikes[0].crit, true, game);
    assert.deepEqual(step.extra, { text: "−1 " + stat + " to foe", chance: 20 }, game);
    assert.deepEqual(last(fight).opponents[0].boosts, { [stat]: -1 }, game);
  }
});

test("combined results keep a called move’s hit count and respect protection from secondary effects", () => {
  const a = mon("scarlet", "Cloyster", ["Rock Blast", "Crunch"], { ability: "Shell Armor" }, { level: 25 });
  const b = mon("scarlet", "Snorlax", "Splash", { item: "Covert Cloak" });
  const first = { move: "Metronome", calls: "Rock Blast", hits: 4, result: ["high", "crit"] };
  const fight = play(a, b, [mine(first), mine({ move: "Crunch", result: ["high", "works"] })]);
  const step = fight.turns[0].steps.find((s) => s.side === "party");
  assert.equal(step.hits, 4);
  assert.equal(step.strikes[0].dealt, hitRange(a, b, "Rock Blast", { hits: 4, crit: true }).max);
  assert.equal(last(fight).opponents[0].boosts.Def, undefined);
});

test("the plan's luck sets every roll, and one action can differ", () => {
  const [a, b] = [mon("platinum", "Garchomp", "Dragon Claw"), mon("platinum", "Lucario", "Aura Sphere")];
  const [deal, take] = [hitRange(a, b, "Dragon Claw"), hitRange(b, a, "Aura Sphere")];
  const dealt = (luck, act = {}) => play(a, b, [{ party: { 0: act } }], { luck }).turns[0].steps.map((s) => s.strikes[0]?.dealt);
  assert.deepEqual(dealt("worst"), [deal.min, take.max]);
  assert.deepEqual(dealt("best"), [deal.max, take.min]);
  const [mid] = dealt("average");
  assert.ok(mid > deal.min && mid < deal.max);
  assert.deepEqual(dealt("worst", { result: "high" })[0], deal.max);
  assert.deepEqual(dealt("worst", { result: "miss" })[0], undefined);
  assert.ok(dealt("worst", { result: "crit" })[0] > deal.max);
});

test("a hit says how likely it was to knock out", () => {
  const a = mon("platinum", "Garchomp", "Dragon Claw");
  const full = mon("platinum", "Snorlax");
  const hit = hitRange(a, full, "Dragon Claw");
  const b = mon("platinum", "Snorlax", "Splash", {}, { hp: ((hit.min + hit.max) / 2 / hit.hp) * 100 });
  const [strike] = play(a, b, [mine({ move: "Dragon Claw" })]).turns[0].steps[0].strikes;
  const want = [...damageOdds(a, b, "Dragon Claw").odds].reduce((n, [d, p]) => n + (d >= strike.before ? p : 0), 0);
  assert.ok(Math.abs(strike.chance - want) < 1e-9 && want > 0 && want < 1);
});

test("the fallen are replaced, in the order asked for", () => {
  const party = [mon("platinum", "Garchomp", "Earthquake", {}, { level: 100 })],
    foes = [mon("platinum", "Magnezone"), mon("platinum", "Lucario"), mon("platinum", "Probopass")];
  const turn = mine({ move: "Earthquake" });
  assert.deepEqual(play(party, foes, [turn]).turns[0].after.out.opponents, [1]);
  const fight = play(party, foes, [{ ...turn, next: { opponents: ["2"] } }, { party: { 0: { move: "Earthquake" } } }, {}, {}, {}]);
  assert.deepEqual(fight.turns[0].after.out.opponents, [2]);
  assert.equal(fight.over, "party");
  // Turns planned after the end aren't played.
  assert.equal(fight.turns.length, 3);
  assert.match(said(fight.turns[0].steps[0].notes), /faints/);
  assert.match(said(fight.turns[0].steps[1].notes), /faints before moving/);
});

test("switching clears stat stages and walks into hazards", () => {
  const party = [mon("platinum", "Lucario", "Swords Dance"), mon("platinum", "Charizard"), mon("platinum", "Snorlax", "Splash", { item: "Leftovers" })];
  const field = { party: { stealthRock: true, spikes: 1 } };
  const turns = [mine({ move: "Swords Dance" }), mine({ switch: "1" }), { party: { 1: { switch: "2" } }, opponents: { 0: wait } }, { party: { 2: { switch: "0" } }, opponents: { 0: wait } }];
  const fight = play(party, mon("platinum", "Snorlax"), turns, { field });
  const [, two, three, four] = fight.turns.map((t) => t.after.party);
  assert.equal(two[1].hp, two[1].max - Math.floor(two[1].max / 2));
  const { max } = three[2];
  assert.equal(three[2].hp, max - Math.floor(max / 8) * 2 + Math.floor(max / 16));
  assert.deepEqual(four[0].boosts, {});
  // The one switching in takes the hit meant for the other.
  const hit = play(party, mon("platinum", "Snorlax", "Body Slam"), [{ party: { 0: { switch: "2" } } }]);
  assert.equal(hit.turns[0].steps[0].kind, "switch");
  assert.equal(hit.turns[0].steps[1].strikes[0].mon, 2);
});

test("entering abilities work by themselves", () => {
  const one = (ability, foe = {}, game = "platinum") => play(mon(game, "Gyarados", "Splash", { ability }), mon(game, "Snorlax", "Splash", foe), [still]);
  assert.equal(last(one("Intimidate")).opponents[0].boosts.Atk, -1);
  assert.deepEqual(last(one("Intimidate", { ability: "Clear Body" })).opponents[0].boosts, {});
  assert.equal(last(one("Intimidate", { ability: "Defiant" }, "black")).opponents[0].boosts.Atk, 1);
  assert.deepEqual(last(one("Intimidate", { ability: "Inner Focus" }, "scarlet")).opponents[0].boosts, {});
  // For good until Gen VI, then five turns.
  const rain = (game) => play(mon(game, "Pelipper", "Splash", { ability: "Drizzle" }), mon(game, "Snorlax"), Array(6).fill(still));
  assert.equal(last(rain("platinum")).field.weather, "Rain");
  assert.deepEqual(rain("sword").turns.map((t) => t.after.field.weather), ["Rain", "Rain", "Rain", "Rain", undefined, undefined]);
});

test("status takes its toll in each generation", () => {
  const share = (game, status) => {
    const { hp, max } = last(play(mon(game, "Snorlax"), mon(game, "Chansey", "Splash", {}, { status }), [still])).opponents[0];
    return (max - hp) / max;
  };
  for (const [game, status, part] of [["red", "psn", 16], ["platinum", "brn", 8], ["sword", "brn", 16], ["platinum", "psn", 8]])
    assert.ok(Math.abs(share(game, status) - 1 / part) < 0.005, game + status);
  const toxic = play(mon("platinum", "Snorlax", "Toxic"), mon("platinum", "Blissey"), [mine({ move: "Toxic" }), still, still]);
  const lost = toxic.turns.map((t) => t.before.opponents[0].hp - t.after.opponents[0].hp);
  assert.deepEqual(lost, [1, 2, 3].map((n) => n * lost[0]));
  const poison = (species, details) => last(play(mon("platinum", "Snorlax", "Toxic"), mon("platinum", species, "Splash", details), [mine({ move: "Toxic" })])).opponents[0].status;
  assert.deepEqual([poison("Magnezone"), poison("Snorlax", { ability: "Immunity" }), poison("Snorlax", { item: "Lum Berry" }), poison("Snorlax")], [undefined, undefined, undefined, "tox"]);
});

test("sleep lasts as long as the luck says, and can be made to end", () => {
  const spore = mon("platinum", "Breloom", "Spore"),
    foe = mon("platinum", "Snorlax", "Body Slam");
  const asleep = (luck, act) => play(spore, foe, [{ party: { 0: { move: "Spore" } }, opponents: { 0: { move: "Body Slam" } } }, ...Array(5).fill({ party: { 0: wait }, opponents: { 0: { move: "Body Slam", ...act } } })], { luck }).turns.filter((t) => t.steps.some((s) => /is asleep/.test(said(s.notes)))).length;
  // One to four turns in Gen IV. The worst luck is the shortest on them.
  assert.equal(asleep("worst"), 1);
  assert.equal(asleep("best"), 4);
  // It still loses the turn it was put to sleep.
  assert.equal(asleep("best", { result: "works" }), 1);
});

test("an extra effect happens when the plan says so", () => {
  const a = mon("platinum", "Charizard", "Flamethrower"),
    b = mon("platinum", "Snorlax");
  const burned = (result) => last(play(a, b, [mine({ move: "Flamethrower", result })])).opponents[0].status;
  assert.deepEqual([burned(), burned("works")], [undefined, "brn"]);
  assert.deepEqual(play(a, b, [mine({ move: "Flamethrower" })]).turns[0].steps[0].extra, { chance: 10, text: "Burned" });
  const slide = (result) => play(mon("platinum", "Aerodactyl", "Rock Slide"), mon("platinum", "Snorlax", "Body Slam"), [{ party: { 0: { result } } }]).turns[0].steps[1];
  assert.equal(slide().strikes.length, 1);
  assert.match(said(slide("works").notes), /flinches/);
});

test("Protect, Substitute, Focus Sash and recovery", () => {
  const foe = mon("platinum", "Lucario", "Aura Sphere");
  const guard = play(mon("platinum", "Snorlax", "Protect"), foe, [{ party: { 0: { move: "Protect" } } }, { party: { 0: { move: "Protect" } } }]);
  assert.equal(guard.turns[0].after.party[0].hp, guard.turns[0].after.party[0].max);
  assert.match(said(guard.turns[1].steps[0].notes), /twice in a row/);
  assert.ok(last(guard).party[0].hp < last(guard).party[0].max);
  const sub = play(mon("platinum", "Crobat", "Substitute"), foe, [{ party: { 0: { move: "Substitute" } } }]);
  const { hp, max } = last(sub).party[0];
  assert.equal(hp, max - Math.floor(max / 4));
  const sash = play(mon("platinum", "Weavile", "Splash", { item: "Focus Sash" }), mon("platinum", "Lucario", "Aura Sphere", {}, { level: 100 }), [{}, {}]);
  assert.deepEqual([sash.turns[0].after.party[0].hp, sash.over], [1, "opponents"]);
  const recover = play(mon("platinum", "Starmie", "Recover", {}, { hp: 40 }), mon("platinum", "Snorlax"), [mine({ move: "Recover" })]);
  const healed = last(recover).party[0];
  assert.ok(Math.abs(healed.hp / healed.max - 0.9) < 0.01);
  const potion = play(mon("platinum", "Snorlax", "Splash", {}, { hp: 10, status: "par" }), mon("platinum", "Snorlax"), [mine({ item: "Full Restore" })]);
  assert.deepEqual([last(potion).party[0].hp, last(potion).party[0].status], [last(potion).party[0].max, undefined]);
});

test("drain, recoil and held items", () => {
  const wall = mon("platinum", "Snorlax");
  const after = (mine_, move, foe = wall) => {
    const fight = play(mine_, foe, [mine({ move, result: "average" })]);
    const [strike] = fight.turns[0].steps.find((s) => s.side === "party").strikes;
    return { ...last(fight).party[0], dealt: strike.dealt, foe: last(fight).opponents[0] };
  };
  const recoil = after(mon("platinum", "Staraptor", "Brave Bird"), "Brave Bird");
  assert.equal(recoil.max - recoil.hp, Math.floor(recoil.dealt / 3));
  const orb = after(mon("platinum", "Garchomp", "Dragon Claw", { item: "Life Orb" }), "Dragon Claw");
  assert.equal(orb.max - orb.hp, Math.floor(orb.max / 10));
  const drain = after(mon("platinum", "Venusaur", "Giga Drain", {}, { hp: 20 }), "Giga Drain");
  assert.equal(drain.hp - Math.round(drain.max * 0.2), Math.floor(drain.dealt / 2));
  assert.equal(after(mon("sword", "Lucario", "Knock Off"), "Knock Off", mon("sword", "Snorlax", "Splash", { item: "Eviolite" })).foe.spent, true);
  const berry = after(mon("platinum", "Garchomp", "Dragon Claw"), "Dragon Claw", mon("platinum", "Snorlax", "Splash", { item: "Sitrus Berry" }, { hp: 55 }));
  assert.equal(berry.foe.hp, Math.round(berry.foe.max * 0.55) - berry.dealt + Math.floor(berry.foe.max / 4));
});

test("a Choice item, a charging move and a recharge leave one thing to do", () => {
  const teams = (item, moves) => ({ party: [mon("platinum", "Garchomp", moves, { item })], opponents: [mon("platinum", "Steelix")] });
  const banded = teams("Choice Band", ["Dragon Claw", "Earthquake"]);
  const fight = playFight(banded, {}, { turns: [mine({ move: "Dragon Claw" }), mine({ move: "Earthquake" })] });
  assert.equal(fight.turns[1].steps[0].name, "Dragon Claw");
  assert.deepEqual(choices(banded, fight.turns[0].after, "party", 0).moves, ["Dragon Claw"]);
  const dig = play(mon("platinum", "Garchomp", ["Dig", "Dragon Claw"]), mon("platinum", "Blissey", "Hyper Beam"), [{ party: { 0: { move: "Dig" } } }, { party: { 0: { move: "Dragon Claw" } } }]);
  assert.match(said(dig.turns[0].steps[1].notes), /out of reach/);
  assert.equal(dig.turns[1].steps[0].name, "Dig");
  assert.ok(dig.turns[1].steps[0].strikes[0].dealt > 0);
  const beam = play(mon("platinum", "Snorlax", "Hyper Beam"), mon("platinum", "Steelix"), [mine({ move: "Hyper Beam" }), mine({ move: "Hyper Beam" })]);
  assert.match(said(beam.turns[1].steps[0].notes), /recharge/);
});

test("U-turn and Roar bring out who the plan names", () => {
  const party = [mon("platinum", "Scizor", ["U-turn", "Roar"]), mon("platinum", "Snorlax"), mon("platinum", "Starmie")],
    foes = [mon("platinum", "Blissey"), mon("platinum", "Snorlax"), mon("platinum", "Gengar")];
  const out = (act) => last(play(party, foes, [mine(act)])).out;
  assert.deepEqual(out({ move: "U-turn" }), { party: [1], opponents: [0] });
  assert.deepEqual(out({ move: "U-turn", to: "2" }), { party: [2], opponents: [0] });
  assert.deepEqual(out({ move: "Roar", to: "2" }), { party: [0], opponents: [2] });
});

test("Dragon Tail draws from the bench at impact and a chosen replacement stays fixed", () => {
  const party = ["Simisear", "Krookodile", "Swoobat"].map((s) => mon("black", s));
  const opponents = [mon("black", "Druddigon", "Dragon Tail", {}, { level: 35 })];
  const playTurn = (to, random) => {
    const turn = { party: { 0: { switch: "2" } }, opponents: { 0: { move: "Dragon Tail", result: "average", to } } };
    return playFight({ party, opponents }, {}, { turns: [turn, still] }, { random }).turns;
  };
  const [first, next] = playTurn();
  const push = first.steps[1];
  assert.equal(push.target, 2);
  assert.deepEqual(push.forcedSwitch, { side: "party", eligible: [0, 1], incoming: 0, mode: "random" });
  assert.deepEqual(next.before.out.party, [0]);
  for (const draw of [0.1, 0.9]) {
    assert.deepEqual(playTurn(undefined, () => draw)[0].after.out.party, [draw < 0.5 ? 0 : 1]);
    const [chosen, second] = playTurn("1", () => draw);
    assert.equal(chosen.steps[1].forcedSwitch.mode, "chosen");
    assert.deepEqual(second.before.out.party, [1]);
  }
  // A pick made before editing the switch is no longer eligible.
  assert.equal(playTurn("2", () => 0.9)[0].steps[1].forcedSwitch.mode, "random");
  assert.deepEqual(playTurn("2", () => 0.9)[0].after.out.party, [1]);
});

test("forced switch odds sample every eligible Pokémon and respect entry hazards", () => {
  const party = [mon("black", "Druddigon", "Dragon Tail", {}, { level: 25 })];
  const opponents = [mon("black", "Snorlax"), mon("black", "Pidgey", "Splash", {}, { hp: 1 }), mon("black", "Starmie")];
  const field = { opponents: { stealthRock: true } };
  const odds = (to) => oddsOf({ party, opponents }, field, { turns: [mine({ move: "Dragon Tail", result: "average", to })] }, 200);
  const random = odds();
  assert.ok(random.opponents[1] > 0.35 && random.opponents[1] < 0.65);
  assert.deepEqual(odds(), random);
  assert.equal(odds("1").opponents[1], 1);
  assert.equal(odds("2").opponents[1], 0);
});

test("forced switches exclude both active slots in doubles and stop when no switch occurs", () => {
  const allies = ["Snorlax", "Starmie", "Skarmory"].map((s) => mon("black", s));
  for (const move of ["Dragon Tail", "Circle Throw", "Roar", "Whirlwind"]) {
    const fight = play(mon("black", "Druddigon", move, {}, { level: 25 }), allies,
      [mine({ move, target: "1" })], { field: { double: true } });
    const step = fight.turns[0].steps.find((s) => s.side === "party");
    assert.deepEqual(step.forcedSwitch, { side: "opponents", eligible: [2], incoming: 2, mode: "only" }, move);
    assert.deepEqual(last(fight).out.opponents, [0, 2]);
  }
  const dragon = mon("black", "Druddigon", "Dragon Tail");
  const stopped = (target, act, user = dragon) => {
    const turn = { party: { 0: { move: "Dragon Tail", ...act } }, opponents: { 0: { move: target.moves[0] } } };
    const fight = play(user, [target, allies[1]], [turn]);
    const step = fight.turns[0].steps.find((s) => s.side === "party");
    assert.equal(step.forcedSwitch, undefined);
    assert.doesNotMatch(said(step.notes), /dragged/);
    return step;
  };
  stopped(allies[0], { result: "miss" });
  stopped(mon("black", "Snorlax", "Protect"));
  stopped(mon("black", "Snorlax", "Ingrain"));
  stopped(mon("black", "Octillery", "Splash", { ability: "Suction Cups" }));
  stopped(mon("black", "Pidgey", "Splash", {}, { level: 1 }));
  stopped(mon("black", "Snorlax", "Splash", { item: "Rocky Helmet" }), {}, mon("black", "Druddigon", "Dragon Tail", {}, { hp: 1 }));
  assert.match(said(stopped(mon("black", "Pidgey", "Substitute", {}, { level: 20 })).notes), /loses its Substitute/);
  assert.deepEqual(last(play(dragon, allies[0], [mine({ move: "Dragon Tail" })])).out.opponents, [0]);
  const fight = play([mon("black", "Pidgey", "Splash", {}, { level: 1 }), ...allies], dragon, [
    { opponents: { 0: { move: "Dragon Tail" } } },
    { opponents: { 0: { move: "Dragon Tail" } } },
  ]);
  assert.equal(fight.turns[1].before.party[0].hp, 0);
  assert.deepEqual(fight.turns[1].steps.find((s) => s.side === "opponents").forcedSwitch.eligible, [2, 3]);
});

test("field moves last their time and hit those who come in later", () => {
  const party = mon("platinum", "Bronzong", ["Trick Room", "Stealth Rock", "Reflect"]);
  const foes = [mon("platinum", "Crobat", "Air Slash"), mon("platinum", "Charizard")];
  const fight = play(party, foes, [mine({ move: "Trick Room" }), mine({ move: "Stealth Rock" }), mine({ move: "Reflect" }), { party: { 0: wait }, opponents: { 0: { switch: "1" } } }, still, still]);
  assert.deepEqual(fight.turns.map((t) => !!t.after.field.trickRoom), [true, true, true, true, false, false]);
  const { hp, max } = fight.turns[3].after.opponents[1];
  assert.equal(max - hp, Math.floor(max / 2));
  assert.equal(fight.turns[3].after.clocks["party.reflect"], 3);
  // The slow one goes first while it lasts.
  const order = play(party, foes, [mine({ move: "Trick Room" }), {}]);
  assert.equal(order.turns[1].steps[0].side, "party");
});

test("doubles keep two out, turn onto whoever is left, and honor partners", () => {
  const field = { double: true };
  const party = [mon("platinum", "Garchomp", ["Dragon Claw", "Earthquake"], {}, { level: 100 }), mon("platinum", "Clefable", ["Follow Me", "Helping Hand"]), mon("platinum", "Snorlax")];
  const foes = [mon("platinum", "Lucario", "Aura Sphere"), mon("platinum", "Magnezone", "Thunderbolt"), mon("platinum", "Starmie", "Surf")];
  const idle = { 0: wait, 1: wait, 2: wait };
  const lure = play(party, foes, [{ party: { 0: wait, 1: { move: "Follow Me" } }, opponents: { 0: { target: "0" }, 1: wait } }], { field });
  assert.deepEqual(lure.turns[0].steps.find((s) => s.side === "opponents" && s.name).strikes.map((s) => s.mon), [1]);
  const quake = play(party, foes, [{ party: { 0: { move: "Earthquake" }, 1: wait }, opponents: idle }], { field });
  assert.equal(quake.turns[0].steps[0].strikes.length, 3);
  // One replacement for two empty places.
  assert.deepEqual(last(quake).out.opponents, [2, null]);
  assert.equal(quake.over, null);
  // Both aim at the same foe. The second finds it gone.
  const [a, b] = [mon("platinum", "Garchomp", "Dragon Claw", {}, { level: 100 }), mon("platinum", "Weavile", "Ice Punch", {}, { level: 100 })];
  const both = play([a, b], foes, [{ party: { 0: { move: "Dragon Claw", target: "0" }, 1: { move: "Ice Punch", target: "0" } }, opponents: idle }], { field });
  assert.deepEqual(both.turns[0].steps.flatMap((s) => s.strikes.map((x) => x.mon)), [0, 1]);
});

test("odds repeat, hold to what the plan says, and match a known chance", () => {
  const a = mon("platinum", "Garchomp", "Dragon Claw"),
    foe = mon("platinum", "Snorlax");
  const hit = hitRange(a, foe, "Dragon Claw");
  const b = mon("platinum", "Snorlax", "Splash", {}, { hp: ((hit.min + hit.max) / 2 / hit.hp) * 100 });
  const teams = { party: [a], opponents: [b] };
  const turns = [mine({ move: "Dragon Claw" })];
  const odds = oddsOf(teams, {}, { turns }, 4000);
  assert.deepEqual(odds, oddsOf(teams, {}, { turns }, 4000));
  // Its rolls, or a critical hit one time in sixteen.
  const [strike] = playFight(teams, {}, { turns }).turns[0].steps[0].strikes;
  const want = strike.chance * (15 / 16) + 1 / 16;
  assert.ok(Math.abs(odds.won - want) < 0.03, `${odds.won} for ${want}`);
  assert.equal(odds.unhurt, 1);
  assert.equal(oddsOf(teams, {}, { turns: [mine({ move: "Dragon Claw", result: "miss" })] }, 50).won, 0);
  assert.equal(oddsOf(teams, {}, { turns: [mine({ move: "Dragon Claw", result: "high" })] }, 50).won, 1);
});

test("every generation plays a long fight through without a broken number", () => {
  const list = { red: ["Starmie", "Snorlax", "Gengar"], emerald: ["Swampert", "Gardevoir", "Breloom"], platinum: ["Garchomp", "Spiritomb", "Togekiss"], black: ["Hydreigon", "Volcarona", "Ferrothorn"], sword: ["Dragapult", "Corviknight", "Toxapex"], scarlet: ["Kingambit", "Garganacl", "Meowscarada"], "radical-red": ["Garchomp", "Gengar", "Snorlax"] };
  for (const [game, names] of Object.entries(list))
    for (const double of [false, true]) {
      const team = () => names.map((n) => combatant({ species: n, level: 60 }, false, battleRules(game)));
      const teams = { party: team(), opponents: team() };
      const fight = playFight(teams, double && game !== "red" ? { double } : {}, { luck: "average", turns: Array(40).fill({}) });
      for (const { after } of fight.turns) for (const b of [...after.party, ...after.opponents]) assert.ok(Number.isInteger(b.hp) && b.hp >= 0 && b.hp <= b.max, game);
      const odds = oddsOf(teams, {}, { turns: Array(10).fill({}) }, 20);
      assert.ok([...odds.party, ...odds.opponents].every((n) => n >= 0 && n <= 1), game);
    }
});

test("the API plays a plan and turns away a broken one", () => {
  const run = createRun(newRun({ game: "platinum", guided: true }));
  const [a, b] = ["Garchomp", "Starmie"].map((species, i) => {
    const id = crypto.randomUUID();
    run.members.push({ id, species, name: "", level: 60, slot: i + 1, version: "", details: { move1: ["Earthquake", "Surf"][i] } });
    return id;
  });
  const ask = (fight, rest = {}) => analysis(run, { step: "Cynthia", fight, ...rest }).fight;
  const fight = ask({ luck: "worst", leads: { party: [b] }, turns: [{ party: { [b]: { move: "Surf", result: "crit" } } }, { party: { [b]: { switch: a } }, next: { opponents: [2] } }], tries: 20 });
  assert.equal(fight.turns.length, 2);
  assert.deepEqual(fight.turns[0].before.out, { party: [1], opponents: [0] });
  assert.equal(fight.turns[0].steps.find((s) => s.side === "party").strikes[0].crit, true);
  assert.deepEqual([fight.odds.tries, fight.odds.party.length], [20, 2]);
  assert.equal(ask({}).odds, undefined);
  assert.equal(ask({ turns: [{}] }, { conditions: { opponents: { 0: { hp: 50 } } } }).turns[0].before.opponents[0].hp, Math.round(ask({ turns: [{}] }).turns[0].before.opponents[0].max / 2));
  const act = (value) => ({ turns: [{ party: { [a]: value } }] });
  for (const bad of [{ luck: "good" }, { tries: 501 }, { turns: Array(51).fill({}) }, { leads: { party: [a, a] } }, { leads: { opponents: [9] } }, { turns: [{ party: { nobody: {} } }] }, act({ move: "Surf", switch: b }), act({ result: "maybe" }), act({ target: 9 }), act({ to: "x" }), act({ move: 4 }), act({ hp: 1 })])
    assert.throws(() => ask(bad), undefined, JSON.stringify(bad));
  assert.deepEqual(JSON.parse(JSON.stringify(fight)), fight);
});
