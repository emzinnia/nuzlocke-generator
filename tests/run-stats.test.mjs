import { test } from "node:test";
import assert from "node:assert/strict";
import { command, newRun } from "../src/api.ts";
import { changedRun, createRun } from "../src/library.ts";
import { record } from "../src/record.ts";
import { runStats } from "../src/run-stats.ts";
import { decodeSave, encodeSave } from "../src/save.ts";
import { customStats } from "../src/trainer.ts";

const versions = { name: "", level: "", slot: "", species: "" };
const mon = (id, species, level, slot, more) => ({ id, name: id, species, level, slot, versions, ...more });
const base = (game = "emerald", strict) => createRun(newRun({ game, title: "N", ...(strict && { strict }) }));

test("run stats count levels, causes, types and the cap", () => {
  const run = {
    ...base(),
    boxes: [{ id: "0", name: "Boxed", version: "" }, { id: "d", name: "Dead", version: "" }],
    members: [
      mon("Pip", "Pidgey", 20, 1), mon("Gil", "Gyarados", 31, 2, { details: { shiny: "1" } }), mon("Zu", "Zubat", 10, 0),
      mon("Old", "Onix", 40, 0, { box: "d" }), mon("Two", "Abra", 12, 0, { box: "d" }), mon("Hid", "Mew", 99, 0, { details: { hidden: "1" } }),
    ],
    journal: [
      { id: "1", step: "Dead", kind: "death", deaths: ["Old"], causes: { Old: "Brock's Onix" } },
      { id: "2", step: "Dead", kind: "death", deaths: ["Two"], causes: { Two: "brock’s onix " } },
      { id: "3", step: "Dead", kind: "death", deaths: ["Hid"], causes: { Hid: "Poison" } },
    ],
    trainer: { levelCap: "19", stats: "Wipes: 2\nnonsense\nTime: 10:30\n: x\nEmpty:" },
  };
  const stats = runStats(run);
  assert.equal(stats.average, 23);
  assert.deepEqual(stats.levels.map((l) => [l.name, l.average, l.count]), [["Party", 26, 2], ["Boxed", 10, 1], ["Dead", 26, 2]]);
  assert.deepEqual(stats.over.map((m) => m.name), ["Pip", "Gil"]);
  assert.deepEqual(stats.causes, [{ name: "Brock's Onix", count: 2 }, { name: "Poison", count: 1 }]);
  assert.deepEqual(stats.types[0], { name: "Flying", count: 3 });
  assert.equal(stats.shiny, 1);
  assert.deepEqual(stats.custom, [{ label: "Wipes", value: "2" }, { label: "Time", value: "10:30" }]);
  assert.deepEqual(record(run).slice(-2), [["Wipes", "2"], ["Time", "10:30"]]);
  const empty = runStats({ ...base(), members: [] });
  assert.deepEqual([empty.average, empty.levels, empty.over, empty.cap], [null, [], [], null]);
  assert.deepEqual(customStats(), []);
});

test("saves keep stats in schema 15 and leave other runs on their old schema", () => {
  const version = (bytes) => new DataView(bytes.buffer, bytes.byteOffset).getUint16(4, true);
  for (const run of [base("red"), base("emerald"), base("red", true), base("emerald", true)]) {
    const before = version(encodeSave(run));
    assert(before < 15);
    const named = changedRun(run, command(run, { action: "trainer", key: "name", value: "Red" }));
    assert(version(encodeSave(named)) < 15);
    for (const [key, value] of [["stats", "Wipes: 2"], ["levelCap", "50"]]) {
      const next = changedRun(named, command(named, { action: "trainer", key, value }));
      const bytes = encodeSave(next);
      assert.equal(version(bytes), 15);
      const back = decodeSave(bytes);
      assert.deepEqual(back.trainer, { name: "Red", [key]: value });
      assert.equal(!!back.strict, !!run.strict);
      assert.deepEqual(encodeSave(back), bytes);
    }
  }
});
