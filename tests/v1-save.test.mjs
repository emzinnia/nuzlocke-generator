import { test } from "node:test";
import assert from "node:assert/strict";
import { convertV1, importRun } from "../src/api.ts";
import { guide } from "../src/api-data.ts";
import { createRun, validChange } from "../src/library.ts";
import { memberTypes } from "../src/search.ts";
import { readV1 } from "../src/v1-save.ts";

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const boxes = ["Team", "Boxed", "Dead", "Champs"].map((name, i) => ({ id: i, name, position: i }));
export const firered = () => ({
  game: { name: "FireRed", customName: "" },
  box: [...boxes, { id: 4, name: "Purgatory", position: 1.5, background: "stars", inheritFrom: "Boxed" }],
  pokemon: [
    { id: id(1), position: 1, species: "Pidgeotto", nickname: "Pip", status: "Team", level: "20", met: "Route 1", metLevel: "3", gender: "f", types: ["Normal", "Flying"], moves: ["Fly", "Gust", "Tackle", "Whirlwind", "Cut"], linkedTo: id(3), pokeball: "None", nature: "None" },
    { id: id(2), position: 0, species: "Charmeleon", nickname: "Ash", status: "Team", level: 22, met: "Pallet Town", metLevel: 5, types: ["Fire", "Dragon"], shiny: true, item: "Charcoal", notes: "Two\nlines" },
    { id: id(3), position: 2, species: "Sandshrew", nickname: "Dig", status: "Dead", level: 9, forme: "Alolan", causeOfDeath: "Crit from Misty", deathTimestamp: 2000 },
    { id: id(4), position: 3, species: "Rattata", status: "Dead", level: 4, causeOfDeath: "Poison", deathTimestamp: 1000 },
    { id: id(5), position: 4, species: "Togepi", status: "Champs", level: 50, gameOfOrigin: "Crystal", met: "Route 2", metLevel: 5 },
    { id: id(6), position: 5, species: "Zubat", status: "Purgatory", customImage: "data:image/png;base64,AAAA", extraData: { friendship: 70, ivs: { hp: 31, attack: 3 }, evs: { speed: 252 } } },
  ],
  trainer: { name: "Leaf", title: "", badges: [{ name: "Boulder Badge", image: "" }, { name: "Zephyr Badge", image: "zephyr-badge" }], notes: "Hi" },
  checkpoints: [{ name: "Boulder Badge", image: "boulder-badge" }, { name: "Beat Gary", image: "legend-ribbon" }],
  rules: ["Each Pokémon that faints is considered dead and must be released or permaboxed", "All Pokémon must be nicknamed", "No legendaries"],
  customAreas: ["Secret Grove", ""],
  excludedAreas: ["Route 1", "Route 1"],
  stats: [{ id: "a", key: "Resets", value: "3" }, { id: "b", key: "", value: "" }],
  style: { bgColor: "#333" },
});
const read = (state) => readV1(JSON.stringify(state));

test("v1 Game Boy saves can supply DVs and stat experience with one Special", () => {
  const extraData = { dvs: { hp: 4, special: 2 }, statExp: { hp: 0, special: 65535 } };
  const { runs } = read({ game: { name: "Gold" }, pokemon: [{ species: "Fearow", status: "Team", extraData }] });
  const { details } = runs[0].change.copy.members[0];
  assert.deepEqual([details["HP IV"], details["SpA IV"], details["SpD IV"]], ["4", "2", "2"]);
  assert.deepEqual([details["HP EV"], details["SpA EV"], details["SpD EV"]], ["0", "65535", "65535"]);
});

