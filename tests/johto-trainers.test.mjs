import test from "node:test";
import assert from "node:assert/strict";
import { loadEngine } from "../src/battle/engine.ts";
import { journeyFor, variants } from "../src/journey.ts";
import { opponentTeam, unlistedIVs } from "../src/red/battle.ts";

test("all guided HGSS choices use complete trainer IVs, natures and zero EVs", async () => {
  for (const game of ["heartgold", "soulsilver"]) {
    await loadEngine(game);
    const journey = journeyFor(game);
    let parties = 0, members = 0;
    for (const step of Object.keys(journey.fights)) {
      const choices = variants(journey, step);
      for (const choice of choices.length ? choices : [""]) {
        parties++;
        for (const m of opponentTeam(step, choice, game)) {
          members++;
          const label = [game, step, choice, m.species].join(" ");
          assert.equal(unlistedIVs(m), false, label);
          assert.equal(m.model.nature, m.details.nature, label);
          assert.ok(m.stats.every(s => !s.estimate), label);
          assert.deepEqual(Object.values(m.model.ivs), Array(6).fill(Number(m.details["HP IV"])), label);
          assert.deepEqual(Object.values(m.model.evs), Array(6).fill(0), label);
        }
      }
    }
    assert.deepEqual([parties, members], [74, 346]);
    const team = step => opponentTeam(step, "Chikorita", game);
    assert.equal(team("Silver · Cherrygrove City")[0].model.nature, "Naughty");
    assert.deepEqual(team("Jasmine").map(m => m.model.ability), ["Magnet Pull", "Sturdy", "Sturdy"]);
    assert.equal(team("Koga")[1].model.ability, "Tinted Lens");
    assert.equal(team("Clair")[1].moves[1], "Fire Blast");
    assert.equal(team("Clair")[2].moves[1], "Aqua Tail");
    assert.equal(team("Clair & Lance")[3].model.nature, "Hasty");
  }
});
