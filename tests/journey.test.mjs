import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openRun } from "../server.mjs";
import { games } from "../src/games.ts";
import { journeyFor, levelCap, progress, splitForm, teamAt, validEntry, variants } from "../src/journey.ts";
import { decodeSave, encodeSave } from "../src/save.ts";
import { newRun } from "../src/api.ts";
import { guide } from "../src/api-data.ts";
import { analysis } from "../src/api-analysis.ts";
import { createRun } from "../src/library.ts";
import { opponentTeam } from "../src/red/battle.ts";
import { encounterMethod, tradeLabel } from "../src/trades.ts";

const read = (game, file) =>
  JSON.parse(readFileSync(new URL(`../data/games/${game}/${file}.json`, import.meta.url), "utf8"));
const event = (entry) => ({ id: crypto.randomUUID(), ...entry });
const win = (step) => event({ kind: "win", step, deaths: [] });
const start = (game, starter) => createRun(newRun({ game, guided: true, starter }));

test("each trade names the request for this version, location and received form", () => {
  for (const game of Object.keys(games)) {
    const { encounters, trades } = journeyFor(game);
    const expected = Object.entries(encounters).filter(([, methods]) => methods.Trade);
    assert.deepEqual(Object.keys(trades).sort(), expected.map(([area]) => area).sort(), game);
    for (const [area, { Trade }] of expected)
      assert.deepEqual(Object.keys(trades[area]).sort(), Object.keys(Trade).sort(), game + " " + area);
  }
  const label = (game, area, species) => tradeLabel(journeyFor(game).trades[area][species]);
  for (const game of ["black", "white"]) assert.equal(label(game, "Route 7", "Emolga"), "Give Boldore");
  for (const game of ["black-2", "white-2"]) assert.equal(label(game, "Route 7", "Gigalith"), "Give Emolga");
  assert.equal(label("black", "Nacrene City", "Petilil"), "Give Cottonee");
  assert.equal(label("white", "Nacrene City", "Cottonee"), "Give Petilil");
  assert.equal(label("sword", "Spikemuth", "Mr. Mime"), "Give Obstagoon");
  assert.equal(label("sword", "Random caves across the Isle of Armor", "Mr. Mime"), "Give Mr. Mime (Galarian)");
  assert.equal(label("crystal", "Blackthorn City", "Dodrio"), "Give a female Dragonair");
  assert.equal(label("xd", "Snagem Hideout", "Elekid"), "Give a purified Togepi or Togetic");
  assert.equal(label("colosseum", "Pyrite Town", "Plusle"), "No Pokémon needed");
  assert.equal(encounterMethod("Trade", journeyFor("colosseum").trades["Pyrite Town"]).label, "Gift");
  assert.equal(label("heartgold", "Olivine City", "Steelix"), "Give any tradeable Pokémon");
  assert.equal(label("scarlet", "In-game trade", "Wooper"), "Give Wooper (Paldean)");
  assert.equal(label("scarlet", "In-game trade", "Wooper (Paldean)"), "Give any eligible Pokémon");
  assert.equal(label("radical-red-hardcore", "Cinnabar Island", "Ursaluna (Bloodmoon)"), "Give Ursaluna");
});

test("Black and White place Bianca's Castelia battle after Burgh and before Route 4", () => {
  for (const game of ["black", "white"]) {
    const journey = journeyFor(game);
    const city = event({ kind: "skip", step: "Castelia City" });
    const bianca = win("Bianca · Castelia City");
    assert.equal(progress(journey, [city]).next, "Burgh");
    assert.equal(progress(journey, [city, win("Burgh")]).next, bianca.step);
    assert.equal(progress(journey, [city, win("Burgh"), bianca]).next, "Route 4");
    // Runs logged in the previous order should not repeat the battle.
    assert.equal(progress(journey, [city, bianca, win("Burgh")]).next, "Route 4");
  }
});

