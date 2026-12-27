import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { loadEngine } from "../src/battle/engine.ts";
import { battleRules } from "../src/battle/generations.ts";
import { loadMinds, mindFor } from "../src/battle/ai.ts";
import { combatant, opponentTeam } from "../src/red/battle.ts";
import { analysis, ready } from "../src/api-analysis.ts";
import { newRun } from "../src/api.ts";
import { createRun } from "../src/library.ts";
import { isDouble } from "../src/battle/doubles.ts";
import { oddsOf, playFight } from "../src/battle/fight.ts";

const early = ["red", "blue", "yellow", "gold", "silver", "crystal"];
const games = [...early, "ruby", "sapphire", "emerald", "firered", "leafgreen", "diamond", "pearl", "platinum", "heartgold", "soulsilver"];
await Promise.all(games.flatMap((g) => [loadEngine(g), loadMinds(g)]));
const mon = (game, species, moves, level = 50, details = {}) =>
  combatant({ species, level, details: { ...Object.fromEntries([moves].flat().map((m, i) => ["move" + (i + 1), m])), ...details } }, false, battleRules(game));
const fight = (game, step, party, turns, { tweaks, choice = "", mind = mindFor(game, step, choice), ...plan } = {}) => {
  const teams = { party: [party].flat(), opponents: opponentTeam(step, choice, game, tweaks) };
  return { teams, ...playFight(teams, { double: isDouble(game, step) }, { ai: true, turns, ...plan }, { mind }) };
};
const wait = { party: { 0: { move: null }, 1: { move: null } } };
const theirs = (f, n = 0) => f.turns[n].steps.filter((s) => s.side === "opponents");
const shares = (step) => Object.fromEntries(step.options.map((o) => [o.act.move ?? o.act.item ?? "to " + o.act.switch, o.share]));

test("every story fight from Gen I to IV knows its trainer", async () => {
  for (const game of games)
    for (const [step, parties] of Object.entries(JSON.parse(await readFile(`data/games/${game}/trainers.json`, "utf8"))))
      for (const choice of Object.keys(parties)) {
        const mind = mindFor(game, step, choice);
        assert.ok(mind, `${game} ${step} ${choice}`);
        // Two trainers' parties make up the whole team.
        if (mind.first) assert.ok(mind.items.length === 2 && mind.first < parties[choice].length, step);
      }
  assert.equal(mindFor("black", "Lenora"), undefined);
  // Green's code differs from Red's, and nobody has published it.
  assert.equal(mindFor("green", "Brock"), undefined);
});

test("opponents only think for themselves when the plan asks", () => {
  const garchomp = mon("platinum", "Garchomp", "Earthquake", 60);
  const off = fight("platinum", "Cynthia", garchomp, [{}], { ai: undefined });
  assert.ok(off.turns[0].steps.every((s) => !s.options));
  const [step] = theirs(fight("platinum", "Cynthia", garchomp, [{}]));
  assert.ok(Math.abs(step.options.reduce((n, o) => n + o.share, 0) - 1) < 1e-9);
  assert.equal(step.name, step.options[0].act.move);
  // One you choose stays as you chose it.
  const [set] = theirs(fight("platinum", "Cynthia", garchomp, [{ opponents: { 0: { move: "Silver Wind" } } }]));
  assert.equal(set.name, "Silver Wind");
  // What it would have done is still there to compare.
  assert.deepEqual(set.options, step.options);
});

test("a trainer that looks for a knockout takes it", () => {
  // Marshtomp can't live through Giga Drain, and nothing else would finish it.
  const swampert = mon("emerald", "Marshtomp", "Tackle", 15);
  const tweaks = { 0: { moves: ["Giga Drain", "Growl", "Harden", "Tackle"] } };
  assert.deepEqual(shares(theirs(fight("emerald", "Flannery", swampert, [wait], { tweaks }))[0]), { "Giga Drain": 1 });
});

test("Diamond’s trainers only rule out moves that do nothing", () => {
  const tweaks = { 0: { moves: ["Shadow Ball", "Dark Pulse", "Psychic", "Silver Wind"] } };
  const [step] = theirs(fight("diamond", "Cynthia", mon("diamond", "Snorlax", "Body Slam", 60), [wait], { tweaks }));
  const found = shares(step);
  // Ghost moves do nothing to Snorlax. The other three are as likely as each other.
  assert.equal(found["Shadow Ball"], undefined);
  for (const move of ["Dark Pulse", "Psychic", "Silver Wind"]) assert.ok(Math.abs(found[move] - 1 / 3) < 0.09, `${move} ${found[move]}`);
});

