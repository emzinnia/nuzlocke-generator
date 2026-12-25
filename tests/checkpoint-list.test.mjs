import { test } from "node:test";
import assert from "node:assert/strict";
import { checkpointsFor, readCheckpoints, withCheckpoint, writeCheckpoints } from "../src/checkpoints.ts";
import { journalText } from "../src/journal.ts";
import { createRun } from "../src/library.ts";
import { decodeSave, encodeSave } from "../src/save.ts";

const make = (checkpoints, extra = {}) =>
  createRun({
    action: "create", id: crypto.randomUUID(), title: "Goals", game: "firered", ...(checkpoints && { trainer: { checkpoints } }),
    copy: { members: [], activity: [], journal: [{ id: crypto.randomUUID(), step: "Brock", kind: "win", deaths: [] }] }, ...extra,
  });
const set = (run, name, change) => {
  const value = withCheckpoint(run, name, change);
  return { ...run, trainer: value ? { checkpoints: value } : undefined };
};
const earned = (run) => checkpointsFor(run).filter((c) => c.earned).map((c) => c.name);

test("a line reads with or without its mark and icon, and writes back the same", () => {
  const text = "[x] Beat Gary | legend-ribbon\n[ ] No items\nPlain\n[X] beat gary\n\n[x] | x\n[ ] A | B side";
  const lines = readCheckpoints({ checkpoints: text });
  assert.deepEqual(lines, [
    { name: "Beat Gary", earned: true, icon: "legend-ribbon" },
    { name: "No items", earned: false },
    { name: "Plain", earned: false },
    { name: "A | B side", earned: false },
  ]);
  assert.deepEqual(readCheckpoints({ checkpoints: writeCheckpoints(lines) }), lines);
});
test("a badge follows the timeline until it's corrected, and correcting it back leaves nothing behind", () => {
  let run = make();
  assert.deepEqual(earned(run), ["Boulder Badge"]);
  run = set(run, "Cascade Badge", { earned: true });
  run = set(run, "Boulder Badge", { earned: false });
  assert.deepEqual(earned(run), ["Cascade Badge"]);
  assert(checkpointsFor(run)[0].corrected);
  assert.match(journalText(run), /1 badge(?!s)/);
  run = set(run, "Cascade Badge", { earned: false });
  run = set(run, "Boulder Badge", { earned: true });
  assert.equal(run.trainer, undefined);
});
test("own checkpoints are added, renamed, given icons and removed in place", () => {
  let run = make("[ ] One\n[ ] Two");
  run = set(run, "Three", { icon: "legend-ribbon" });
  run = set(run, "Two", { name: "Second", earned: true });
  assert.deepEqual(checkpointsFor(run).slice(8).map((c) => [c.name, c.earned, c.icon]), [["One", false, undefined], ["Second", true, undefined], ["Three", false, "legend-ribbon"]]);
  run = set(run, "One");
  assert.equal(run.trainer.checkpoints, "[x] Second\n[ ] Three | legend-ribbon");
  assert.equal(decodeSave(encodeSave(run)).trainer.checkpoints, run.trainer.checkpoints);
});
test("custom games have only their own", () => {
  const run = make("[x] Boulder Badge | boulder-badge", { customGame: { name: "Hack", gen: 3 } });
  assert.deepEqual(checkpointsFor(run), [{ name: "Boulder Badge", earned: true, icon: "boulder-badge", custom: true, corrected: false }]);
});
