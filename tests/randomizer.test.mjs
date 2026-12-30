import { test } from "node:test";
import assert from "node:assert/strict";
import { readRandomizerLog, scanRandomizerLog, randomizerFormat } from "../src/rom/randomizer.mjs";
import { inspectRandomizer, scanLog, romReader } from "../src/rom/integration.ts";
import { previewDefinition } from "../src/game-definition.ts";
import { createRun } from "../src/library.ts";
import { newRun } from "../src/api.ts";
import { guide, roster, suggestedMoves } from "../src/api-data.ts";
import { zxLog } from "./randomizer-fixture.mjs";

const compile = (text, options) => inspectRandomizer(text, options).definition;
const toRun = file => createRun(newRun({ ...previewDefinition(file).choice, guided: true }));
const privateValues = /987654321|PrivateTestOptions|PRIVATE-DIAGNOSTIC|C0ABA|ROXANNE/;

test("ZX scans stay local, showing counts and trainer names before revealing teams", () => {
  const scan = scanLog("\uFEFF" + zxLog.replaceAll("\n", "\r\n"));
  assert.equal(scan.base, "emerald");
  assert.deepEqual(scan.counts, { traits: 2, evolutions: 1, movesets: 1, encounters: 4, starters: 3 });
  assert.deepEqual(scan.trainers.map(t => [t.id, t.name, t.size]),
    [[1, "Youngster Ron", 2], [2, "Leader Quartz", 2], [4, "Leader Quartz", 1]]);
  assert.doesNotMatch(JSON.stringify(scan), privateValues);
  assert.doesNotMatch(JSON.stringify(scan), /Mudkip|Lotad|Rhyhorn/i);
  assert.deepEqual(scanRandomizerLog(zxLog), scan);
});

test("ZX applies stat columns, abilities, targets, level moves and selected parties to the real guide", () => {
  const file = compile(zxLog.replace("|--          |", "|-------     |"), { trainers: [2, 1] });
  assert.equal(file.schema, 2);
  assert.deepEqual(file.starters.map(p => p.species), ["Mudkip", "Eevee", "Nidoran♀"]);
  assert.deepEqual(file.dex.species[0], {
    name: "Mudkip", types: ["Water", "Ice"], abilities: ["Water Absorb", "Torrent"],
    baseStats: { hp: 58, atk: 64, def: 60, spa: 41, spd: 72, spe: 49 },
    evolutions: ["Lanturn", "Lapras", "Slowking"].map(species => ({ species })),
    levelMoves: [{ level: 1, move: "BubbleBeam" }, { level: 4, move: "Powder Snow" }],
  });
  assert.deepEqual(file.dex.species[1].abilities, ["Swift Swim"]);
  assert.equal(file.steps.length, 4);
  const [route, pier, leader, youngster] = file.steps;
  assert.equal(route.area, "Route 101");
  assert.equal(pier.area, "Old Pier");
  assert.deepEqual(route.encounters[0], { method: "Grass/Cave", species: "Lotad", levels: [2, 3, 4, 5] });
  assert.equal(route.encounters[2].method, "Fishing");
  assert.equal(route.encounters[3].method, "Grass/Cave · Set 3");
  assert.equal(leader.trainer, "Leader Quartz #2");
  assert.equal(leader.cap, null);
  assert.deepEqual(leader.team[1], { species: "Rhyhorn", level: 15, ability: "Rock Head", item: "Sitrus Berry", moves: ["Rock Throw"] });
  assert.deepEqual(youngster.team[1], { species: "Eevee", level: 6, item: "Oran Berry" });
  const run = toRun(file);
  assert.doesNotMatch(JSON.stringify(run), privateValues);
  assert.deepEqual(roster(run).species.find(s => s.name === "Mudkip").types, ["Water", "Ice"]);
  assert.deepEqual(suggestedMoves(run, { species: "Mudkip", level: 5 }), ["BubbleBeam", "Powder Snow"]);
  assert.equal(guide(run).cap, null);
  assert.equal(guide(run).steps.find(s => s.step === "Leader Quartz #2").step, leader.trainer);
});

