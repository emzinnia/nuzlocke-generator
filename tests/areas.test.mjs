import { test } from "node:test";
import assert from "node:assert/strict";
import { command, newRun } from "../src/api.ts";
import { areas as readAreas } from "../src/api-data.ts";
import { areaCounts, areasFor, withArea } from "../src/areas.ts";
import { games } from "../src/games.ts";
import { changedRun, createRun } from "../src/library.ts";
import { decodeSave, encodeSave } from "../src/save.ts";
import { validTrainerField } from "../src/trainer.ts";

const act = (run, input) => changedRun(run, command(run, input));
const base = (more) => createRun(newRun({ game: "emerald", title: "A", ...more }));
const at = (run, name, options) => areasFor(run, options).find((a) => a.name === name);

test("areas follow the timeline, Met at, misses and hidden Pokémon", () => {
  let run = base();
  assert.equal(areaCounts(areasFor(run)).caught, 0);
  run = act(run, { action: "add", species: "Zigzagoon", details: { met: "route 101" } });
  run = act(run, { action: "add", species: "Wurmple", details: { met: "Route 102", hidden: "1" } });
  run = act(run, { action: "add", species: "Pidgey", details: { met: "Route 103", origin: "Pokémon FireRed" } });
  run = act(run, { action: "log", entry: { step: "Petalburg Woods", kind: "miss" } });
  assert.equal(at(run, "Route 101").state, "caught");
  assert.equal(at(run, "Route 102").state, "missed");
  assert.equal(at(run, "Route 103").state, "open");
  assert.equal(at(run, "Petalburg Woods").state, "missed");
  assert(!areasFor(run).some((a) => a.name === "Starter"));
  const { caught, missed, open, total } = areaCounts(areasFor(run));
  assert.deepEqual([caught, missed, open], [1, 2, total - 3]);
});

test("a gift leaves its area open when gifts are ignored", () => {
  let run = act(base(), { action: "add", species: "Castform", details: { met: "Route 119", gift: "1" } });
  assert.equal(at(run, "Route 119").state, "caught");
  assert.equal(at(run, "Route 119", { gifts: false }).state, "open");
  run = act(run, { action: "add", species: "Tropius", details: { met: "Route 119" } });
  assert.equal(at(run, "Route 119").members.length, 2);
  assert.equal(at(run, "Route 119", { gifts: false }).state, "caught");
});

test("areas can be hidden, added and removed, and save in schema 15", () => {
  let run = base({ customGame: { name: "My Hack", gen: 3 } });
  const set = (key, name, on) => (run = act(run, { action: "trainer", key, value: withArea(run, key, name, on) }));
  const { total } = areaCounts(areasFor(run));
  set("hiddenAreas", "Route 101", true);
  assert.equal(at(run, "Route 101").hidden, true);
  assert.equal(areaCounts(areasFor(run)).total, total - 1);
  set("areas", "Secret Grove", true);
  set("areas", "secret grove", true);
  set("areas", "Route 101", true);
  assert.equal(areasFor(run).filter((a) => a.custom).length, 1);
  run = act(run, { action: "add", species: "Mew", details: { met: "Secret Grove" } });
  assert.equal(areasFor(run).find((a) => a.custom).state, "caught");
  assert.deepEqual(decodeSave(encodeSave(run)).trainer, run.trainer);
  set("hiddenAreas", "ROUTE 101", false);
  assert.equal(at(run, "Route 101").hidden, false);
  assert.throws(() => readAreas(run, { gifts: 1 }), { status: 422 });
});

test("every game lists areas, and all of them can be hidden", () => {
  for (const game of Object.keys(games)) {
    const list = areasFor(base({ game }));
    assert(list.length > 5, game);
    assert.equal(new Set(list.map((a) => a.name)).size, list.length);
    assert(validTrainerField("hiddenAreas", list.map((a) => a.name).join("\n")), game);
  }
});

test("Black and White runs keep areas logged under their old names", () => {
  let run = createRun(newRun({ game: "black", title: "A" }));
  run = act(run, { action: "add", species: "Vanillite", details: { met: "PWT" } });
  run = act(run, { action: "trainer", key: "hiddenAreas", value: "Team Flare Secret HQ" });
  assert.equal(at(run, "PWT"), undefined);
  assert.equal(at(run, "Cold Storage").state, "caught");
  assert.equal(at(run, "Unova (Roaming)").hidden, true);
  assert.equal(withArea(run, "hiddenAreas", "Unova (Roaming)", false), "");
  // The sequels do have a PWT, and Kalos does have the base.
  assert(at(createRun(newRun({ game: "x", title: "B" })), "Team Flare Secret HQ"));
});
