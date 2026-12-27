import { test } from "node:test";
import assert from "node:assert/strict";
import { loadEngine } from "../src/battle/engine.ts";
import { battleRules } from "../src/battle/generations.ts";
import { loadMinds, mindFor } from "../src/battle/ai.ts";
import { combatant, opponentTeam } from "../src/red/battle.ts";
import { choices, oddsOf, playFight } from "../src/battle/fight.ts";

const games = ["red", "yellow", "gold", "emerald", "platinum", "black", "x"];
await Promise.all(games.flatMap((g) => [loadEngine(g), loadMinds(g)]));
const mon = (game, species, moves, level = 50) =>
  combatant({ species, level, details: Object.fromEntries([moves].flat().map((m, i) => ["move" + (i + 1), m])) }, false, battleRules(game));
const play = (party, opponents, turns, more = {}) => playFight({ party: [party].flat(), opponents: [opponents].flat() }, {}, { turns, ...more });
const turns = (n) => Array(n).fill({});
const steps = (f, side) => f.turns.map((t) => t.steps.find((s) => s.side === side));
const dealt = (f, side = "party") => steps(f, side).map((s) => s?.strikes[0]?.dealt ?? null);
const said = (f) => f.turns.flatMap((t) => [...t.steps.flatMap((s) => s.notes), ...t.end]).map((n) => n.text).join("; ");
const mine = (act) => ({ party: { 0: act } });

test("in Gen I, Wrap repeats itself while its target can’t move", () => {
  const f = play(mon("red", "Dragonite", "Wrap", 60), mon("red", "Snorlax", "Tackle"), turns(4));
  const [first, ...rest] = dealt(f);
  assert.ok(first > 0 && rest.slice(0, 2).every((d) => d === first));
  assert.ok(steps(f, "opponents").slice(0, 3).every((s) => !s.strikes.length && /caught in Wrap/.test(s.notes[0].text)));
  // It never misses once it has hold.
  const sure = play(mon("red", "Dragonite", "Wrap", 60), mon("red", "Snorlax", "Tackle"), [{}, mine({ result: "miss" })]);
  assert.equal(dealt(sure)[1], first);
  // A slower one lets its target move first, once.
  const slow = play(mon("red", "Snorlax", "Wrap"), mon("red", "Dragonite", "Slam"), turns(3));
  assert.ok(dealt(slow, "opponents")[0] > 0);
  assert.deepEqual(dealt(slow, "opponents").slice(1), [null, null]);
  // A Ghost is held without being hurt.
  const ghost = play(mon("red", "Dragonite", "Wrap", 60), mon("red", "Gengar", "Tackle"), [mine({ move: "Wrap" }), {}]);
  assert.equal(ghost.turns[1].after.opponents[0].hp, ghost.turns[1].after.opponents[0].max);
  assert.match(steps(ghost, "opponents")[1].notes[0].text, /caught in Wrap/);
});

test("switching gets out of Wrap in Gen I, for either side", () => {
  const party = [mon("red", "Snorlax", "Tackle"), mon("red", "Onix", "Tackle")];
  const f = play(party, mon("red", "Dragonite", "Wrap", 60), [{}, mine({ switch: "1" })]);
  assert.deepEqual(f.turns[1].after.out.party, [1]);
  // It has to take hold again.
  assert.equal(f.turns[1].after.opponents[0].going.left, 2);
  // Whoever is using it can stop as well.
  const teams = { party: [mon("red", "Dragonite", ["Wrap", "Slam"], 60), party[1]], opponents: [party[0]] };
  const forced = play(teams.party, teams.opponents, [mine({ move: "Wrap" })]).turns[0].after;
  assert.deepEqual(choices(teams, forced, "party", 0).moves, ["Wrap"]);
  assert.ok(!choices(teams, forced, "party", 0).held);
  assert.deepEqual(choices(teams, forced, "opponents", 0).moves, []);
  // From Gen II on it only hurts and traps.
  const gold = play(mon("gold", "Dragonite", "Wrap", 60), mon("gold", "Snorlax", "Tackle"), turns(2));
  assert.ok(dealt(gold, "opponents").every((d) => d > 0));
});