test("a v1 run keeps its party, boxes, details, log and progress", () => {
  const { runs, skipped } = read(firered());
  assert.deepEqual(skipped, []);
  const [{ change, title, game, party, boxed, notes }] = runs;
  assert.deepEqual([title, game, party, boxed], ["Pokémon FireRed", "FireRed", 2, 4]);
  const run = createRun(change);
  const by = Object.fromEntries(run.members.map((m) => [m.species, m]));
  assert.deepEqual([by.Charmeleon.slot, by.Pidgeotto.slot, by.Charmeleon.name], [1, 2, "Ash"]);
  assert.deepEqual(run.boxes.map((b) => b.name), ["Boxed", "Purgatory", "Dead", "Champs"]);
  assert.deepEqual(run.boxes[1].style, { background: "stars", inheritFrom: "Boxed" });
  // Usual types aren't recorded. A changed one is.
  assert.deepEqual(by.Pidgeotto.details, {
    gender: "Female", met: "Route 1", metLevel: "3", move1: "Fly", move2: "Gust", move3: "Tackle", move4: "Whirlwind", extraMoves: "Cut", linkedTo: "Dig",
  });
  assert.deepEqual([by.Charmeleon.details.type1, by.Charmeleon.details.type2, by.Charmeleon.details.notes], ["Fire", "Dragon", "Two\nlines"]);
  assert.equal(by.Sandshrew.details.form, "Alolan");
  assert.deepEqual([by.Zubat.level, by.Zubat.details["HP IV"], by.Zubat.details["Spe EV"], by.Zubat.details.friendship], [1, "31", "252", "70"]);
  // Deaths come first, oldest first. The Togepi from Crystal doesn't use up Route 2.
  assert.deepEqual(run.journal.map((e) => [e.step, e.kind, e.species]), [
    ["Dead", "death", undefined], ["Dead", "death", undefined], ["Starter", "catch", "Charmander"], ["Route 1", "catch", "Pidgey"], ["Brock", "win", undefined],
  ]);
  assert.deepEqual(Object.values(run.journal[0].causes), ["Poison"]);
  assert.equal(guide(run).nextBoss, "Misty");
  assert.deepEqual(run.rules, { enabled: ["faint", "nicknames"], notes: "No legendaries" });
  assert.equal(run.trainer.notes, "Hi");
  assert.equal(run.trainer.checkpoints, "[ ] Beat Gary | legend-ribbon\n[x] Zephyr Badge | zephyr-badge");
  assert.equal(run.trainer.stats, "Resets: 3");
  assert.equal(run.trainer.areas, "Secret Grove");
  assert.equal(run.trainer.hiddenAreas, "Route 1");
  assert(notes.some((n) => /no level/.test(n)) && notes.some((n) => /Uploaded images/.test(n)));
});

test("a backup lists every run once, newest state first in its place, and skips damaged ones", () => {
  const other = { ...firered(), game: { name: "Black 2", customName: "" } };
  const state = {
    ...firered(),
    nuzlockes: {
      currentId: "b",
      saves: [
        { id: "a", data: JSON.stringify(other) },
        { id: "b", data: JSON.stringify({ ...firered(), pokemon: [] }) },
        { id: "c", data: '{"pokemon": [{"spe' },
        { id: "d", data: JSON.stringify(JSON.stringify(firered())) },
        { id: "e", data: null },
      ],
    },
  };
  const { runs, skipped } = read(state);
  assert.deepEqual(runs.map((r) => [r.title, r.party]), [["Pokémon Black 2", 2], ["Pokémon FireRed", 2], ["Pokémon FireRed 2", 2]]);
  assert.deepEqual(skipped.map((s) => s.title), ["Run 3", "Run 5"]);
  // Browser storage keeps every part as text.
  const stored = Object.fromEntries(Object.entries(state).map(([k, v]) => [k, JSON.stringify(v)]));
  assert.equal(read(stored).runs.length, 3);
});