test("Black and White put Cheren after Skyla and before the Twist Mountain encounter", () => {
  for (const game of ["black", "white"]) {
    const journey = journeyFor(game);
    const skyla = win("Skyla"), cheren = win("Cheren · Twist Mountain");
    const mountain = event({ kind: "miss", step: "Twist Mountain" });
    assert.equal(progress(journey, [skyla]).next, cheren.step);
    assert.equal(progress(journey, [skyla, cheren]).next, mountain.step);
    assert.equal(progress(journey, [skyla, cheren, mountain]).next, "Icirrus City");
    // Earlier runs can have the encounter logged before the fight.
    assert.equal(progress(journey, [skyla, mountain, cheren]).next, "Icirrus City");
    assert.ok(validEntry(cheren, game));
  }
});

test("every game's journey covers its places and fights once", () => {
  for (const game of Object.keys(games)) {
    const journey = journeyFor(game);
    const areas = read(game, "encounters");
    const fights = read(game, "trainers");
    assert.equal(journey.steps[0], "Starter", game);
    assert.equal(new Set(journey.steps).size, journey.steps.length, game);
    assert.deepEqual(journey.steps.slice().sort(), [...Object.keys(areas), ...Object.keys(fights)].sort(), game);
    assert.deepEqual(journey.encounters, areas, game);
    for (const [area, methods] of Object.entries(journey.encounters))
      if (methods.SOS && methods.Walk) assert.equal(Object.keys(methods)[0], "Walk", `${game} ${area}`);
    for (const step of Object.keys(fights)) {
      assert(teamAt(journey, step).length, `${game} ${step}`);
      for (const key of variants(journey, step)) assert(teamAt(journey, step, key).length, `${game} ${step} ${key}`);
    }
    // Winning every boss in turn reaches the end, whatever the choices along the way.
    const log = [];
    let left = journey.bosses.length;
    for (let boss; (boss = progress(journey, log).nextBoss); left--) {
      assert(left > 0, game);
      if (game === "odyssey-picnic") assert.equal(levelCap(journey, boss), null);
      else assert(levelCap(journey, boss) > 0, `${game} ${boss}`);
      log.push(win(boss));
    }
    assert.equal(left, 0, game);
    assert(progress(journey, log).awards.every((a) => a.earned), game);
  }
});

test("alternatives follow the starter, the rival met and the difficulty", () => {
  const black = journeyFor("black");
  const starter = event({ kind: "catch", step: "Starter", species: "Snivy", method: "Starter", level: 5 });
  assert.equal(progress(black, [starter]).nextBoss, "Chili");
  const emerald = journeyFor("emerald");
  const met = win("Brendan · Route 103");
  const next = progress(emerald, [met, win("Slateport City")]).next;
  assert(!next.startsWith("May"));
  const at = progress(emerald, [met, event({ kind: "miss", step: "Route 110" })]);
  assert.equal(at.next, "Brendan · Route 110");
  assert.equal(progress(journeyFor("black-2"), [win("Cheren · Challenge Mode")]).nextBoss, "Roxie · Challenge Mode");
});

test("entries are held to the run's own game", () => {
  const caught = event({ kind: "catch", step: "Route 29", species: "Sentret", method: "Walk", level: 3 });
  assert(validEntry(caught, "gold"));
  assert(!validEntry(caught, "red"));
  assert(!validEntry({ ...caught, species: "Mewtwo" }, "gold"));
  assert(!validEntry({ ...caught, step: "toString" }, "gold"));
  assert(!validEntry(win("Brock · nowhere"), "gold"));
});

