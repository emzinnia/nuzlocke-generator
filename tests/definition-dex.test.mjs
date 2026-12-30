import test from "node:test";
import assert from "node:assert/strict";
import example from "../data/example.dex.game.json" with { type: "json" };
import { previewDefinition, checkDefinition } from "../src/game-definition.ts";
import { availableEvolutions, schemaFor } from "../src/game-schema.ts";
import { command, newRun, importRun } from "../src/api.ts";
import { createRun, changedRun } from "../src/library.ts";
import { roster, suggestedMoves, suggestedAbilities, guide } from "../src/api-data.ts";
import { analysis, runChart, types } from "../src/api-analysis.ts";
import { encodeSave, decodeSave } from "../src/save.ts";
import { gameProfile, previewGameProfile } from "../src/game-profiles/profile.ts";
import { dexNumber } from "../src/dex.ts";
import { familyRoot } from "../src/evolutions.ts";
import { typesFor } from "../src/custom-types.ts";
import { isGuided } from "../src/journey.ts";

const play = (def = example, options = {}) => createRun(newRun({
  ...previewDefinition(def).choice, starter: "Glimfin", strict: true, ...options,
}));
const edit = (run, body) => changedRun(run, command(run, body));
const catchOne = { action: "log", entry: {
  kind: "catch", step: "Seaglass Cove", species: "Eevee (Reef)", level: 4, method: "Grass",
} };

test("a closed Pokédex supplies the same names, abilities, forms, moves and evolutions throughout a run", () => {
  const run = play();
  const member = run.members[0].id;
  const { schema, species, moves } = roster(run);
  assert.deepEqual(schema.species, ["Glimfin", "Lumaray", "Onix", "Steelix", "Eevee"]);
  assert.deepEqual(schema.learnsets.Glimfin, ["Prism Burst", "Tackle", "Water Gun"]);
  assert.equal(moves.find(m => m.value === "Prism Burst").hint, "Prism");
  assert.deepEqual(schema.locations, ["Seaglass Cove"]);
  assert.ok(schema.items.includes("Glass Scale"));
  assert.deepEqual(species[4].forms[0].types, ["Prism"]);
  assert.equal(species[4].forms[0].number, 6);
  assert.equal(dexNumber("Eevee"), "#133");
  assert.equal(dexNumber("Eevee", run, "Reef"), "#006");
  assert.equal(typesFor(run).Prism, "#a065bd");
  assert.deepEqual(suggestedMoves(run, { species: "Glimfin", level: 8 }), ["Tackle", "Prism Burst", "Water Gun"]);
  assert.deepEqual(suggestedAbilities(run, { species: "Eevee", form: "Reef" }).choices, ["Adaptability"]);
  assert.deepEqual(availableEvolutions(run, run.members[0]), ["Lumaray"]);
  assert.deepEqual(availableEvolutions(run, { species: "Onix" }), ["Steelix"]);
  assert.equal(familyRoot("Lumaray", run), "Glimfin");
  assert.equal(familyRoot("Lumaray", "platinum"), "Lumaray");
  assert.throws(() => command(run, { action: "add", species: "Pikachu" }), /Prism Isles/);
  assert.throws(() => command(run, { action: "set", member, field: "ability", value: "Overgrow" }), /Torrent|Overgrow/);
  assert.throws(() => command(run, { action: "set", member, field: "form", value: "Different" }), /form/);
  assert.throws(() => command(run, { action: "moves", member, moves: ["Surf"] }), /Surf/);
  const learned = edit(run, { action: "moves", member, moves: ["Prism Burst"] });
  const evolved = edit(learned, { action: "evolve", member });
  assert.equal(evolved.members[0].species, "Lumaray");
  assert.equal(evolved.members[0].details.move1, "Prism Burst");
  const caught = edit(evolved, catchOne);
  assert.equal(caught.members[1].details.form, "Reef");
  assert.deepEqual(analysis(caught, { step: "Mira" }).party[1].types, ["Prism"]);
  const free = play(example, { strict: false });
  assert.ok(!schemaFor(free));
  assert.ok(roster(free).species.some(m => m.name === "Glimfin"));
  assert.doesNotThrow(() => command(free, { action: "add", species: "Pikachu" }));
});

