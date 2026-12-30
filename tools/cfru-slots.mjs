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

const nameKey = name => name.toLowerCase().replace(/[^a-z0-9]/g, "");
const spellings = labels => new Map(labels.map(n => [nameKey(n), n]));
const replacements = {
  144: "Farfetch'd (Galar)", 150: "Kecleon (Battle Bond)", 151: "Mawile (Battle Bond)",
  172: "Scream Tail", 173: "Sandy Shocks", 174: "Flutter Mane", 211: "Great Tusk",
  222: "Raging Bolt", 225: "Gouging Fire", 234: "Roaring Moon", 235: "Walking Wake",
  249: "Plusle (Battle Bond)", 250: "Minun (Battle Bond)", 360: "Blaziken (Battle Bond)",
  374: "Dudunsparce", 406: "Avid Dragon", 407: "Deep Maiden",
};

// Display numbers, Pokédex row positions and cartridge slots all differ.
// Map internal slots by name and check every available matching stat line.
export function odyssey(file, dex) {
  const get = name => table(file, "ody", name);
  const { sp, c } = get("GAMES");
  assert.equal(c.crypt, 0);
  assert.deepEqual([c.pc, c.po, c.ch], [52, 56, 4080]);
  const growth = get("GRD");
  const stats = get("BSD");
  const abilities = get("ABD");
  const species = [], names = new Set();
  for (const [key, short] of Object.entries(sp)) {
    const id = Number(key);
    if (id === 275 || id === 276) continue; // Boss parts without playable species data.
    const label = replacements[id] ?? short.replace(/ #\d+$/, "");
    assert(!names.has(label) && dex.species[label], "Unmapped Odyssey species " + id + " " + label);
    names.add(label);
    const [hp, atk, def, spa, spd, spe] = dex.stats[label];
    if (stats[id]) assert.deepEqual(stats[id], [hp, atk, def, spe, spa, spd], label + " stats");
    const known = spellings(dex.species[label][2]);
    const slots = abilities.sp.slice(2 * id, 2 * id + 2).map(n => {
      if (!n) return "";
      const ability = known.get(nameKey(abilities.n.en[n]));
      assert(ability, label + " has an unknown ability");
      return ability;
    });
    assert(slots.length === 2 && growth[id] >= 0 && growth[id] <= 5);
    const [, name, form = ""] = label.match(/^(.+?)(?: \((.+)\))?$/);
    species[id] = [name, form, growth[id], -1, ...slots, ""];
  }
  assert.equal(names.size, 409);
  const knownMoves = spellings(dex.moves);
  const extra = { hihorsepower: "High Horsepower", metassault: "Meteor Assault", hijumpkick: "High Jump Kick", wiltmiasma: "Wilting Miasma" };
  const moves = [null, ...get("MVEN").map(m => knownMoves.get(nameKey(m)) ?? extra[nameKey(m)] ?? m)];
  assert(dex.moves.every(name => moves.includes(name)));
  const items = [];
  const knownItems = spellings(dex.items);
  for (const [id, item] of Object.entries(get("ITEN"))) items[id] = knownItems.get(nameKey(item)) ?? item;
  const locations = get("MLOC");
  assert.equal(locations.b, 88);
  write("odyssey", species, moves, items, locations.n.en);
}
