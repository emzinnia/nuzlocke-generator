// Regenerate with node tools/compatibility.mjs [directory of downloaded sources].
// Writes the moves, abilities and held items that exist in each group of games.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Generations, toID } from "@smogon/calc";
import { nextSpecies } from "../src/evolutions.ts";
import { searchKey } from "../src/utils/pokemon.ts";
import names from "../data/core/pokemon.json" with { type: "json" };
import catalogItems from "../data/core/items.json" with { type: "json" };
import catalogAbilities from "../data/core/abilities.json" with { type: "json" };
import special from "./special-moves.json" with { type: "json" };

const revision = "b5b860c21d16c158c53cf5a26bc576fac17ea1e9";
const pkhex = "393742353e7f679f5be8838b30acfd362e05bf98";
async function text(repo, path) {
  const file = path.split("/").at(-1);
  if (process.argv[2]) return readFile(join(process.argv[2], file), "utf8");
  const res = await fetch("https://raw.githubusercontent.com/" + repo + "/" + path);
  if (!res.ok) throw Error(file + " " + res.status);
  return res.text();
}
async function rows(name) {
  const source = await text("PokeAPI/pokeapi", revision + "/data/v2/csv/" + name + ".csv");
  const [head, ...lines] = source.trim().split(/\r?\n/);
  const keys = head.split(",");
  // Item descriptions span lines and contain commas. Their leading numbers are all we read.
  return lines.map((line) => {
    const cells = line.split(",");
    return Object.fromEntries(keys.map((key, i) => [key, cells[i]]));
  });
}

// PokeAPI version groups in release order within each generation, with that generation.
const groups = {
  1: 1, 2: 1, 3: 2, 4: 2, 5: 3, 6: 3, 7: 3, 12: 3, 13: 3, 8: 4, 9: 4, 10: 4,
  11: 5, 14: 5, 15: 6, 16: 6, 17: 7, 18: 7, 19: 7, 20: 8, 23: 8, 24: 8, 25: 9, 30: 9,
};
const order = [1, 2, 3, 4, 5, 6, 7, 12, 13, 8, 9, 10, 11, 14, 15, 16, 17, 18, 19, 20, 23, 24, 25, 30];

// Forms that learn or do something different, by the name the editor gives them.
const suffixes = {
  alola: "Alolan", galar: "Galarian", "galar-standard": "Galarian", "galar-zen": "Galarian",
  hisui: "Hisuian", paldea: "Paldean", "paldea-combat-breed": "Paldean",
  "paldea-blaze-breed": "Paldean-Blaze", "paldea-aqua-breed": "Paldean-Aqua",
  attack: "Attack", defense: "Defense", speed: "Speed", sandy: "Sandy", trash: "Trash",
  heat: "Heat", wash: "Wash", frost: "Frost", fan: "Fan", mow: "Mow", sky: "Sky", origin: "Origin",
  "white-striped": "White-Striped", "blue-striped": "Blue-Striped", therian: "Therian",
  black: "Black", white: "White", pirouette: "Pirouette", unbound: "Unbound",
  midnight: "Midnight", dusk: "Dusk", dawn: "Dawn Wings", ultra: "Ultra",
  "low-key": "Lowkey", "rapid-strike": "Rapid Strike", ice: "Ice Rider", shadow: "Shadow Rider",
  roaming: "Roaming", bloodmoon: "Bloodmoon", female: "Female", eternal: "Eternal Flower",
  pau: "Pa'u", "pom-pom": "Pom-Pom", sensu: "Sensu", "wellspring-mask": "Wellspring",
  "hearthflame-mask": "Heartflame", "cornerstone-mask": "Cornerstone",
};
// Forms a player switches to or can't record. Their moves belong to the species itself.
const merged = /^(starter|cosplay|rock-star|belle|pop-star|phd|libre|crowned|resolute|battle-bond)$/;
const ids = new Map(); // PokeAPI Pokémon → [key, species, form]
for (const { id, identifier, species_id } of await rows("pokemon")) {
  const species = names[species_id - 1];
  if (+id === +species_id) ids.set(id, { key: species, species });
  else {
    const base = [...ids.values()][species_id - 1].identifier;
    const suffix = identifier.replace(base, "").replace(/^-/, "");
    // Some defaults carry a form of their own, as in deoxys-normal.
    const short = Object.keys(suffixes).find((s) => identifier.endsWith("-" + s) && s.length >= 3 && (suffix === s || !identifier.startsWith(base)));
    let form = suffixes[suffix] ?? suffixes[short];
    if (species === "Necrozma" && identifier.endsWith("dusk")) form = "Dusk Mane";
    if (form) ids.set(id, { key: `${species} (${form})`, species, form });
    else if (merged.test(suffix) || /-(resolute|crowned)$/.test(identifier)) ids.set(id, { key: species, species });
    continue;
  }
  ids.get(id).identifier = identifier;
}

