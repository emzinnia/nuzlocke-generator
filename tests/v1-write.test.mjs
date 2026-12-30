import { test } from "node:test";
import assert from "node:assert/strict";
import { checkpointsFor, moveCheckpoint } from "../src/checkpoints.ts";
import { games } from "../src/games.ts";
import { journeyFor } from "../src/journey.ts";
import { createRun } from "../src/library.ts";
import { readV1 } from "../src/v1-save.ts";
import { writeV1 } from "../src/v1-write.ts";

const make = (game, copy, extra = {}) =>
  createRun({ action: "create", id: crypto.randomUUID(), title: "Trip", game, copy: { members: [], activity: [], journal: [], ...copy }, ...extra });
const back = (run) => {
  const { runs, skipped } = readV1(writeV1(run).text);
  assert.deepEqual(skipped, []);
  assert.equal(runs.length, 1);
  return { ...runs[0], run: createRun(runs[0].change) };
};
const member = (species, slot, more = {}) => ({ id: crypto.randomUUID(), species, name: species, level: 12, slot, ...more });

test("a full run survives the trip to v1 and back", () => {
  const [dead, hall] = [crypto.randomUUID(), crypto.randomUUID()];
  const details = {
    form: "Alolan", gender: "Female", ability: "Static", nature: "Timid", item: "Light Ball", ball: "Great Ball", move1: "Thunderbolt", move2: "Quick Attack",
    met: "Viridian Forest", metLevel: "4", notes: "Two\nlines", shiny: "1", mvp: "1", friendship: "200", "HP IV": "31", "Spe EV": "252", "Atk Stat": "40",
    linkedTo: "Pip", badges: "Boulder Badge", checkpoints: "One\nTwo", extra: "Image: https://example.com/a.png",
  };
  const [star, pip, first, second, champ] = [
    member("Raichu", 1, { name: "Star", details }), member("Pidgey", 0, { name: "Pip" }), member("Rattata", 0, { box: dead }), member("Zubat", 0, { box: dead }), member("Mew", 0, { box: hall }),
  ];
  const run = make("firered", {
    members: [star, pip, first, second, champ],
    boxes: [{ id: "0", name: "Box 1" }, { id: dead, name: "Dead" }, { id: hall, name: "Hall", style: { background: "stars", inheritFrom: "Champs" } }],
    journal: [
      { id: crypto.randomUUID(), step: "Brock", kind: "win", deaths: [second.id], causes: { [second.id]: "Rock Tomb" } },
      { id: crypto.randomUUID(), step: "Misty", kind: "loss", deaths: [first.id], causes: { [first.id]: "Starmie" } },
    ],
  }, {
    trainer: { name: "Leaf", id: "00123", money: "₽12", time: "3:04", title: "Ace", notes: "Hi", levelCap: "24", stats: "Wipes: 2", areas: "My house", hiddenAreas: "Route 4", checkpoints: "[x] Marsh Badge\n[x] No items | legend-ribbon\n[ ] Later", types: "Cosmic #8b6fd1\nFire #ff0000", moveTypes: "Star Fall | Cosmic\nCut | Grass" },
    rules: { enabled: ["first", "faint", "caps"], notes: "No gifts\nOff", unchecked: [1], wording: { caps: "Stay under the cap" } },
  });
  const { run: got, party, boxed } = back(run);
  assert.deepEqual([got.game, got.customGame, party, boxed], ["firered", undefined, 1, 4]);
  assert.deepEqual(got.members.map((m) => [m.id, m.name, m.species, m.level, m.slot]), run.members.map((m) => [m.id, m.name, m.species, m.level, m.slot]));
  assert.deepEqual(got.members[0].details, details);
  const boxOf = (r, m) => r.boxes.find((b) => b.id === (r.members.find((x) => x.id === m.id).box ?? "0")).name;
  for (const m of [pip, first, second, champ]) assert.equal(boxOf(got, m), boxOf(run, m));
  assert.deepEqual(got.boxes.find((b) => b.name === "Hall").style, { background: "stars", inheritFrom: "Champs" });
  assert.deepEqual(got.journal.filter((e) => e.kind === "death").map((e) => e.causes[e.deaths[0]]), ["Rock Tomb", "Starmie"]);
  // Marsh Badge was corrected by hand. v1 can only say it's earned, so it comes back as a win.
  assert.deepEqual(got.journal.filter((e) => e.kind === "win").map((e) => e.step), ["Brock", "Sabrina"]);
  assert.deepEqual(got.trainer, { ...run.trainer, checkpoints: "[x] No items | legend-ribbon\n[ ] Later | champion-ribbon" });
  assert.deepEqual(got.rules, { enabled: ["first", "faint"], notes: "Stay under the cap\nNo gifts" });
});
test("every game keeps its badges, and hacks and custom games become custom games", () => {
  for (const [game, info] of Object.entries(games)) {
    const { badges } = journeyFor(game);
    const step = Object.keys(badges)[0];
    const run = make(game, { journal: step ? [{ id: crypto.randomUUID(), step, kind: "win", deaths: [] }] : [] });
    const { run: got } = back(run);
    if (info.hack) {
      assert.deepEqual([games[got.game].name, got.customGame.name], [info.hack.base, info.name]);
      continue;
    }
    assert.equal(got.game, game);
    assert.equal(got.customGame, undefined, game);
    assert.equal(got.journal.length, step ? 1 : 0, game);
  }
  const custom = make("emerald", {}, { customGame: { name: "Nova", gen: 3 } });
  assert.deepEqual([back(custom).run.game, back(custom).run.customGame.name], ["emerald", "Nova"]);
});
test("clashing box names, an empty run and what stays behind are handled", () => {
  const twin = crypto.randomUUID();
  const run = make("red", { boxes: [{ id: "0", name: "Team" }, { id: twin, name: "team" }], members: [member("Mew", 0), member("Abra", 0, { box: twin, details: { linkedTo: "Someone" } })], journal: [{ id: crypto.randomUUID(), step: "Brock", kind: "note", note: "x", deaths: [] }] });
  const { text, notes } = writeV1(run);
  const state = JSON.parse(text);
  assert.equal(new Set(state.box.map((b) => b.name.toLowerCase())).size, 3);
  assert.deepEqual(state.pokemon.map((p) => p.status), ["Team 2", "team 3"]);
  assert(notes.some((n) => /Soul Link/.test(n)) && notes.some((n) => /notes/.test(n)));
  // v1 keeps the open run's values for anything missing.
  const empty = JSON.parse(writeV1(make("red")).text);
  for (const key of ["pokemon", "checkpoints", "rules", "stats", "customAreas", "excludedAreas", "customTypes", "customMoveMap", "history"]) assert(Array.isArray(empty[key]), key);
  assert.equal(empty.style.statsOptions.levelCap, false);
});
test("a checkpoint placed between badges keeps its place in v1 and back", () => {
  const run = make("firered", {}, { trainer: { checkpoints: "[x] Rival | legend-ribbon\n[ ] Goal | champion-ribbon" } });
  run.trainer = { checkpoints: moveCheckpoint(run, "Rival", 2) };
  assert.equal(JSON.parse(writeV1(run).text).checkpoints[2].name, "Rival");
  const { run: got } = back(run);
  assert.equal(got.trainer.checkpoints, run.trainer.checkpoints);
  assert.deepEqual(checkpointsFor(got), checkpointsFor(run));
});