test("a trainer sends in who hits hardest by type", () => {
  // Garchomp's Dragon typing makes it the one for another Dragon.
  const f = fight("platinum", "Cynthia", mon("platinum", "Garchomp", "Earthquake", 100), [{ party: { 0: { move: "Earthquake", result: "high" } }, opponents: { 0: { move: null } } }], { tweaks: { 0: { hp: 1 } } });
  assert.equal(f.teams.opponents[f.turns[0].after.out.opponents[0]].species, "Garchomp");
  // A plan can still say otherwise.
  const g = fight("platinum", "Cynthia", mon("platinum", "Garchomp", "Earthquake", 100), [{ party: { 0: { move: "Earthquake", result: "high" } }, opponents: { 0: { move: null } }, next: { opponents: ["1"] } }], { tweaks: { 0: { hp: 1 } } });
  assert.deepEqual(g.turns[0].after.out.opponents, [1]);
});

test("a trainer heals below a quarter, until its bag is empty", () => {
  const blissey = mon("emerald", "Blissey", "Seismic Toss", 50);
  const tweaks = Object.fromEntries([0, 1, 2, 3].map((i) => [i, { hp: 20 }]));
  const f = fight("emerald", "Flannery", blissey, [wait, wait, wait], { tweaks });
  assert.deepEqual([theirs(f)[0].kind, theirs(f)[0].name], ["item", "Hyper Potion"]);
  // The second is saved until fewer are left, so nothing is used next turn.
  assert.equal(f.turns.filter((_, n) => theirs(f, n)[0].kind === "item").length, 1);
});

test("two trainers lead and replace with their own", () => {
  const step = "Flint & Volkner";
  const { first } = mindFor("platinum", step);
  const team = ["Garchomp", "Milotic"].map((s) => mon("platinum", s, ["Surf", "Earthquake"], 100));
  const f = fight("platinum", step, team, Array(8).fill({}));
  assert.deepEqual(f.turns[0].before.out.opponents, [0, first]);
  for (const { after } of f.turns)
    after.out.opponents.forEach((i, slot) => assert.ok(i === null || i < first === (slot === 0), `${i} in ${slot}`));
});

test("whole fights play through, the same each time", () => {
  const list = { red: "Lance", yellow: "Agatha", gold: "Lance", crystal: "Karen", ruby: "Wallace", emerald: "Tate and Liza", firered: "Lance", diamond: "Cynthia", platinum: "Volkner", heartgold: "Lance" };
  for (const [game, wanted] of Object.entries(list)) {
    const names = battleRules(game).gen < 3 ? ["Snorlax", "Starmie", "Tauros"] : battleRules(game).gen === 3 ? ["Swampert", "Gardevoir", "Breloom"] : ["Garchomp", "Milotic", "Lucario"];
    const party = names.map((n) => combatant({ species: n, level: 60 }, false, battleRules(game)));
    const step = mindFor(game, wanted) ? wanted : undefined;
    if (!step) continue;
    const { teams, turns } = fight(game, step, party, Array(12).fill({}));
    for (const { after } of turns) for (const b of [...after.party, ...after.opponents]) assert.ok(Number.isInteger(b.hp) && b.hp >= 0 && b.hp <= b.max, game);
    const odds = () => oddsOf(teams, { double: isDouble(game, step) }, { ai: true, turns: Array(6).fill({}) }, 20, mindFor(game, step));
    assert.deepEqual(odds(), odds());
  }
});

test("a trainer sees what lasts, and gets out before Perish Song", () => {
  const swampert = mon("emerald", "Swampert", ["Tackle", "Confuse Ray", "Perish Song", "Sand-Attack"], 50);
  const again = { 0: { moves: ["Confuse Ray", "Tackle"] } };
  const f = fight("emerald", "Flannery", swampert, [{ ...wait, opponents: { 0: { move: "Confuse Ray" } } }, wait], { tweaks: again });
  // It's confused already, so the AI doesn't do it twice.
  assert.equal(shares(theirs(f, 1)[0])["Confuse Ray"], undefined);
  const sung = fight("emerald", "Flannery", swampert, [{ party: { 0: { move: "Perish Song" } }, opponents: { 0: { move: null } } }, ...Array(3).fill({ ...wait, opponents: {} })]);
  assert.equal(theirs(sung, 3)[0].kind, "switch");
});

