import test from "node:test";
import assert from "node:assert/strict";
import { trainerStats } from "../tools/black-white-trainers.mjs";
import { unovaStats } from "../tools/unova-trainers.mjs";
import { loadEngine } from "../src/battle/engine.ts";
import { journeyFor, variants } from "../src/journey.ts";
import { hitRange, opponentTeam, unlistedIVs } from "../src/red/battle.ts";

test("Black and White use the trainer's class and ID, including N's two fixed natures", () => {
  assert.deepEqual(trainerStats(21, 19, 507, 18, 50), [6, "Adamant"]);
  assert.deepEqual(trainerStats(21, 19, 505, 20, 100), [12, "Modest"]);
  assert.deepEqual(trainerStats(586, 101, 643, 52, 250), [30, "Jolly"]);
  assert.deepEqual(trainerStats(587, 101, 644, 52, 250), [30, "Timid"]);
});

test("every Unova team has known IVs and natures, including rematches and starter choices", async () => {
  for (const game of ["black", "white", "black-2", "white-2"]) {
    await loadEngine(game);
    const journey = journeyFor(game);
    let parties = 0, members = 0;
    for (const step of Object.keys(journey.fights)) {
      const choices = variants(journey, step);
      for (const choice of choices.length ? choices : [""]) {
        parties++;
        for (const mon of opponentTeam(step, choice, game)) {
          const label = [game, step, choice, mon.species].join(" ");
          members++;
          assert.equal(unlistedIVs(mon), false, label);
          assert.ok(mon.details.nature, label);
          assert.equal(mon.model.nature, mon.details.nature, label);
          assert.ok(mon.stats.every((s) => !s.estimate), label);
          const iv = Number(mon.details["HP IV"]);
          assert.ok(iv >= 0 && iv <= 31, label);
          assert.deepEqual(Object.values(mon.model.ivs), Array(6).fill(iv), label);
          assert.equal(mon.model.level, mon.level, label);
          if (step.includes(" · Challenge Mode"))
            assert.ok(mon.level > mon.statLevel && mon.level - mon.statLevel <= 5, label);
          else assert.equal(mon.statLevel, undefined, label);
        }
      }
    }
    assert.deepEqual([parties, members], game.endsWith("-2") ? [134, 562] : [68, 246]);
  }
});

test("trainers with matching teams, repeated species and reordered parties stay distinct", async () => {
  await loadEngine("black");
  await loadEngine("white");
  const stats = (step, starter = "", game = "black") =>
    opponentTeam(step, starter, game).map((m) => [m.species, m.model.ivs.hp, m.model.nature]);
  assert.deepEqual(stats("Cheren · Nuvema Town", "Snivy"), [["Tepig", 0, "Impish"]]);
  assert.deepEqual(stats("Bianca · Nuvema Town", "Oshawott"), [["Tepig", 0, "Naughty"]]);
  assert.deepEqual(stats("N · Accumula Town"), [["Purrloin", 6, "Timid"]]);
  assert.deepEqual(stats("N · Nacrene City"), [["Pidove", 12, "Sassy"], ["Timburr", 12, "Rash"], ["Tympole", 12, "Modest"]]);
  assert.deepEqual(stats("Elesa"), [["Emolga", 12, "Timid"], ["Emolga", 12, "Timid"], ["Zebstrika", 18, "Lonely"]]);
  assert.deepEqual(stats("Drayden").at(-1), ["Haxorus", 24, "Gentle"]);
  assert.deepEqual(stats("Iris", "", "white").at(-1), ["Haxorus", 24, "Impish"]);
  assert.deepEqual(stats("N · N’s Castle")[0], ["Zekrom", 30, "Timid"]);
  assert.deepEqual(stats("N · N’s Castle", "", "white")[0], ["Reshiram", 30, "Jolly"]);
  assert.deepEqual(stats("Ghetsis").at(-1), ["Hydreigon", 30, "Timid"]);
});

test("Black 2 and White 2 use each opponent's own trainer ID, class and difficulty", async () => {
  assert.deepEqual(unovaStats(156, 115, 504, 11, 50), [6, "Serious"]);
  assert.deepEqual(unovaStats(764, 115, 504, 11, 250), [30, "Bold"]);
  assert.deepEqual(unovaStats(161, 145, 498, 5, 0), [0, "Adamant"]);
  for (const game of ["black-2", "white-2"]) {
    await loadEngine(game);
    const team = (step, choice = "") => opponentTeam(step, choice, game);
    const stats = (step) => team(step).map((m) => [m.species, m.model.ivs.hp, m.model.nature]);
    assert.deepEqual(stats("N · N’s Castle"), [[game === "black-2" ? "Zekrom" : "Reshiram", 30, "Hardy"]]);
    assert.deepEqual(stats("Zinzolin & Grunt · Lacunosa Town"), [
      ["Cryogonal", 18, "Impish"], ["Sneasel", 18, "Timid"], ["Golbat", 0, "Lax"], ["Garbodor", 0, "Sassy"],
    ]);
    assert.deepEqual(stats("Shauntal").map(([, iv]) => iv), [24, 24, 24, 30]);
    assert.deepEqual(stats("Iris")[0], ["Hydreigon", 30, "Adamant"]);
    assert.deepEqual(stats("Iris · Challenge Mode")[0], ["Hydreigon", 30, "Lonely"]);
    const starters = ["Snivy", "Tepig", "Oshawott"];
    assert.deepEqual(starters.map((s) => team("Bianca · Route 1 rematch", s)[0].model.ivs.hp), [30, 24, 24]);
    assert.deepEqual(starters.map((s) => {
      const m = team("Cheren · Route 5 rematch", s)[1];
      return [m.species, m.model.nature, m.moves[0], m.details.item];
    }), [
      ["Simipour", "Timid", "Surf", "Mystic Water"],
      ["Simisage", "Lax", "Energy Ball", "Miracle Seed"],
      ["Simisear", "Timid", "Flamethrower", "Charcoal"],
    ]);
    assert.equal(team("Hugh · Undella Town · Challenge Mode 2", "Snivy")[0].details.ability, "Big Pecks");
    assert.ok(!team("Burgh")[0].moves.includes("Protect"));
  }
});

test("Challenge Mode boosts the battle level after nature and stats, including on rematches", async () => {
  await loadEngine("black-2");
  const [patrat, pidove, lillipup] = opponentTeam("Cheren · Challenge Mode", "", "black-2");
  assert.deepEqual([patrat.level, patrat.statLevel, patrat.model.nature], [12, 11, "Bold"]);
  assert.deepEqual(patrat.stats.map((s) => Number(s.value)), [34, 18, 17, 17, 16, 16]);
  assert.deepEqual(patrat.model.clone().clone().rawStats, patrat.model.rawStats);
  assert.equal(hitRange(patrat, lillipup, "Seismic Toss").max, 12);
  assert.deepEqual([patrat, pidove, lillipup].map((m) => m.moves.length), [3, 3, 3]);
  const iris = opponentTeam("Iris · Pokémon League rematch · Challenge Mode", "", "black-2");
  assert.deepEqual([iris[0].level, iris[0].statLevel, iris[0].model.rawStats.hp], [81, 77, 251]);
  const rotom = opponentTeam("Colress · Plasma Frigate rematch", "", "black-2", { 1: { details: { item: "" } } })[1];
  assert.equal(rotom.model.name, "Rotom-Wash");
  assert.deepEqual(rotom.types, ["Electric", "Water"]);
  assert.deepEqual(rotom.stats.map((s) => Number(s.value)), [175, 132, 180, 150, 159, 180]);
});
