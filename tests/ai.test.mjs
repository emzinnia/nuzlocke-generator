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

const games = ["ruby", "sapphire", "emerald", "firered", "leafgreen", "diamond", "pearl", "platinum", "heartgold", "soulsilver"];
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

test("every story fight in Gen III and IV knows its trainer", async () => {
  for (const game of games)
    for (const [step, parties] of Object.entries(JSON.parse(await readFile(`data/games/${game}/trainers.json`, "utf8"))))
      for (const choice of Object.keys(parties)) {
        const mind = mindFor(game, step, choice);
        assert.ok(mind, `${game} ${step} ${choice}`);
        // Two trainers' parties make up the whole team.
        if (mind.first) assert.ok(mind.items.length === 2 && mind.first < parties[choice].length, step);
      }
  assert.equal(mindFor("black", "Lenora"), undefined);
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
  const list = { ruby: "Wallace", emerald: "Tate and Liza", firered: "Lance", diamond: "Cynthia", platinum: "Volkner", heartgold: "Lance" };
  for (const [game, wanted] of Object.entries(list)) {
    const names = battleRules(game).gen === 3 ? ["Swampert", "Gardevoir", "Breloom"] : ["Garchomp", "Milotic", "Lucario"];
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
  await assert.rejects(start("black", "Lenora", { ai: true, turns: [{}] }), /Gen III and IV/);
  await assert.rejects(start("platinum", "Cynthia", { ai: "yes", turns: [{}] }));
});