test("two files sharing an ID and version keep independent stats, move powers and damage charts", () => {
  const first = play();
  const other = structuredClone(example);
  other.dex.matchups[1].factor = 0;
  other.dex.species[0].baseStats.hp = 150;
  other.dex.moves[0].power = 100;
  const second = play(other);
  const battle = run => analysis(run, { step: "Mira" });
  const original = battle(first);
  const result = battle(second);
  assert.equal(result.party[0].moves[1].power, 100);
  assert.equal(result.party[0].defense.Electric, 0);
  assert.equal(result.matchups[0].deal[1].damage.max, 0);
  assert.equal(result.party[0].stats[0].value, "30");
  assert.deepEqual(result.rules.definition, { id: example.id, version: example.version });
  assert.equal(result.rules.hack, undefined);
  assert.doesNotMatch(JSON.stringify(result), /levelMoves|customGame/);
  assert.equal(original.party[0].moves[1].power, 50);
  assert.equal(original.party[0].stats[0].value, "20");
  assert.equal(original.matchups[0].deal[1].damage.min, 8);
  assert.equal(original.matchups[0].deal[1].damage.max, 12);
  assert.deepEqual(battle(first), original);
  assert.ok(runChart(first).types.includes("Prism"));
  assert.match(JSON.stringify(types(first)), /Prism/);
  assert.ok(!runChart(createRun(newRun({ game: "platinum" }))).types.includes("Prism"));
});

test("a Pokédex can extend a game without a guide and round-trip through profiles, copies and schema 20", () => {
  const def = structuredClone(example);
  def.starters = def.steps = [];
  def.dex.mode = "extend";
  def.dex.species.push({ name: "Pikachu", types: ["Prism"], abilities: ["Swift Swim"] });
  const run = play(def, { starter: undefined });
  assert.ok(!isGuided(run));
  assert.throws(() => guide(run));
  assert.ok(schemaFor(run).species.includes("Bulbasaur"));
  assert.equal(roster(run).species.find(s => s.name === "Pikachu").types[0], "Prism");
  assert.deepEqual(suggestedAbilities(run, { species: "Pikachu" }).choices, ["Swift Swim"]);
  const loaded = edit(run, { action: "add", species: "Glimfin", level: 5, destination: "0" });
  const file = encodeSave(loaded);
  assert.equal(new DataView(file.buffer).getUint16(4, true), 20);
  const restored = createRun(importRun(file));
  assert.equal(restored.members[0].slot, 0);
  assert.equal(restored.strict, true);
  assert.deepEqual(restored.customGame.definition, def);
  const profile = gameProfile(restored);
  assert.deepEqual(previewGameProfile(profile).create.customGame.definition, def);
  assert.equal(profile.strict, true);
  const copy = createRun(command(restored, { action: "copy", title: "Copy" }));
  assert.notEqual(copy.customGame.definition.dex, restored.customGame.definition.dex);
  new DataView(file.buffer).setUint16(4, 19, true);
  assert.throws(() => decodeSave(file));
});

test("Pokédex validation rejects malformed or ambiguous definitions before a run is created", () => {
  for (const change of [
    d => d.schema = 1, d => delete d.dex, d => d.base = "yellow", d => d.starters = [],
    d => d.dex.mode = "all", d => d.dex.species.pop(), d => d.dex.species.shift(),
    d => d.dex.species[0].name = "__proto__", d => d.dex.species[0].baseStats.atk = 0,
    d => d.dex.species[0].baseStats.spe = 256, d => d.dex.species[0].types = ["Unknown"],
    d => d.dex.species[0].number = -1, d => d.dex.species[0].levelMoves.reverse(),
    d => d.dex.species[0].moves = ["Imaginary"], d => d.dex.species[0].sprite = "url",
    d => d.dex.species[0].evolutions[0].species = "Gone",
    d => d.dex.species[1].evolutions = [{ species: "Glimfin" }],
    d => d.dex.species[3].evolutions = [{ species: "Onix" }],
    d => d.dex.types[0].color = "green", d => d.dex.types[0].name = "constructor",
    d => d.dex.moves[0].power = -1, d => d.dex.moves[0].category = "Status",
    d => d.dex.moves[0].accuracy = 104, d => d.dex.moves.push({ ...d.dex.moves[0], name: "Prism-Burst" }),
    d => d.dex.matchups[0].factor = 3, d => d.dex.matchups.push(d.dex.matchups[0]),
    d => d.steps[1].team[0].moves = ["Flare Loop"], d => d.steps[1].team[0].species = "Pikachu",
    d => d.dex.species.push({ name: "eevee" }), d => d.dex.species.push({ name: "Pikachu", form: "Reef" }),
  ]) {
    const def = structuredClone(example);
    change(def);
    assert.throws(() => checkDefinition(def), e => e.status === 422, String(change));
  }
});