test("damaged and unusual runs still convert to something valid", () => {
  const cases = [
    { pokemon: null, game: { name: "Red" } },
    { pokemon: [null, 4, {}, { species: "" }], box: "x", rules: 3, trainer: [], stats: {} },
    { pokemon: Array.from({ length: 9 }, () => ({ id: "same", species: "Pidgey", status: "Team", level: "x", types: null, moves: 4 })) },
    { pokemon: [{ species: "A".repeat(500), nickname: "\u0000\ud800x", status: "S".repeat(90), level: 1e9, notes: "n".repeat(9000), badges: [null, 3], deathTimestamp: "nope", causeOfDeath: "c".repeat(900) }] },
    { game: { name: "None", customName: "Unbound" }, pokemon: [{ species: "Pidgey", status: "Dead", causeOfDeath: "Ow" }], rules: Array(400).fill("A long rule") },
    { game: { name: "Red" }, box: [{ key: 0, name: "Team" }, { key: 1, name: "Boxed" }], pokemon: [{ species: "Mew", status: "Boxed", linkedTo: "gone" }], trainer: { badges: ["Boulder Badge", "Boulder Badge"], image: "data:image/png;base64,AA" } },
  ];
  for (const state of cases) {
    const { runs: [run] } = read(state);
    assert(run, JSON.stringify(state).slice(0, 80));
    assert(validChange(run.change));
    // What the APIs hand over must import again unchanged.
    const file = convertV1(JSON.stringify(state), readV1).runs[0].file;
    assert.equal(importRun(file).copy.members.length, run.change.copy.members.length);
  }
  assert.equal(read(cases[2]).runs[0].boxed, 0);
  assert.equal(read(cases[2]).runs[0].change.partySize, 9);
  assert.equal(read(cases[4]).runs[0].game, "Unbound");
  for (const text of ["", "{", "[]", "4", "{}", '{"hello":1}', '{"pokemon":[{"species":"Pid'])
    assert.throws(() => readV1(text), /isn’t/);
});

test("a very large backup reads quickly", () => {
  const image = "data:image/png;base64," + "A".repeat(200_000);
  const big = { ...firered(), pokemon: Array.from({ length: 200 }, (_, i) => ({ id: id(i), species: "Pidgey", level: 5, status: "Boxed", customImage: image })) };
  const text = JSON.stringify(big);
  assert(text.length > 40_000_000);
  const start = performance.now();
  assert.equal(readV1(text).runs[0].boxed, 200);
  assert(performance.now() - start < 5000);
});

test("a Pokémon changed to a single type and a box named Champions come over as they were", () => {
  const state = firered();
  state.box.push({ id: 5, name: "Champions", position: 5, inheritFrom: "Champs" });
  state.pokemon = [
    { id: id(1), species: "Charizard", status: "Team", level: 40, types: ["Fire", "Fire"] },
    { id: id(2), species: "Charizard", status: "Team", level: 40, types: ["Fire", "Flying"] },
    { id: id(3), species: "Pikachu", status: "Team", level: 40, types: ["Electric", "Electric"] },
  ];
  const run = createRun(read(state).runs[0].change);
  assert.deepEqual(run.members.map((m) => memberTypes(run, m)), [["Fire"], ["Fire", "Flying"], ["Electric"]]);
  assert.equal(run.members[2].details?.type1, undefined);
  assert.equal(run.boxes.find((b) => b.name === "Champions").style, undefined);
});

test("v1 Black imports split a shared Pinwheel met location by species and level", () => {
  const pokemon = ["Tranquill", "Leavanny"].map((species, i) => ({
    id: id(i + 1), position: i, species, status: "Team", level: 35, met: "Pinwheel Forest", metLevel: i ? 15 : 13,
  }));
  const [{ change }] = read({ game: { name: "Black" }, box: boxes, pokemon }).runs;
  const run = createRun(change);
  assert.deepEqual(run.journal.map((e) => [e.step, e.species]), [
    ["Pinwheel Forest (Outside)", "Pidove"], ["Pinwheel Forest (Inside)", "Sewaddle"],
  ]);
  assert(run.members.every((m) => m.details.met === "Pinwheel Forest"));
});