const learns = new Map(); // group → key → move IDs
const at = (group, key) => {
  if (!learns.has(group)) learns.set(group, new Map());
  const all = learns.get(group);
  if (!all.has(key)) all.set(key, new Set());
  return all.get(key);
};
// Method 5 is Stadium's Surfing Pikachu, which needs another console.
for (const { pokemon_id, version_group_id: group, move_id, pokemon_move_method_id: method } of await rows("pokemon_moves"))
  if (groups[group] && method !== "5" && +move_id < 10000 && ids.has(pokemon_id)) at(+group, ids.get(pokemon_id).key).add(+move_id);

const moves = {};
for (const { id, identifier } of await rows("moves")) {
  if (+id >= 10000) continue;
  moves[id] =
    Generations.get(9).moves.get(toID(identifier))?.name ??
    identifier.split("-").map((s) => s.charAt(0).toUpperCase() + s.slice(1)).join(" ");
}
const moveIDs = new Map(Object.entries(moves).map(([id, name]) => [name, +id]));
// Moves that in-game gifts, trades and Shadow Pokémon know, which no learnset lists.
for (const [group, list] of Object.entries(special))
  for (const [key, known] of Object.entries(list))
    for (const name of known) {
      if (!moveIDs.has(name) || !learns.get(+group)?.has(key)) throw Error(`Unknown: ${group} ${key} ${name}`);
      at(+group, key).add(moveIDs.get(name));
    }
// Until Gen V, evolving into Ninjask let Shedinja keep a move Ninjask had just learned.
for (const { pokemon_id, version_group_id: group, move_id, pokemon_move_method_id: method, level } of await rows("pokemon_moves"))
  if (pokemon_id === "291" && method === "1" && +level >= 20 && groups[group] >= 3 && groups[group] <= 4)
    at(+group, "Shedinja").add(+move_id);