test("ZX can keep a manual Pokédex or use just the route for each English Gen III base", () => {
  const titles = ["Ruby (U/E) 1.2", "Sapphire (E)", "Emerald (U)", "Fire Red (U) 1.0", "Leaf Green (U) 1.1"];
  for (const [i, title] of titles.entries()) {
    const log = zxLog.replace("Emerald (U)", title);
    const dexOnly = compile(log, { encounters: false });
    assert.equal(dexOnly.base, randomizerFormat.games[i]);
    assert.deepEqual([dexOnly.starters, dexOnly.steps], [[], []]);
    const route = compile(log, { traits: false, movesets: false, evolutions: false });
    assert.equal(route.schema, 1);
    assert.ok(!route.dex && !route.steps.some(s => s.trainer));
    const standard = inspectRandomizer(log.replace(/--Random Starters--[\s\S]*?Move Data:/, "Move Data:"));
    assert.equal(standard.definition.starters[0].species, i < 3 ? "Treecko" : "Bulbasaur");
    assert.match(standard.warnings.join(" "), /base game/);
    assert.deepEqual(readRandomizerLog(log, romReader.dictionary).definition, compile(log));
  }
});

test("ZX rejects unsupported or malformed sections without guessing at data or changing caller options", () => {
  const invalid = [
    "", "raw text", zxLog.replace("4.6.1", "4.6.2"), zxLog.replace("Emerald (U)", "Emerald (F)"),
    zxLog.replace("Emerald (U)", "Platinum (U)"), zxLog.split("Randomization of")[0],
    zxLog + zxLog, zxLog.replace("Wild Pokemon", "Trainers Pokemon"), "a".repeat(randomizerFormat.maxBytes + 1),
    zxLog.replace("ROUTE 101", "<script>"), zxLog.replace("Lvs 3-5", "Lvs 9-4"),
    zxLog.replace("LOTAD Lv2", "UNKNOWN Lv2"), zxLog.replace("POWDER SNOW", "UNKNOWN MOVE"),
    zxLog.replace("  64|", " 256|"), zxLog.replace("LANTURN,", "MUDKIP,"),
    zxLog.replace("RHYHORN@", "FAKEMON@"), zxLog.replace("Lv12,", "Lv112,"),
    zxLog.replace("RHYHORN@SITRUS BERRY Lv15, Ability:", "broken party row"),
    zxLog.replace("Level 1 : BUBBLEBEAM", "invalid move at level1"),
  ];
  for (const text of invalid) assert.throws(() => compile(text, { trainers: [2] }), e => e.status === 422);
  for (const options of [{ trainers: [0] }, { trainers: new Array(1) }, { trainers: [8] }, { trainers: [2, 2] }, { trainers: "1" },
    { encounters: 1 }, { traits: false, encounters: false, movesets: false, evolutions: false }, { seed: "secret" }, null])
    assert.throws(() => compile(zxLog, options), e => e.status === 422);
  const choices = Object.freeze({ trainers: Object.freeze([1]), evolutions: false });
  const file = compile(zxLog.replace("LANTURN,", "MUDKIP,").replace("RHYHORN@", "FAKEMON@"), choices);
  assert.ok(!file.dex.species[0].evolutions);
  assert.equal(file.steps.at(-1).trainer, "Youngster Ron #1");
});

test("a full Gen III roster, multiple methods and hundreds of trainer choices fit in a portable game file", () => {
  const mons = romReader.dictionary.species.slice(0, 386);
  const make = (length, fn) => Array.from({ length }, (_, i) => fn(i));
  const log = [
    "Randomizer Version: 4.6.1", "--Pokemon Base Stats & Types--",
    ...mons.map((name, i) => (i + 1) + "|" + name.toUpperCase() + "|WATER|58|64|60|41|72|49|TORRENT|-------|"),
    "--Trainers Pokemon--",
    ...make(850, i => "#" + (i + 1) + " (TRAINER TEST)@20457 - " + mons[i % mons.length] + " Lv12"),
    "--Wild Pokemon--",
    ...make(380, i => [
      "Set #" + (i + 1) + " - MAP " + Math.floor(i / 2) + (i % 2 ? " Fishing" : " Grass/Cave") + " (rate=12)",
      ...make(12, j => mons[(i * 12 + j) % mons.length] + " Lvs 2-4       HP 58 ATK 64 DEF 60 SPATK 41 SPDEF 72 SPEED 49"),
    ]).flat(),
    "Randomization of Emerald (U) completed.",
  ].join("\n");
  const scan = scanLog(log);
  assert.equal(scan.trainers.length, 850);
  const file = compile(log, { trainers: scan.trainers.slice(0, 200).map(t => t.id) });
  const { summary } = previewDefinition(file);
  assert.deepEqual([summary.dex.species, summary.areas, summary.trainers], [386, 190, 200]);
  assert.equal(guide(toRun(file)).steps.length, 391);
  assert.throws(() => compile(log, { trainers: scan.trainers.slice(0, 700).map(t => t.id) }), /768 steps/);
});