test("Thrash keeps going, then confuses", () => {
  for (const [game, luck, count] of [["red", "best", 3], ["red", "worst", 4], ["gold", "best", 2], ["gold", "worst", 3], ["emerald", "best", 2], ["emerald", "worst", 3], ["x", "worst", 3]]) {
    const f = play(mon(game, "Nidoking", ["Thrash", "Tackle"]), mon(game, "Snorlax", "Splash", 100), [mine({ move: "Thrash" }), ...Array(5).fill(mine({ move: "Tackle" }))], { luck });
    const used = steps(f, "party").findIndex((s) => s.name === "Tackle");
    const other = { best: "worst", worst: "best" }[luck];
    const g = play(mon(game, "Nidoking", ["Thrash", "Tackle"]), mon(game, "Snorlax", "Splash", 100), [mine({ move: "Thrash" }), ...Array(5).fill(mine({ move: "Tackle" }))], { luck: other });
    // Luck decides between the two lengths.
    assert.ok([used, steps(g, "party").findIndex((s) => s.name === "Tackle")].includes(count), `${game} ${count}`);
    assert.match(said(f), /is confused/);
  }
});

test("losing a turn ends a move that goes on", () => {
  const thrash = (game) => {
    const teams = { party: [combatant({ species: "Nidoking", level: 50, details: { move1: "Thrash", move2: "Tackle" } }, false, battleRules(game), { status: "par" })], opponents: [mon(game, "Snorlax", "Splash", 100)] };
    teams.party[0].standing = { ...teams.party[0].standing, status: "par" };
    return playFight(teams, {}, { turns: [mine({ move: "Thrash" }), mine({ result: "stopped" }), mine({ move: "Tackle" })] });
  };
  for (const game of ["red", "gold", "platinum"]) assert.equal(steps(thrash(game), "party")[2].name, "Tackle", game);
  // Rollout starts over after a miss.
  const roll = play(mon("gold", "Miltank", "Rollout"), mon("gold", "Snorlax", "Growl", 100), [{}, {}, mine({ result: "miss" }), {}]);
  const [a, b, c, d] = dealt(roll);
  assert.ok(b > a && c === null && d === a);
});

test("Rollout and Fury Cutter double, and Defense Curl doubles Rollout again", () => {
  for (const game of ["gold", "emerald", "x"]) {
    const hits = dealt(play(mon(game, "Miltank", "Rollout"), mon(game, "Snorlax", "Splash", 100), turns(6), { luck: "best" }));
    for (let n = 1; n < 5; n++) assert.ok(Math.abs(hits[n] / hits[n - 1] - 2) < 0.3, `${game} ${hits}`);
    // The sixth turn is a new one.
    assert.equal(hits[5], hits[0]);
  }
  const curled = play(mon("gold", "Miltank", ["Rollout", "Defense Curl"]), mon("gold", "Snorlax", "Growl", 100), [mine({ move: "Defense Curl" }), mine({ move: "Rollout" })]);
  const plain = play(mon("gold", "Miltank", "Rollout"), mon("gold", "Snorlax", "Growl", 100), turns(1));
  assert.ok(Math.abs(dealt(curled)[1] - 2 * dealt(plain)[0]) < 2);
  const cut = dealt(play(mon("gold", "Scyther", ["Fury Cutter", "Growl"]), mon("gold", "Snorlax", "Growl", 100), [...Array(3).fill(mine({ move: "Fury Cutter" })), mine({ move: "Growl" }), mine({ move: "Fury Cutter" })]));
  assert.ok(cut[2] > cut[1] && cut[1] > cut[0] && cut[4] === cut[0]);
});

