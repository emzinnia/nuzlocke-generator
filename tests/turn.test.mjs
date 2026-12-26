import { test } from "node:test";
import assert from "node:assert/strict";
import { loadEngine } from "../src/battle/engine.ts";
import { battleRules } from "../src/battle/generations.ts";
import { combatant, hitRange, standing } from "../src/red/battle.ts";
import { playTurn } from "../src/battle/turn.ts";
import { analysis } from "../src/api-analysis.ts";
import { newRun } from "../src/api.ts";
import { createRun } from "../src/library.ts";

const mon = (game, species, move1, details = {}, tweak = {}, level = 50) =>
  standing(combatant({ species, level, details: { move1, ...details } }, false, battleRules(game)), tweak);
const none = [{ move: null }, { move: null }];
const field = { double: true };
const at = (turn, side, slot) => turn.steps.find((s) => s.side === side && s.slot === slot);

test("two attackers' damage adds up on one target", async () => {
  await loadEngine("platinum");
  const out = {
    party: [mon("platinum", "Snorlax", "Splash"), mon("platinum", "Blissey", "Splash")],
    opponents: [mon("platinum", "Lucario", "Aura Sphere"), mon("platinum", "Garchomp", "Dragon Claw")],
  };
  const turn = playTurn(out, { party: none, opponents: [] }, field);
  const hits = turn.steps.flatMap((s) => s.hits);
  assert.equal(hits.length, 2);
  const [toll, spared] = turn.tolls.party;
  assert.deepEqual([toll.min, toll.max], [hits[0].min + hits[1].min, hits[0].max + hits[1].max]);
  assert.equal(spared.max, 0);
  // Neither does it alone, but together they might. The odds match every pair of rolls.
  const left = Math.round((toll.min + toll.max) / 2);
  const percent = (left * 100) / toll.hp;
  out.party[0] = mon("platinum", "Snorlax", "Splash", {}, { hp: percent });
  const [close] = playTurn(out, { party: none, opponents: [] }, field).tolls.party;
  assert.ok(close.chance > 0.2 && close.chance < 0.9, String(close.chance));
  // Aimed apart, neither target is at risk of both.
  const apart = playTurn(out, { party: none, opponents: [{ target: 0 }, { target: 1 }] }, field);
  assert.ok(apart.tolls.party.every((t) => t.max > 0) && apart.tolls.party[0].chance === 0);
});

test("spread moves reach both foes, and some reach the partner", async () => {
  await Promise.all(["emerald", "platinum"].map(loadEngine));
  for (const [game, move, count] of [["emerald", "Surf", 2], ["platinum", "Surf", 3], ["platinum", "Rock Slide", 2], ["platinum", "Waterfall", 1]]) {
    const out = {
      party: [mon(game, "Swampert", move), mon(game, "Snorlax", "Splash")],
      opponents: [mon(game, "Blissey", "Splash"), mon(game, "Snorlax", "Splash")],
    };
    assert.equal(at(playTurn(out, { party: [], opponents: none }, field), "party", 0).hits.length, count, game + " " + move);
  }
  // A Flying partner takes nothing from Earthquake.
  const out = {
    party: [mon("platinum", "Garchomp", "Earthquake"), mon("platinum", "Crobat", "Splash")],
    opponents: [mon("platinum", "Blissey", "Splash"), mon("platinum", "Snorlax", "Splash")],
  };
  assert.equal(playTurn(out, { party: [], opponents: none }, field).tolls.party[1].max, 0);
});

test("a Pokémon sure to faint first never moves", async () => {
  await loadEngine("platinum");
  const out = {
    party: [mon("platinum", "Garchomp", "Earthquake", {}, {}, 80), mon("platinum", "Crobat", "Splash")],
    opponents: [mon("platinum", "Magnezone", "Thunderbolt", {}, {}, 30), mon("platinum", "Skarmory", "Splash")],
  };
  const orders = { party: [], opponents: [{ target: 1 }, { move: null }] };
  const turn = playTurn(out, orders, field);
  assert.ok(at(turn, "opponents", 0).stopped);
  assert.equal(turn.tolls.party[1].max, 0);
  assert.equal(turn.tolls.opponents[0].chance, 1);
  // Trick Room lets it go first.
  const turned = playTurn(out, orders, { ...field, trickRoom: true });
  assert.ok(!at(turned, "opponents", 0).stopped && turned.tolls.party[1].max > 0);
  // So does a priority move, whatever the Speed.
  out.opponents[0] = mon("platinum", "Scizor", "Bullet Punch", {}, {}, 10);
  assert.equal(playTurn(out, orders, field).steps[0].move, "Bullet Punch");
});

