import test from "node:test";
import assert from "node:assert/strict";
import { trainerStats } from "../tools/black-white-trainers.mjs";
import { loadEngine } from "../src/battle/engine.ts";
import { journeyFor, variants } from "../src/journey.ts";
import { opponentTeam, unlistedIVs } from "../src/red/battle.ts";

test("Black and White use the trainer's class and ID, including N's two fixed natures", () => {
  assert.deepEqual(trainerStats(21, 19, 507, 18, 50), [6, "Adamant"]);
  assert.deepEqual(trainerStats(21, 19, 505, 20, 100), [12, "Modest"]);
  assert.deepEqual(trainerStats(586, 101, 643, 52, 250), [30, "Jolly"]);
  assert.deepEqual(trainerStats(587, 101, 644, 52, 250), [30, "Timid"]);
});

test("every Black and White team uses its own IVs and natures, including rematches and starter choices", async () => {
  for (const game of ["black", "white"]) {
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
        }
      }
    }
    assert.deepEqual([parties, members], [68, 246]);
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