test("a Gen I trainer steps in when its turn comes", () => {
  // Brock cures any status, so there's no chance in it.
  const f = (species) => fight("red", "Brock", mon("red", species, ["Thunder Wave", "Splash"], 10), [{ party: { 0: { move: "Thunder Wave", result: "works" } } }, wait], { leads: { opponents: ["0"] }, tweaks: { 0: { status: "psn" } } });
  const [step] = theirs(f("Magikarp"));
  assert.deepEqual([step.kind, step.name], ["item", "Full Heal"]);
  assert.deepEqual(step.options, [{ act: { item: "Full Heal" }, share: 1 }]);
  // Each one can only be helped so many times.
  const sick = fight("red", "Misty", mon("red", "Magikarp", "Splash", 10), Array(3).fill({ ...wait, opponents: { 0: { item: "X Defense" } } }));
  assert.ok(sick.turns.every((_, n) => theirs(sick, n)[0].kind === "item"));
  const after = fight("red", "Misty", mon("red", "Magikarp", "Splash", 10), [{ ...wait, opponents: { 0: { item: "X Defense" } } }, wait]);
  assert.ok(theirs(after, 1)[0].options.every((o) => !o.act.item));
});

test("a Gen I trainer uses an item in Speed order, and you use yours first", () => {
  const order = (level, party) => fight("red", "Misty", mon("red", "Electrode", "Tackle", level), [{ party: { 0: party }, opponents: { 0: { item: "X Defense" } } }], { ai: undefined }).turns[0].steps.map((s) => s.side);
  assert.deepEqual(order(60, { move: "Tackle" }), ["party", "opponents"]);
  assert.deepEqual(order(2, { move: "Tackle" }), ["opponents", "party"]);
  assert.deepEqual(order(2, { item: "Potion" }), ["party", "opponents"]);
});

test("a Gen I trainer picks its move once you’ve switched, and a Gen II trainer before", () => {
  const tweaks = { 0: { moves: ["Thunderbolt", "Earthquake"] } };
  const party = (game) => [mon(game, "Gyarados", "Splash", 60), mon(game, "Sandslash", "Splash", 60)];
  const change = [{ party: { 0: { switch: "1" } } }];
  const red = shares(theirs(fight("red", "Lance", party("red"), change, { tweaks }))[0]);
  // Electric does nothing to Sandslash, so the other move is always better.
  assert.equal(red.Thunderbolt, undefined);
  const gold = shares(theirs(fight("gold", "Lance", party("gold"), change, { tweaks }))[0]);
  assert.ok(gold.Thunderbolt > 0.5, JSON.stringify(gold));
});

test("a Gen II trainer heals before you attack, and only its highest level", () => {
  const tweaks = { 5: { hp: 20 }, 0: { hp: 20 } };
  const f = fight("gold", "Lance", mon("gold", "Electrode", ["Splash", "Tackle"], 100), [{ party: { 0: { move: "Tackle", result: "miss" } } }, wait], { tweaks, leads: { opponents: ["5"] } });
  const [first] = f.turns[0].steps;
  assert.deepEqual([first.side, first.kind, first.name], ["opponents", "item", "Full Restore"]);
  assert.equal(f.turns[0].after.opponents[5].hp, f.turns[0].after.opponents[5].max);
  // Only its highest level gets one.
  const low = fight("gold", "Lance", mon("gold", "Electrode", "Splash", 100), [wait], { tweaks });
  assert.ok(theirs(low)[0].options.every((o) => !o.act.item));
});

test("Guard Spec. and X Accuracy last until their holder leaves", () => {
  const two = ["Snorlax", "Chansey"].map((s) => mon("gold", s, ["Tackle", "Growl", "Sand-Attack"], 50));
  const still = { 0: { move: null } };
  const f = fight("gold", "Falkner", two, [{ party: { 0: { item: "Guard Spec." } }, opponents: still }, { party: { 0: { item: "X Accuracy" } }, opponents: still }, ...Array(5).fill({ party: { 0: { move: null } }, opponents: still }), { party: { 0: { switch: "1" } }, opponents: still }], { ai: undefined });
  assert.ok(f.turns[6].after.field.party.mist && f.turns[6].after.party[0].marks.X_ACCURACY);
  assert.ok(!f.turns[7].after.field.party?.mist && !f.turns[7].after.party[0].marks?.X_ACCURACY);
});

test("the API takes it for the fights that have it", async () => {
  const start = async (game, step, fight) => {
    const run = createRun(newRun({ game, guided: true }));
    run.members.push({ id: crypto.randomUUID(), species: "Snorlax", name: "", level: 60, slot: 1, version: "", details: { move1: "Body Slam" } });
    const input = { step, fight };
    await ready(run, input);
    return analysis(run, input).fight;
  };
  const played = await start("platinum", "Cynthia", { ai: true, turns: [{}], tries: 10 });
  assert.ok(played.turns[0].steps.some((s) => s.options?.length));
  assert.equal(played.odds.tries, 10);
  assert.deepEqual(JSON.parse(JSON.stringify(played)), played);
  await assert.rejects(start("black", "Lenora", { ai: true, turns: [{}] }), /Gen I to IV/);
  await assert.rejects(start("platinum", "Cynthia", { ai: "yes", turns: [{}] }));
});
