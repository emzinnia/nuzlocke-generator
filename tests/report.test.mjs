import assert from "node:assert/strict";
import { test } from "node:test";
import { newRun } from "../src/api.ts";
import { games } from "../src/games.ts";
import { createRun } from "../src/library.ts";
import { runReport } from "../src/report/history.ts";

const make = () => createRun(newRun({ game: "emerald", guided: true, starter: "Treecko" }));
test("the report groups retries by opponent and guide step and keeps historical lineups", () => {
  const run = make(), starter = run.members[0];
  const m = (id, species, name, level, slot, extra) => ({ id, species, name, level, slot, ...extra });
  run.members.push(m("bird", "Wingull", "Scout", 13, 0),
    m("invisible", "Ralts", "Secret name", 9, 0, { details: { hidden: "1" } }),
    m("earlier", "Poochyena", "Smoke", 11, 0, { box: "d" }));
  run.boxes.push({ id: "d", name: "Dead" });
  const team = [{ member: starter.id, species: "Treecko" }, { member: "bird", species: "Wingull" }, { member: "invisible", species: "Ralts" }];
  starter.species = "Grovyle";
  starter.level = 26;
  const extra = { step: "Route 102", opponent: "Youngster", kind: "loss", deaths: [] };
  run.journal.push(
    { id: "bird", kind: "catch", step: "Route 103", level: 4, species: "Wingull", method: "Walk" },
    { id: "miss", kind: "miss", step: "Route 101" },
    { id: "a", kind: "win", step: "Roxanne", deaths: [] },
    { id: "b", kind: "loss", step: "Brawly", wipe: true, team, deaths: ["bird", "invisible"],
      causes: { bird: "Arm Thrust", invisible: "Private cause" } },
    { id: "c", kind: "win", step: "Brawly", deaths: [] },
    { id: "d", ...extra }, { id: "e", ...extra, opponent: "youngster" }, { id: "f", ...extra, step: "Route 103" },
  );
  const before = structuredClone(run);
  const report = runReport(run);
  assert.deepEqual(run, before);
  assert.deepEqual(report.badges, { total: 8, earned: 2 });
  assert.equal(report.next.boss, "Wattson");
  assert.equal(report.next.cap, 24);
  assert.equal(report.next.over.length, 1);
  assert.deepEqual([report.encounters.caught, report.encounters.missed, report.encounters.percent], [1, 1, 50]);
  assert.equal(report.deaths, 2);
  assert.deepEqual(report.memorial.map((m) => [m.name, m.cause, m.recorded]), [["Scout", "Arm Thrust", true], ["Smoke", undefined, false]]);
  assert.equal(report.memorial[0].met, "Route 103");
  assert.doesNotMatch(JSON.stringify(report), /Secret name|Private cause|invisible/);
  const { wins, losses, wipes, best, streak, clean, battles, opponents } = report.fights;
  assert.deepEqual([wins, losses, wipes, best, streak, clean], [2, 4, 1, 1, 0, 2]);
  assert.equal(opponents[0].name, "Brawly");
  assert.deepEqual(battles.map((b) => b.attempt), [1, 2, 1, 2, 1, 1]);
  assert.deepEqual(battles.find((b) => b.result === "wipe").team.map((t) => [t.species, t.fallen]), [["Treecko", false], ["Wingull", true]]);
  report.party[0].level = 999;
  assert.equal(starter.level, 26);
  run.trainer = { levelCap: "33", checkpoints: "[ ] Stone Badge" };
  const changed = runReport(run);
  assert.equal(changed.badges.earned, 1);
  assert.deepEqual(changed.next, { boss: "Wattson", suggested: 24, cap: 33, manual: 33, over: [] });
});

test("every catalog game has a safe empty report without invented catch rates", () => {
  for (const game of Object.keys(games)) {
    const run = createRun(newRun({ game, guided: true }));
    const report = runReport(run);
    assert.equal(report.deaths, 0);
    assert.equal(report.encounters.percent, null);
    assert.deepEqual(report.fights.battles, []);
    assert.doesNotMatch(JSON.stringify(report), /NaN|undefined/);
  }
});