// The stage before each species. A regional form usually evolves from the same region's form.
const before = {};
for (const [from, next] of Object.entries(nextSpecies)) for (const to of next) before[to] ??= from;
const regional = {
  Obstagoon: "Linoone (Galarian)", Perrserker: "Meowth (Galarian)", Cursola: "Corsola (Galarian)",
  "Sirfetch'd": "Farfetch'd (Galarian)", "Mr. Rime": "Mr. Mime (Galarian)", Runerigus: "Yamask (Galarian)",
  Sneasler: "Sneasel (Hisuian)", Overqwil: "Qwilfish (Hisuian)", Clodsire: "Wooper (Paldean)",
  Basculegion: "Basculin (White-Striped)",
};
for (const name of [...Object.keys(regional), ...Object.values(regional).map((s) => s.replace(/ \(.*/, ""))])
  if (!names.includes(name)) throw Error("Unknown species " + name);
const parents = {};
const keys = [...new Set([...ids.values()].map((entry) => entry.key))];
for (const { key, species, form } of ids.values()) {
  const from = regional[species]?.replace(/ \(.*/, "") ?? before[species];
  if (!from) continue;
  const same = `${from} (${form})`;
  parents[key] = regional[species] ?? (/an(-|$)/.test(form ?? "") && keys.includes(same) ? same : from);
}
for (const key of ["Floette (Eternal Flower)", "Ursaluna (Bloodmoon)"]) delete parents[key]; // Never evolved.
// Every move from the stages before one, so each stage only stores what it adds.
function inherited(list, key) {
  const all = new Set();
  for (let stage = parents[key]; stage; stage = parents[stage])
    for (const move of list.get(stage) ?? []) all.add(move);
  return all;
}
const digits = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_";
const pack = (list) => list.map((id) => digits[id >> 6] + digits[id & 63]).join("");
const own = new Map(
  order.map((group) => {
    const list = learns.get(group);
    return [group, new Map([...list].map(([key, set]) => {
      const earlier = inherited(list, key);
      return [key, new Set([...set].filter((id) => !earlier.has(id)))];
    }))];
  }),
);
const learnsets = {};
for (const key of keys) {
  const base = key.replace(/ \(.*/, "");
  let last = new Set();
  const row = order.map((group) => {
    const set = own.get(group).get(key);
    if (!set) return 0;
    const full = learns.get(group);
    // A form that learns what its species does needs no entry.
    if (base !== key && full.has(base)) {
      const total = (k) => [...new Set([...full.get(k), ...inherited(full, k)])].sort().join();
      if (total(key) === total(base)) return 0;
    }
    const changed = [...new Set([...set, ...last])].filter((id) => set.has(id) !== last.has(id)).sort((a, b) => a - b);
    last = set;
    return pack(changed);
  });
  while (row.at(-1) === 0) row.pop();
  if (row.length) learnsets[key] = row;
}
for (const key of Object.keys(parents)) if (!learnsets[key]) delete parents[key];

// Abilities by generation. Older rows give what a slot held up to a generation.
const abilityNames = new Map(catalogAbilities.map((name) => [searchKey(name), name]));
const abilityInfo = new Map();
for (const { id, identifier, generation_id, is_main_series } of await rows("abilities"))
  if (is_main_series === "1") abilityInfo.set(id, { name: abilityNames.get(searchKey(identifier)) ?? identifier, gen: +generation_id });
const slots = new Map();
const slotsOf = (id) => slots.get(id) ?? slots.set(id, { now: {}, past: [] }).get(id);
for (const { pokemon_id, ability_id, slot } of await rows("pokemon_abilities")) slotsOf(pokemon_id).now[slot] = ability_id;
for (const { pokemon_id, generation_id, ability_id, slot } of await rows("pokemon_abilities_past"))
  slotsOf(pokemon_id).past.push({ until: +generation_id, ability_id, slot });
const abilities = {};
for (const [id, { now, past }] of slots) {
  const key = ids.get(id)?.key;
  if (!key || (abilities[key] && ids.get(id).identifier === undefined)) continue;
  const history = {};
  let previous = "";
  for (let gen = 3; gen <= 9; gen++) {
    const list = [...new Set([1, 2, 3].flatMap((slot) => {
      const old = past.filter((p) => +p.slot === slot && p.until >= gen).sort((a, b) => a.until - b.until)[0];
      const info = abilityInfo.get(old ? old.ability_id : now[slot]);
      return info && info.gen <= gen && (slot < 3 || gen >= 5) ? [info.name] : [];
    }))];
    const text = list.join();
    if (text && text !== previous) history[gen] = list;
    previous = text;
  }
  abilities[key] = history;
}
for (const key of Object.keys(abilities)) {
  const base = key.replace(/ \(.*/, "");
  if (base !== key && JSON.stringify(abilities[key]) === JSON.stringify(abilities[base])) delete abilities[key];
}

// Which games know each held item in the editor's list.
const spelling = { stick: "leek", darkgen: "darkgem", poisiniumz: "poisoniumzheld" };
const itemIDs = new Map((await rows("items")).map(({ id, identifier }) => [searchKey(identifier), id]));
const seen = new Map();
const dated = new Map();
const mark = (id, group) => (seen.get(id) ?? seen.set(id, new Set()).get(id)).add(+group);
const indexed = { 8: new Map(), 9: new Map() };
for (const { item_id, generation_id, game_index } of await rows("item_game_indices"))
  indexed[generation_id]?.set(game_index, item_id);
const indexedIDs = { 8: new Set(indexed[8].values()), 9: new Set(indexed[9].values()) };
for (const { item_id, version_group_id } of await rows("item_flavor_text"))
  // From Gen VIII, PKHeX decides below, except for items too new to have an index.
  if (/^\d+$/.test(item_id) && groups[version_group_id] && !indexedIDs[groups[version_group_id]]?.has(item_id)) mark(item_id, version_group_id);
for (const { item_id, generation_id } of await rows("item_game_indices"))
{
  if (generation_id === "2") [3, 4].forEach((group) => mark(item_id, group));
  // A few items have no descriptions. Their generations are the next best record.
  const list = dated.get(item_id) ?? dated.set(item_id, new Set()).get(item_id);
  for (const group of order) if (+generation_id < 8 && groups[group] === +generation_id) list.add(group);
}
const oldBerries = /^(Berry|(Bitter|Burnt|Gold|Ice|Mint) Berry|(Miracle|Mystery|PRZCure|PSNCure)Berry)$/;
// Newer games still describe items they no longer have. PKHeX lists the ones they do.
for (const [group, file] of Object.entries({ 20: "8SWSH", 23: "8BDSP", 25: "9SV", 30: "9ZA" })) {
  const source = (await text("kwsch/PKHeX", `${pkhex}/PKHeX.Core/Items/ItemStorage${file}.cs`)).replace(/\/\/.*/g, "");
  const lists = [...source.matchAll(/ReadOnlySpan<ushort> (\w+) =>\s*\[([^\]]*)\]/g)].map(([, name, body]) => [
    name,
    (body.match(/\d+/g) ?? []).map((id) => String(Number(id))),
  ]);
  const hidden = new Set(lists.filter(([name]) => /^(Unreleased|Key$)/.test(name)).flatMap(([, ids]) => ids));
  for (const id of lists.flatMap(([, ids]) => ids))
    if (!hidden.has(id) && indexed[groups[group]].has(id)) mark(indexed[groups[group]].get(id), group);
}
const items = {};
const unknown = [];
for (const name of catalogItems) {
  const key = searchKey(name);
  // Z-Crystals have separate entries for the bag and the one a Pokémon holds.
  const id = itemIDs.get(key) ?? itemIDs.get(key + "held") ?? itemIDs.get(spelling[key]);
  const found = oldBerries.test(name) ? new Set([3, 4]) : (seen.get(id) ?? dated.get(id));
  // Colosseum and XD have no descriptions, but trade with the other Gen III games.
  if (found && [5, 6, 7].some((group) => found.has(group))) [12, 13].forEach((group) => found.add(group));
  if (!found?.size) unknown.push(name);
  else items[name] = order.reduce((sum, group, i) => sum + (found.has(group) ? 2 ** i : 0), 0);
}
if (process.env.VERBOSE) console.log("Items without game data:", unknown.join(", "));

const used = new Set([...own.values()].flatMap((list) => [...list.values()].flatMap((set) => [...set])));
const line = (obj) => "{\n" + Object.entries(obj).map(([k, v]) => JSON.stringify(k) + ":" + JSON.stringify(v)).join(",\n") + "\n}";
await writeFile(
  "data/generated/compatibility.json",
  `{"groups":${JSON.stringify(order)},\n"moves":${JSON.stringify(Object.fromEntries([...used].sort((a, b) => a - b).map((id) => [id, moves[id]])))},\n"learnsets":${line(learnsets)},\n"parents":${line(parents)},\n"abilities":${line(abilities)},\n"items":${line(items)}}\n`,
);
