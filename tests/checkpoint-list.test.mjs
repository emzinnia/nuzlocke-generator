import { test } from "node:test";
import assert from "node:assert/strict";
import { checkpointsFor, moveCheckpoint, readCheckpoints, withCheckpoint, writeCheckpoints } from "../src/checkpoints.ts";
import { journalText } from "../src/journal.ts";
import { games } from "../src/games.ts";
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
test("checkpoints and badges move anywhere, and badges still follow the timeline", () => {
  let run = make("[ ] Rival | legend-ribbon\n[x] Goal");
  const move = (name, to) => (run = { ...run, trainer: { checkpoints: moveCheckpoint(run, name, to) } });
  const names = () => checkpointsFor(run).map((c) => c.name.replace(" Badge", ""));
  move("Rival", 2);
  assert.deepEqual(names(), ["Boulder", "Cascade", "Rival", "Thunder", "Rainbow", "Soul", "Marsh", "Volcano", "Earth", "Goal"]);
  assert.deepEqual(checkpointsFor(run)[2], { name: "Rival", earned: false, icon: "legend-ribbon", custom: true, corrected: false });
  assert.deepEqual(earned(run), ["Boulder Badge", "Goal"]);
  assert(!checkpointsFor(run).some((c) => c.corrected));
  // A win logged later still earns its badge, and a correction keeps the order.
  assert.deepEqual(earned({ ...run, journal: [...run.journal, { id: crypto.randomUUID(), step: "Misty", kind: "win", deaths: [] }] }), ["Boulder Badge", "Cascade Badge", "Goal"]);
  const before = names();
  run = set(run, "Soul Badge", { earned: true });
  run = set(run, "Boulder Badge", { earned: false });
  assert.deepEqual([names(), earned(run)], [before, ["Soul Badge", "Goal"]]);
  run = set(run, "Soul Badge", { earned: false });
  run = set(run, "Boulder Badge", { earned: true });
  assert.deepEqual(decodeSave(encodeSave(run)).trainer, run.trainer);
  move("Goal", 0);
  assert.equal(names()[0], "Goal");
  move("Earth Badge", 0);
  assert.deepEqual([names().slice(0, 2), earned(run)], [["Earth", "Goal"], ["Goal", "Boulder Badge"]]);
  move("Earth Badge", 9);
  // Back after the badges, only the run's own are written.
  move("Goal", Infinity);
  move("Rival", 99);
  assert.equal(run.trainer.checkpoints, "[x] Goal\n[ ] Rival | legend-ribbon");
});
test("correcting every badge leaves the run's own after them, and another game ignores the places", () => {
  let run = make("[ ] Goal");
  for (const { name, earned } of checkpointsFor(run).slice(0, 8)) run = set(run, name, { earned: !earned });
  assert.equal(checkpointsFor(run).at(-1).name, "Goal");
  run = { ...run, trainer: { checkpoints: moveCheckpoint(make("[ ] Goal"), "Goal", 3) } };
  const other = checkpointsFor({ ...run, game: "emerald", journal: [] });
  assert.deepEqual([other.length, other.at(-1).name], [9, "Goal"]);
  assert.deepEqual(checkpointsFor({ ...run, customGame: { name: "Hack", gen: 3 } }).map((c) => c.name), ["Goal"]);
});
test("in every game, moving a badge and back leaves nothing behind", () => {
  for (const game of Object.keys(games)) {
    let run = createRun({ action: "create", id: crypto.randomUUID(), title: "All", game });
    const all = checkpointsFor(run).map((c) => c.name);
    if (all.length < 2) continue;
    run = { ...run, trainer: { checkpoints: moveCheckpoint(run, all[0], Infinity) } };
    assert.deepEqual(checkpointsFor(run).map((c) => c.name), [...all.slice(1), all[0]], game);
    assert.equal(moveCheckpoint(run, all[0], 0), "", game);
  }
});
