// Read only numeric/label tables. No code from a reference file is evaluated.
// Inputs, pinned versions and rebuild instructions live in docs/rom-hacks.md.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

function table(file, game, name) {
  const prefix = "/*@game:" + game + "*/" + name + '["' + game + '"]=';
  const row = readFileSync(file, "utf8").split(/\r?\n/).find(l => l.startsWith(prefix));
  assert(row?.endsWith(";"), "Missing lookup " + game + "/" + name);
  return JSON.parse(row.slice(prefix.length, -1));
}

function write(id, species, moves, items, locations) {
  mkdirSync("data/save-ids", { recursive: true });
  const entries = Object.entries({ species, moves, items, locations });
  writeFileSync("data/save-ids/" + id + ".json", "{\n" +
    entries.map(([k, v]) => '  "' + k + '": ' + JSON.stringify(v)).join(",\n") + "\n}\n");
}

export function radicalRed(info, maps, { dex, ids, moveOf, abilityOf, itemOf, battleOnly }) {
  const profile = JSON.parse(readFileSync(info, "utf8"));
  assert.equal(profile.profile_id, "radical-red-4.1");
  const { growth, identity, species_abilities: slots } = profile.catalogs;
  const species = [];
  for (const [id, s] of ids) {
    if (battleOnly.test(s.suffix)) continue;
    // The dex puts hidden abilities first. Party and PC records encode
    // two standard slots by personality parity and a separate hidden flag.
    const key = slots[id];
    const abilities = [key.ability_1_id, key.ability_2_id, key.hidden_ability_id].map(n => {
      if (!n) return "";
      const slot = s.abilities.find(([ability]) => ability === n);
      return slot ? abilityOf(slot, s) : "";
    });
    const rate = growth[id].growth_rate;
    assert(Number.isInteger(rate) && rate >= 0 && rate <= 5);
    species[id] = [s.species, s.form, rate, identity[id].gender_threshold, ...abilities];
  }
  assert.equal(species[1375][0], "Chillet");
  assert.equal(species[1025][1], "Alolan");
  const moves = [], items = [];
  for (const { ID } of Object.values(dex.moves)) moves[ID] = moveOf(ID);
  for (const id of Object.keys(dex.items)) items[id] = itemOf(id);
  const places = table(maps, "radicalred", "MLOC");
  assert.equal(places.b, 88);
  write("radical-red", species, moves, items, places.n.map(s => s.replaceAll("'", "’").replace(/\bPokemon\b/g, "Pokémon").replace(/^Mt Ember/, "Mt. Ember")));
}