test("partners' abilities count", async () => {
  await Promise.all(["emerald", "platinum", "scarlet"].map(loadEngine));
  const setup = (game, ability, move = "Thunderbolt") => ({
    party: [mon(game, "Raichu", move), mon(game, "Snorlax", "Splash")],
    opponents: [mon(game, "Gyarados", "Splash"), mon(game, "Rhydon", "Splash", { ability })],
  });
  const orders = { party: [{ target: 0 }], opponents: none };
  for (const game of ["emerald", "platinum", "scarlet"]) {
    const drawn = at(playTurn(setup(game, "Lightning Rod"), orders, field), "party", 0);
    assert.deepEqual([drawn.drawn, drawn.hits[0].slot, drawn.hits[0].max], [true, 1, 0], game);
    assert.equal(at(playTurn(setup(game, "Rock Head"), orders, field), "party", 0).hits[0].slot, 0, game);
  }
  const taken = (ability) => at(playTurn(setup("scarlet", ability), orders, field), "party", 0).hits[0].max;
  assert.ok(Math.abs(taken("Friend Guard") / taken("Rock Head") - 0.75) < 0.02);
});

test("Focus Sash holds against one attacker but not two", async () => {
  await loadEngine("platinum");
  const out = {
    party: [mon("platinum", "Garchomp", "Dragon Claw", {}, {}, 100), mon("platinum", "Lucario", "Aura Sphere", {}, {}, 100)],
    opponents: [mon("platinum", "Dragonair", "Splash", { item: "Focus Sash" }, {}, 20), mon("platinum", "Snorlax", "Splash")],
  };
  const chance = (party) => playTurn(out, { party, opponents: none }, field).tolls.opponents[0].chance;
  assert.equal(chance([{ target: 0 }, { move: null }]), 0);
  assert.equal(chance([{ target: 0 }, { target: 0 }]), 1);
  assert.ok(hitRange(out.party[0], out.opponents[0], "Dragon Claw", field).min > out.opponents[0].stats[0].value);
});

test("the API plays a turn and checks who's out", async () => {
  await loadEngine("emerald");
  const run = createRun(newRun({ game: "emerald", guided: true }));
  const [a, b, c] = ["Swampert", "Manectric", "Crobat"].map((species, i) => {
    const id = crypto.randomUUID();
    run.members.push({ id, species, name: "", level: 42, slot: i + 1, version: "", details: { move1: ["Surf", "Thunderbolt", "Bite"][i] } });
    return id;
  });
  const ask = (turn, step = "Tate and Liza") => analysis(run, { step, turn }).turn;
  const leads = ask({});
  assert.deepEqual([leads.party.map((p) => p.member), leads.opponents.map((o) => o.opponent)], [[0, 1], [0, 1]]);
  assert.equal(leads.moves.length, 4);
  const chosen = ask({ party: [{ member: a }, { member: c, target: 3 }], opponents: [{ opponent: 2, move: null }, { opponent: 3, target: c }] });
  assert.deepEqual(chosen.moves.find((m) => m.member === 2).target, 3);
  assert.equal(chosen.moves.find((m) => m.opponent === 2).move, null);
  assert.equal(chosen.moves.find((m) => m.member === 0).hits.length, 2);
  for (const bad of [{ party: [{ member: a }, { member: a }] }, { party: [{ member: "x" }] }, { party: [{ member: b, target: 3 }] }, { opponents: [{ opponent: 9 }] }])
    assert.throws(() => ask(bad), undefined, JSON.stringify(bad));
  assert.throws(() => ask({}, "Winona"), /double battle/);
  assert.equal(analysis(run, { step: "Tate and Liza" }).turn, undefined);
});
