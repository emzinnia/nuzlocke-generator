import assert from "node:assert/strict";
import { test } from "node:test";
import example from "../data/example.game.json" with { type: "json" };
import { command, newRun } from "../src/api.ts";
import { previewGameProfile } from "../src/game-profiles/profile.ts";
import { changedRun, conflicts, createRun } from "../src/library.ts";
import { runReport } from "../src/report/history.ts";
import { decodeSave, encodeSave } from "../src/save.ts";
import { streamScore } from "../src/stream-progress.ts";
import { streamDefaults } from "../src/stream.ts";
import { readLive } from "../src/tracking/frame.ts";

function custom() {
  const { create } = previewGameProfile({
    format: "nuzlocke-game-profile", version: 1, game: "emerald", customGame: { name: "Cloudbreak", gen: 6 },
    partySize: 1, baseAreas: false, areas: ["Cove", "Caldera", "Summit"], checkpoints: [{ name: "Gale" }],
  });
  return createRun(newRun(create));
}
const record = (r, event) => changedRun(r, command(r, { action: "event", event }));
const first = { kind: "catch", step: "Cove", species: "Wingull", level: 8, name: "Scout" };
test("manual events in a custom run keep catches, notes, milestones, retries and loss causes together", () => {
  let r = record(custom(), first);
  const id = r.members[0].id;
  r = record(r, { kind: "catch", step: "Caldera", species: "Numel", level: 12 });
  assert.equal(r.members[1].slot, 0);
  r = record(r, { kind: "checkpoint", name: "Gale", levelCap: 21 });
  r = record(r, { kind: "miss", step: "Summit" });
  r = record(r, { kind: "note", step: "Cove", note: "Found a rod" });
  r = record(r, { kind: "battle", result: "loss", opponent: "Avi", step: "Summit" });
  r = record(r, { kind: "battle", result: "wipe", opponent: "Avi", step: "Summit", deaths: [{ member: id, cause: "Rock Slide" }] });
  const report = runReport(r);
  assert.equal(report.next.cap, 21);
  assert.equal(report.encounters.percent, 67);
  assert.deepEqual(report.events.map((e) => e.kind), ["wipe", "loss", "note", "miss", "note", "catch", "catch"]);
  assert.equal(report.events[2].detail, "Found a rod");
  assert.equal(report.fights.battles[0].team[0].name, "Scout");
  assert.equal(report.fights.opponents[0].attempts, 2);
  assert.equal(report.memorial[0].cause, "Rock Slide");
  assert.deepEqual(report.checkpoints, [{ name: "Gale", earned: true }]);
  assert.deepEqual(decodeSave(encodeSave(r)).journal, r.journal);
  const overlay = streamScore(r, { ...streamDefaults(), badges: true, alerts: true });
  assert.equal(overlay.cells[0].value, "1/1");
  assert.equal(overlay.events[0].text, "Checkpoint reached");
});
test("manual events reject repeat areas, stale edits, malformed losses and badge impersonation", () => {
  const r = record(custom(), first);
  const edit = command(r, { action: "event", event: { kind: "note", note: "Fish" } });
  assert.equal(conflicts(record(r, { kind: "miss", step: "Caldera" }), edit), true);
  for (const e of [
    first, { kind: "miss", step: "Cove" }, { ...first, step: "Route 101" }, { ...first, step: "Summit", level: 0 },
    { kind: "checkpoint", name: "Stone Badge" }, { kind: "checkpoint", name: "Gale", levelCap: 0 },
    { kind: "note", note: " " }, { kind: "note", note: "Hi", step: "Hidden" },
    { kind: "battle", result: "win", step: "Roxanne" }, { kind: "death", deaths: [] },
    { kind: "death", deaths: [{ member: "missing" }] }, { kind: "death", deaths: [{ member: r.members[0].id, step: "Cove" }] },
  ]) assert.throws(() => record(r, e), (e) => [400, 409, 422].includes(e.status));
  assert.equal(runReport(r).deaths, 0);
  const after = record(r, { kind: "death", deaths: [{ member: r.members[0].id, cause: "Poison" }] });
  assert.equal(runReport(after).memorial[0].cause, "Poison");
});
test("a live party uses declared areas, respects an explicit miss and does not borrow the base game's badges", () => {
  let r = custom();
  const bird = { key: "a", species: "Wingull", area: "cove", level: 10, metLevel: 3 };
  const frame = { party: [bird], missed: ["Summit"], badges: [1, 2] };
  const review = readLive(r, { frame });
  assert.deepEqual(review.command.entries.map((e) => e.step), ["Cove", "Summit"]);
  r = changedRun(r, command(r, review.command));
  assert.equal(runReport(r).badges.total, 0);
  const next = readLive(r, { frame: { party: [{ ...bird, key: "b", species: "Numel", area: "Summit" }] },
    bindings: review.bindings, previous: frame });
  r = changedRun(r, command(r, { ...next.command, battle: { step: "Summit", result: "win", opponent: "Avi" } }));
  assert.deepEqual(runReport(r).encounters.areas.map((a) => a.state), ["caught", "open", "missed"]);
  assert.equal(runReport(r).fights.battles[0].team[0].species, "Numel");
});
test("strict guided catches keep the canonical species, regional form and original encounter", () => {
  const r = createRun(newRun({ game: "sun", guided: true, strict: true }));
  const caught = record(r, { kind: "catch", step: "Akala Outskirts", method: "Walk", species: "Raticate (Alolan)", level: 20 });
  const m = caught.members[0];
  assert.deepEqual([m.species, m.name, m.details.form], ["Raticate", "Raticate", "Alolan"]);
  assert.equal(caught.journal[0].species, "Raticate (Alolan)");
  assert.equal(caught.journal[0].id, m.id);
});

test("pinned routes supply the encounter method, guide battle and badge to manual and live events", () => {
  const original = createRun(newRun(previewGameProfile(example).create));
  const r = record(original, { ...first, step: "Salt Marsh", method: "Grass", level: 4 });
  assert.equal(runReport(r).next.cap, 14);
  assert.throws(() => record(r, { kind: "battle", result: "win", step: "Roxanne" }));
  const won = record(r, { kind: "battle", result: "win", step: "Marin" });
  assert.deepEqual(runReport(won).badges, { earned: 1, total: 1 });
  const frame = { party: [{ key: "n", species: "Wingull", area: "Salt Marsh", metLevel: 4, level: 10 }], badges: [1] };
  const review = readLive(original, { frame });
  assert.deepEqual(review.command.entries.map((e) => e.step), ["Salt Marsh", "Marin"]);
  assert.equal(review.command.entries[0].method, "Grass");
  const after = changedRun(original, command(original, review.command));
  assert.deepEqual(runReport(after).badges, runReport(won).badges);
});

test("manual guide events use guide battles, preserve strict mode and keep side encounters separate", () => {
  let r = createRun(newRun({ game: "red", guided: true, strict: true, starter: "Squirtle", trainer: { areas: "Custom patch" } }));
  assert.throws(() => record(r, { ...first, step: "Route 1" }), { status: 422 });
  r = record(r, { kind: "battle", result: "win", step: "Brock" });
  assert.equal(runReport(r).badges.earned, 1);
  r = record(r, { kind: "battle", result: "win", step: "Custom patch", opponent: "Brock" });
  assert.equal(runReport(r).badges.earned, 1);
  assert.equal(runReport(r).fights.wins, 2);
  assert.equal(r.journal.at(-1).team[0].species, "Squirtle");
});
