import { test } from "node:test";
import assert from "node:assert/strict";
import { command, importRun, newRun } from "../src/api.ts";
import { journeyFor } from "../src/journey.ts";
import { travelled } from "../src/route.ts";
import { areas as readAreas, guide } from "../src/api-data.ts";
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
  // Kalos does have the base.
  assert(at(createRun(newRun({ game: "x", title: "B" })), "Team Flare Secret HQ"));
});

test("Pinwheel clause separates version-specific encounters across Lenora, only in Black and White", () => {
  for (const game of ["black", "white"]) {
    const { encounters, steps } = journeyFor(game);
    const outside = "Pinwheel Forest (Outside)", inside = "Pinwheel Forest (Inside)";
    assert.deepEqual(steps.slice(steps.indexOf("Lenora") - 1, steps.indexOf("Lenora") + 2), [outside, "Lenora", inside]);
    const outer = encounters[outside], inner = encounters[inside];
    assert.deepEqual(outer.Walk.Pidove, [12, 13]);
    assert.deepEqual(inner.Walk.Pidove, [15, 16]);
    assert.deepEqual(outer["Rustling Grass"].Audino, [12, 13, 14, 15]);
    assert.deepEqual(inner["Rustling Grass"].Audino, [14, 15, 17]);
    assert(outer.Walk[game === "black" ? "Sawk" : "Throh"]);
    assert(outer["Rustling Grass"][game === "black" ? "Throh" : "Sawk"]);
    assert(inner.Walk[game === "black" ? "Cottonee" : "Petilil"]);
    assert(!outer.Surf && inner.Surf.Basculin && inner.Static.Virizion);
    assert.equal(encounters["Pinwheel Forest"], undefined);
    assert.deepEqual(journeyFor(game + "-2").steps.filter(s => s.startsWith("Pinwheel")), ["Pinwheel Forest"]);
  }
});

test("older Pinwheel encounters claim one side without rewriting the saved catch", () => {
  const outside = "Pinwheel Forest (Outside)", inside = "Pinwheel Forest (Inside)";
  for (const [species, method, level, expected] of [
    ["Pidove", "Walk", 13, outside], ["Pidove", "Walk", 15, inside], ["Pidove", "Dark Grass", 15, outside],
    ["Audino", "Rustling Grass", 14, outside], ["Audino", "Rustling Grass", 17, inside],
    ["Sewaddle", "Walk", 15, inside],
  ]) {
    const original = act(base({ game: "black" }), { action: "log", entry: { step: expected, kind: "catch", species, method, level } });
    original.journal.at(-1).step = "Pinwheel Forest";
    const run = createRun(importRun(encodeSave(original)));
    const other = expected === outside ? inside : outside;
    assert.equal(at(run, expected).state, "caught");
    assert.equal(at(run, other).state, "open");
    assert.equal(guide(run).next, expected === outside ? "Lenora" : "Castelia City");
    assert.equal(travelled(run).find(s => s.step === expected).done, true);
    assert.throws(() => act(run, { action: "log", entry: { kind: "miss", step: expected } }));
    assert.equal(at(act(run, { action: "log", entry: { kind: "miss", step: other } }), other).state, "missed");
    assert.equal(run.journal.at(-1).step, "Pinwheel Forest");
  }
  const run = act(base({ game: "white" }), { action: "add", species: "Petilil", details: { met: "Pinwheel Forest" } });
  assert.equal(at(run, inside).state, "caught");
  assert.equal(at(run, outside).state, "open");
});