test("Bide sends back double what it took", () => {
  for (const game of ["red", "gold", "emerald"]) {
    const f = play(mon(game, "Onix", "Bide", 60), mon(game, "Pikachu", "Tackle", 40), [mine({ move: "Bide" }), ...turns(3)], { luck: "average" });
    const at = steps(f, "party").findIndex((s) => s.strikes.length);
    const before = f.turns[at].steps.findIndex((s) => s.side === "party");
    const taken = f.turns.slice(0, at + 1).flatMap((t, n) => t.steps.filter((s, k) => s.side === "opponents" && (n < at || k < before) && !(n === 0 && k < t.steps.findIndex((x) => x.side === "party")))).reduce((n, s) => n + s.strikes[0].dealt, 0);
    assert.equal(dealt(f)[at], taken * 2, game);
  }
  const idle = play(mon("emerald", "Onix", "Bide", 60), mon("emerald", "Pikachu", "Growl", 40), [mine({ move: "Bide" }), ...turns(2)]);
  assert.match(said(idle), /had taken no damage/);
});

test("Rage builds in its own way in each generation", () => {
  const rage = (game, acts) => play(mon(game, "Gyarados", ["Rage", "Splash"], 40), mon(game, "Snorlax", "Tackle", 45), acts);
  const on = mine({ move: "Rage" }),
    off = mine({ move: "Splash" });
  // Nothing else can be picked once it starts.
  assert.deepEqual(steps(rage("red", [on, off, off]), "party").map((s) => s.name), ["Rage", "Rage", "Rage"]);
  assert.equal(rage("red", [on, off, off]).turns[2].after.party[0].boosts.Atk, 3);
  const gold = rage("gold", [on, on, on, off, on]);
  assert.ok(dealt(gold)[2] > dealt(gold)[1] && dealt(gold)[4] === dealt(gold)[0]);
  assert.equal(gold.turns[4].after.party[0].boosts.Atk, undefined);
  assert.equal(rage("emerald", [on, off]).turns[1].after.party[0].boosts.Atk, 1);
});

test("nobody sleeps through an Uproar", () => {
  const f = play(mon("emerald", "Exploud", "Uproar"), mon("emerald", "Snorlax", "Rest", 100), [{ ...mine({ move: "Uproar" }), opponents: { 0: { move: "Rest" } } }, { opponents: { 0: { move: "Rest" } } }]);
  assert.equal(f.turns[1].after.opponents[0].status, undefined);
});

test("a caught trainer can still use an item or switch, but never picks a move", () => {
  const party = [mon("red", "Dragonite", "Wrap", 30)];
  const opponents = opponentTeam("Agatha", "", "red");
  const f = playFight({ party, opponents }, {}, { ai: true, turns: [mine({ move: "Wrap" }), mine({ move: "Wrap" })] }, { mind: mindFor("red", "Agatha") });
  const [, second] = steps(f, "opponents");
  assert.ok(!second || second.kind !== "move");
  for (const { act } of second?.options ?? []) assert.ok(act.switch || act.item || act.move === null);
});

test("every generation plays these through by chance without a broken number", () => {
  const moves = ["Wrap", "Thrash", "Bide", "Rage", "Rollout", "Uproar", "Outrage", "Fury Cutter", "Fire Spin", "Petal Dance"];
  for (const game of games)
    for (let n = 0; n < moves.length; n += 2) {
      const set = [...moves.slice(n, n + 2), "Tackle"];
      const teams = { party: ["Dragonite", "Gengar"].map((s) => mon(game, s, set)), opponents: ["Snorlax", "Gengar"].map((s) => mon(game, s, set)) };
      const plan = { turns: Array.from({ length: 8 }, (_, t) => ({ party: { 0: { move: set[t % 3] } }, opponents: { 0: { move: set[(t + 1) % 3] } } })) };
      const odds = oddsOf(teams, {}, plan, 25);
      assert.ok([odds.won, odds.lost, ...odds.party].every((x) => x >= 0 && x <= 1));
      for (const { after } of playFight(teams, {}, plan).turns) for (const b of [...after.party, ...after.opponents]) assert.ok(Number.isInteger(b.hp) && b.hp >= 0 && b.hp <= b.max, `${game} ${set}`);
    }
});
