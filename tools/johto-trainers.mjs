// Run after tools/trainers.mjs with a pret/pokeheartgold checkout.
// Revision 29190e5fb7238c424ea97075e711f58cde55c5d8, src/trainer_data.c.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { searchKey } from "../src/utils/pokemon.ts";
import { table } from "./game-table.mjs";
import { natures, writeTrainerStats } from "./unova-trainers.mjs";

const directory = process.argv[2];
if (!directory) throw Error("Give the path to a pokeheartgold checkout.");
const read = path => readFileSync(join(directory, path), "utf8");
const data = path => JSON.parse(readFileSync("data/" + path + ".json", "utf8"));
const { trainers } = JSON.parse(read("files/poketool/trainer/trainers.json"));
const { baseStats } = JSON.parse(read("files/poketool/personal/personal.json"));
const dex = new Map(baseStats.map((m, i) => [searchKey(m.species), i]));
const lookup = names => new Map(names.map(n => [searchKey(n), n]));
const abilities = lookup(data("core/abilities"));
const moves = lookup(Object.values(data("core/moves")).flat());
const classes = new Map([...read("src/trainer_data.c").matchAll(/TRAINER_(\w+),\s*\/\/ (TRAINERCLASS_\w+)/g)]
  .map(([, gender, name], index) => [name, { index, female: gender === "FEMALE" }]));
const kind = m => searchKey(m.species.slice("SPECIES_".length));
const identity = m => kind(m) + m.level;

function opponents(step, party) {
  // Two partners run the creation routine separately. Cherrygrove uses Passerby Boy,
  // not the identical rival teams (see scr_seq_0850_T21.s).
  if (step === "Ariana & Grunt") return [479, 499];
  if (step === "Clair & Lance") return [734, 733];
  const first = step === "Silver · Cherrygrove City";
  const wanted = party.map(([name, level]) => searchKey(name) + level).sort().join();
  const found = trainers.flatMap((t, id) =>
    (!first || t.class === "TRAINERCLASS_PASSERBY") &&
    t.party.map(identity).sort().join() === wanted ? [id] : []);
  assert.equal(found.length, 1, step);
  return found;
}

function create(id) {
  const trainer = trainers[id];
  const { index, female } = classes.get(trainer.class);
  // The low byte persists between members, including any previous ability override.
  let low = female ? 0x78 : 0x88;
  return trainer.party.map(m => {
    const species = dex.get(kind(m));
    assert(species && index > 0 && m.difficulty <= 255, trainer.name);
    assert.equal(m.genderOverride, "TRPOKE_GENDER_OVERRIDE_OFF");
    if (m.abilityOverride.endsWith("_FIRST")) low &= ~1;
    if (m.abilityOverride.endsWith("_SECOND")) low |= 1;
    const [one, two] = baseStats[species].abilities;
    const ability = abilities.get(searchKey(((low & 1) && two !== "ABILITY_NONE" ? two : one).slice(8)));
    assert(ability, m.species);
    let seed = id + m.difficulty + m.level + species;
    for (let i = 0; i < index; i++) seed = (Math.imul(seed, 0x41c64e6d) + 0x6073) >>> 0;
    const nature = natures[(((seed >>> 16) << 8) + low) % 25];
    const iv = Math.floor(m.difficulty * 31 / 255);
    const moveset = m.moves?.filter(move => move !== "MOVE_NONE").map(move => searchKey(move.slice(5)));
    return { key: identity(m), stats: [iv, nature], ability, moveset, item: m.item ?? "ITEM_NONE" };
  });
}

for (const game of ["heartgold", "soulsilver"]) {
  const path = "games/" + game + "/";
  const fights = data(path + "trainers"), sets = data(path + "sets");
  const stats = new Map();
  for (const [step, choices] of Object.entries(fights)) {
    for (const [choice, party] of Object.entries(choices)) {
      const source = opponents(step, party).flatMap(create);
      const available = party.map(([name, level], i) => ({
        key: searchKey(name) + level, i, row: sets[step][choice][i],
      }));
      // For duplicate species at one level, keep each set with its own Pokémon.
      const rows = source.map(({ key, moveset, ability, item }) => {
        const candidates = available.filter(m => m.key === key);
        const match = candidates.find(({ row }) =>
          moveset && row[0].map(searchKey).sort().join() === [...moveset].sort().join()) ?? candidates[0];
        assert(match, step);
        available.splice(available.indexOf(match), 1);
        const [listed, , held = ""] = match.row;
        assert.equal(searchKey(held), item === "ITEM_NONE" ? "" : searchKey(item.slice(5)), step);
        const known = lookup(listed);
        const learned = moveset?.map(move => known.get(move) ?? moves.get(move)) ?? listed;
        assert(learned.every(Boolean), step + " " + moveset);
        return [party[match.i], [learned, ability, ...(held ? [held] : [])]];
      });
      assert.equal(available.length, 0, step);
      choices[choice] = rows.map(([member]) => member);
      sets[step][choice] = rows.map(([, row]) => row);
      stats.set(step + choice, source.map(m => m.stats));
    }
  }
  writeFileSync("data/" + path + "trainers.json", table(Object.entries(fights)));
  const lines = Object.entries(sets).map(([name, fight]) => "  " + JSON.stringify(name) + ": " + JSON.stringify(fight));
  writeFileSync("data/" + path + "sets.json", "{\n" + lines.join(",\n") + "\n}\n");
  writeTrainerStats(game, (step, choice) => stats.get(step + choice));
}
