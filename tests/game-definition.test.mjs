import test from "node:test";
import assert from "node:assert/strict";
import example from "../data/example.game.json" with { type: "json" };
import { gameDefinition, previewDefinition, checkDefinition } from "../src/game-definition.ts";
import { command, importRun, newRun } from "../src/api.ts";
import { areas, guide } from "../src/api-data.ts";
import { analysis } from "../src/api-analysis.ts";
import { changedRun, conflicts, createRun, validChange } from "../src/library.ts";
import { decodeSave, encodeSave } from "../src/save.ts";
import { wonGame } from "../src/next-game.ts";
import { mapsFor } from "../src/area-map.ts";

const start = (def = example, options = {}) => createRun(newRun({
  ...previewDefinition(def).choice, guided: true, starter: "Mudkip", ...options,
}));
const catchOne = { action: "log", entry: { kind: "catch", step: "Salt Marsh", species: "Lotad", level: 3, method: "Grass" } };

test("a portable definition supplies one isolated route, map, trade, rival and cap", () => {
  const def = structuredClone(example);
  const first = start(def);
  def.steps[2].cap = 25;
  def.steps[0].encounters[0].levels = [2];
  def.maps[0].places[0].x = 4;
  def.steps[2].team[1].moves = ["Surf"];
  const second = start(def);
  assert.equal(first.title, "Quartz Coast");
  assert.equal(guide(second).cap, 25);
  assert.equal(guide(first).cap, 14);
  assert.equal(guide(first).next, "Salt Marsh");
  assert.equal(guide(first).steps[1].rates.Grass.Wingull, 30);
  assert.equal(areas(first).areas[1].trainers[0].fight, "Marin");
  assert.deepEqual(areas(first).areas[1].trades.Spheal.give, ["Lotad"]);
  assert.equal(mapsFor(first)[0].places[0].at[0], 3);
  assert.equal(mapsFor(second)[0].places[0].at[0], 4);
  const fight = analysis(first, { step: "Marin" });
  assert.equal(fight.double, true);
  assert.deepEqual(fight.opponents[1].moves.map(m => m.name), ["Wing Attack", "Supersonic"]);
  assert.equal(analysis(second, { step: "Marin" }).opponents[1].moves[0].name, "Surf");
  assert.throws(() => command(second, catchOne));
  assert.throws(() => command(second, { ...catchOne, entry: { ...catchOne.entry, step: "Route 101" } }));
  const caught = changedRun(first, command(first, catchOne));
  assert.equal(areas(caught).areas[0].state, "caught");
  assert.equal(guide(caught).next, "Quartz Pier");
  const won = changedRun(caught, command(caught, { action: "log", entry: { kind: "win", step: "Marin", deaths: [] } }));
  assert.deepEqual(guide(won).earned, ["Tide"]);
  const stock = createRun(newRun({ game: "emerald", guided: true }));
  assert.equal(guide(stock).steps.some(s => s.step === "Marin"), false);
  assert.throws(() => gameDefinition(stock), e => e.status === 404);
});