test("a journey outside Red survives the log, restart and export", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ng-journey-"));
  const db = join(dir, "runs.sqlite");
  let log = openRun(db);
  t.after(() => {
    log.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const create = newRun({ game: "alpha-sapphire", guided: true, starter: "Mudkip" });
  assert.equal(log.submit(create), "accepted");
  const send = (entry) => {
    const id = crypto.randomUUID();
    return log.submit({ id, runId: create.id, action: "log", entry: { id, ...entry } });
  };
  assert.equal(send({ kind: "win", step: "Roxanne", deaths: [] }), "accepted");
  assert.equal(send({ kind: "win", step: "Brock", deaths: [] }), "conflict");
  assert.equal(send({ kind: "win", step: "Nobody", deaths: [] }), "invalid");
  const before = structuredClone(log.runs.get(create.id));
  assert.deepEqual(before.members.map((m) => [m.species, m.level, m.slot]), [["Mudkip", 5, 1]]);
  log.close();
  log = openRun(db);
  const run = log.runs.get(create.id);
  assert.deepEqual(run, before);
  const file = encodeSave(run);
  assert.equal(file[4], 13);
  assert.deepEqual(decodeSave(file).journal, run.journal);
  // Moving to another game keeps the history, and an entry from the old one can't be added.
  assert.equal(log.submit({ id: crypto.randomUUID(), runId: create.id, action: "game", game: "red", base: "" }), "accepted");
  assert.equal(send({ kind: "win", step: "Flannery", deaths: [] }), "conflict");
  assert.equal(log.runs.get(create.id).journal.length, 2);
  assert.equal(guide(log.runs.get(create.id)).steps[0].complete, true);
});

test("regional catches join the roster with their form", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ng-form-"));
  const log = openRun(join(dir, "runs.sqlite"));
  t.after(() => {
    log.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const create = newRun({ game: "sun", guided: true });
  log.submit(create);
  const id = crypto.randomUUID();
  const entry = { id, kind: "catch", step: "Route 1", method: "Walk", species: "Rattata (Alolan)", level: 2 };
  assert.equal(log.submit({ id, runId: create.id, action: "log", entry }), "accepted");
  const [member] = log.runs.get(create.id).members;
  assert.deepEqual([member.species, member.name, member.details], ["Rattata", "Rattata", { form: "Alolan" }]);
  assert.deepEqual(splitForm("Tauros (Paldean-Blaze)"), { species: "Tauros", form: "Paldean-Blaze" });
  assert.deepEqual(splitForm("Type: Null"), { species: "Type: Null" });
});

test("new runs keep the older template unless guided", () => {
  assert.equal(createRun(newRun({ game: "yellow", starter: "Pikachu" })).members.length, 6);
  assert.equal(start("yellow", "Pikachu").members.length, 1);
  assert.equal(createRun(newRun({ game: "gold", starter: "Totodile" })).members.length, 1);
  assert.equal(start("gold").members.length, 0);
  assert.equal(start("xd", "Eevee").members[0].level, 10);
  assert.throws(() => newRun({ game: "gold", guided: true, starter: "Pikachu" }), /Unknown Gold starter/);
  assert.throws(() => newRun({ game: "gold", guided: "yes" }), /guided/);
});

test("the guide and analysis read each game's own fights", () => {
  const run = start("diamond", "Piplup");
  const view = guide(run);
  assert.deepEqual([view.next, view.nextBoss, view.cap], ["Twinleaf Town", "Roark", 14]);
  const barry = view.steps.find((s) => s.step === "Barry · Route 203");
  assert.deepEqual(barry.opponents, barry.variants.Piplup);
  const result = analysis(run, { step: "Barry · Route 203" });
  assert.deepEqual(result.opponents.map((m) => m.species), barry.opponents.map((m) => m.species));
  assert.throws(() => analysis(run, { step: "Brock" }), /this run’s game/);
  const ninetales = opponentTeam("Drake", "", "sun");
  assert.deepEqual(ninetales, []);
  const marowak = opponentTeam("Totem Marowak", "", "ultra-sun")[0];
  assert.deepEqual([marowak.species, marowak.types], ["Marowak", ["Fire", "Ghost"]]);
});