test("a definition survives copy, game changes and binary export with boxed members and an offline journal", () => {
  const run = start(example, { partySize: 1 });
  const log = command(run, catchOne);
  const original = changedRun(run, log);
  assert.equal(original.members[1].slot, 0);
  // Schema 19 needs the extended box offset even with an ordinary six-slot party.
  const base = start();
  const narrow = changedRun(base, command(base, { action: "add", species: "Spheal", destination: "0" }));
  const slot = decodeSave(encodeSave(narrow)).members.at(-1);
  assert.equal(slot.slot, 0);
  const bytes = encodeSave(original);
  assert.equal(new DataView(bytes.buffer).getUint16(4, true), 19);
  const restored = createRun(importRun(bytes));
  assert.equal(restored.members[1].slot, 0);
  assert.deepEqual(gameDefinition(restored), example);
  assert.equal(guide(restored).next, "Quartz Pier");
  const copy = createRun(command(original, { action: "copy", title: "Second" }));
  assert.deepEqual(copy.customGame, original.customGame);
  assert.notEqual(copy.customGame.definition, original.customGame.definition);
  const detached = gameDefinition(copy);
  detached.steps[2].cap = 50;
  assert.equal(guide(copy).cap, 14);
  const updated = changedRun(run, command(run, { action: "game", ...previewDefinition(detached).choice }));
  assert.equal(guide(updated).cap, 50);
  assert.equal(conflicts(updated, log), true);
  assert.equal(validChange(log), true);
  assert.equal(validChange({ ...log, gameVersion: undefined }), false);
  assert.equal(conflicts(createRun(newRun({ game: "emerald" })), log), true);
  new DataView(bytes.buffer).setUint16(4, 18, true);
  assert.throws(() => decodeSave(bytes));
  const old = createRun(newRun({ game: "emerald", customGame: { name: "Simple", gen: 5 } }));
  assert.equal(new DataView(encodeSave(old).buffer).getUint16(4, true), 7);
  assert.throws(() => guide(old));
});

test("a guide with a null cap keeps a starter form but never inherits the base game's map", () => {
  const def = structuredClone(example);
  def.starters[0].species = "Vulpix (Alolan)";
  delete def.maps;
  def.steps[2].cap = null;
  const run = start(def, { starter: "Vulpix (Alolan)" });
  assert.equal(guide(run).cap, null);
  assert.equal(run.members[0].details.form, "Alolan");
  assert.equal(run.journal[0].species, "Vulpix (Alolan)");
  assert.deepEqual(mapsFor(run), []);
  def.base = "heartgold";
  const johto = start(def);
  assert.equal(wonGame(johto), false);
  assert.ok(wonGame(changedRun(johto, command(johto, { action: "log", entry: { kind: "win", step: "Marin", deaths: [] } }))));
  def.steps.pop();
  const manual = start(def);
  assert.equal(wonGame(manual), false);
  assert.equal(guide(manual).chapters[0].title, "Encounters");
});

test("malformed, unsafe and ambiguous definitions fail at every entry point", () => {
  for (const change of [
    d => d.format = "other", d => d.schema = 2, d => d.base = "odyssey", d => d.id = "../evade",
    d => d.code = "fetch()", d => d.steps[0].area = "__proto__", d => d.steps[2].trainer = "constructor",
    d => d.steps[1].area = "Salt-Marsh", d => d.steps[2].trainer = "Starter",
    d => d.starters = [], d => d.starters[0].species = "<img onerror=x>",
    d => d.steps[0].encounters[0].rate = 0.5, d => delete d.steps[0].encounters[0].rate,
    d => d.steps[0].encounters[1].levels = [4, 3], d => d.steps[0].encounters[0].species = "Wingull",
    d => d.steps[0].encounters[0].give = ["Lotad"], d => d.steps[0].encounters[0].method = "prototype",
    d => d.steps[2].team[0].moves = ["Surf", "Surf"], d => d.steps[2].team[0].ivs = [1],
    d => d.steps[2].cap = 101, d => d.steps[2].team = [], d => d.steps[2].area = "Unknown",
    d => d.maps[0].width = 20000, d => d.maps[0].places[0].area = "a",
    d => d.maps[0].places[1].x = 14, d => d.maps[0].places[1] = d.maps[0].places[0],
    d => Object.defineProperty(d, "__proto__", { value: {}, enumerable: true }),
  ]) {
    const def = structuredClone(example);
    change(def);
    assert.throws(() => checkDefinition(def), e => e.status === 422, String(change));
    const run = start();
    run.customGame.definition = def;
    assert.throws(() => encodeSave(run));
    assert.throws(() => newRun({ game: "emerald", customGame: run.customGame }));
  }
  const { choice } = previewDefinition(example);
  assert.throws(() => newRun({ ...choice, game: "red" }));
  assert.throws(() => newRun({ ...choice, customGame: { ...choice.customGame, name: "Other" } }));
  assert.throws(() => start(example, { starter: "Bulbasaur" }));
});
