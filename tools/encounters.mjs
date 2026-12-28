// Rebuild wild encounters with node tools/encounters.mjs [download directory].
// Red through Shield use PokeAPI. Later games, Colosseum and XD use PKHeX's extracted tables, with
// Bulbapedia separating the swarm and Poké Radar slots that PKHeX merges into grass.
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { params, plain, templates } from "./wikitext.mjs";
import { table } from "./game-table.mjs";

const pokeapi = "https://raw.githubusercontent.com/PokeAPI/pokeapi/acf7a9d3a061c6865648e8dc6ce970ae664962fc/data/v2/csv/";
const pkhex = "https://raw.githubusercontent.com/kwsch/PKHeX/393742353e7f679f5be8838b30acfd362e05bf98/PKHeX.Core/";
const wiki = "https://bulbapedia.bulbagarden.net/w/api.php?";
const dir = process.argv[2];
if (dir) await mkdir(dir, { recursive: true });
async function download(url, name) {
  const file = dir && join(dir, name);
  if (file && existsSync(file)) return readFile(file);
  const res = await fetch(url);
  if (!res.ok) throw Error(name + " " + res.status);
  const body = Buffer.from(await res.arrayBuffer());
  if (file) await writeFile(file, body);
  return body;
}
async function csv(name) {
  const [head, ...rows] = (await download(pokeapi + name + ".csv", name + ".csv")).toString().trim().split(/\r?\n/);
  const keys = head.split(",");
  // Quoted commas only occur in place names, which are read from the last matching field.
  return rows.map((row) => {
    const cells = row.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map((c) => c.replace(/,$/, "").replace(/^"|"$/g, ""));
    return Object.fromEntries(keys.map((key, i) => [key, cells[i]]));
  });
}

const species = JSON.parse(await readFile("data/core/pokemon.json", "utf8"));
const forms = { alola: "Alolan", galar: "Galarian", hisui: "Hisuian", paldea: "Paldean" };
const breeds = ["Paldean", "Paldean-Blaze", "Paldean-Aqua"];
const games = {};
const curly = (s) => s.replaceAll("'", "’");
function add(game, area, method, name, min, max = min) {
  if (!name) throw Error("Unknown species at " + area);
  if (!(min >= 1 && max >= min && max <= 100)) throw Error([game, area, name, min, max].join(" "));
  const levels = ((((games[game] ??= {})[curly(area)] ??= {})[method] ??= {})[name] ??= new Set());
  for (let level = min; level <= max; level++) levels.add(level);
}

// PokeAPI
const versions = {
  blue: ["blue"], "green-japan": ["green"], yellow: ["yellow"], gold: ["gold"], silver: ["silver"],
  crystal: ["crystal"], ruby: ["ruby"], sapphire: ["sapphire"], emerald: ["emerald"], firered: ["firered"],
  leafgreen: ["leafgreen"], diamond: ["diamond"], pearl: ["pearl"], platinum: ["platinum"],
  heartgold: ["heartgold"], soulsilver: ["soulsilver"], black: ["black"], white: ["white"],
  "black-2": ["black-2"], "white-2": ["white-2"], x: ["x"], y: ["y"], "omega-ruby": ["omega-ruby"],
  "alpha-sapphire": ["alpha-sapphire"], sun: ["sun"], moon: ["moon"], "ultra-sun": ["ultra-sun"],
  "ultra-moon": ["ultra-moon"], "lets-go-pikachu": ["lets-go-pikachu"], "lets-go-eevee": ["lets-go-eevee"],
  sword: ["sword"], shield: ["shield"],
  "the-isle-of-armor-sword": ["sword"], "the-isle-of-armor-shield": ["shield"],
  "the-crown-tundra-sword": ["sword"], "the-crown-tundra-shield": ["shield"],
};
const methods = {
  walk: "Walk", "old-rod": "Old Rod", "good-rod": "Good Rod", "super-rod": "Super Rod", surf: "Surf",
  "rock-smash": "Rock Smash", "dark-grass": "Dark Grass", "grass-spots": "Rustling Grass",
  "cave-spots": "Dust Cloud", "bridge-spots": "Flying Shadow", "super-rod-spots": "Rippling Water Fishing",
  "surf-spots": "Rippling Water", "yellow-flowers": "Yellow Flowers", "purple-flowers": "Purple Flowers",
  "red-flowers": "Red Flowers", "rough-terrain": "Rough Terrain", gift: "Gift", "gift-egg": "Egg",
  static: "Static", pokeflute: "Static", "squirt-bottle": "Static", "wailmer-pail": "Static",
  "devon-scope": "Static", seaweed: "Seaweed", "roaming-grass": "Roaming", "roaming-water": "Roaming",
  "feebas-tile-fishing": "Feebas Tile", "island-scan": "Island Scan", sos: "SOS",
  "sos-from-bubbling-spot": "SOS", "bubbling-spots": "Fishing Spot", "berry-trees": "Berry Tree",
  "npc-trade": "Trade", overworld: "Overworld", "overworld-water": "Surf", "overworld-flying": "Overworld",
  "overworld-special": "Rare Spawn", "overworld-flying-special": "Rare Spawn",
  "overworld-water-special": "Rare Spawn", horde: "Horde", "hidden-grotto": "Hidden Grotto",
  "honey-tree": "Honey Tree", "overworld-dirt": "Overworld", wanderer: "Wanderer",
  "wanderer-water": "Wanderer", "chase-water": "Wanderer", "dynamax-adventure": "Dynamax Adventure",
  "max-raid": "Max Raid", "trash-can-ambush": "Ambush", "rustling-bush-ambush": "Ambush",
  "ceiling-ambush": "Ambush", "ground-ambush": "Ambush", "sky-ambush": "Ambush",
  headbutt: "Headbutt", "headbutt-low": "Headbutt", "headbutt-normal": "Headbutt", "headbutt-high": "Headbutt",
};
// Distributions that need another game or an event disc aren't part of a run.
const events = /colosseum-bonus|pokemon-channel|pokemon-ranger|battle-revolution|new-york/;
const conditions = [
  [/^swarm-yes$/, "Swarm"],
  [/^radar-on$/, "Poké Radar"],
  [/^slot2-(?!none)/, "Dual-Slot Mode"],
  [/^radio-(?!off)/, "Radio"],
  [/^bug-catching-contest-yes$/, "Bug-Catching Contest"],
  [/^johto-safari-blocks-(?!inactive)/, "Safari Blocks"],
  [/^great-marsh-daily-slot-\d/, "Great Marsh Daily"],
  [/^backlot-mentioned$/, "Mr. Backlot"],
  [/^coins-/, "Game Corner"],
  [/^item-.*(fossil|amber)/, "Fossil"],
];
const title = (id) =>
  id.replace(/^(kanto|johto|hoenn|sinnoh|unova|kalos|alola|galar)-/, "").split("-").map((w) => (/^(of|the)$/.test(w) ? w : w[0].toUpperCase() + w.slice(1))).join(" ");
const index = (rows, key = "id") => new Map(rows.map((row) => [row[key], row]));
const [encounters, slots, areas, pokemon, versionRows, methodRows, valueRows, maps, names, locationRows] = await Promise.all(
  ["encounters", "encounter_slots", "location_areas", "pokemon", "versions", "encounter_methods",
   "encounter_condition_values", "encounter_condition_value_map", "location_names", "locations"].map(csv),
);
const by = { slots: index(slots), areas: index(areas), pokemon: index(pokemon), versions: index(versionRows), methods: index(methodRows), values: index(valueRows) };
const places = new Map(names.filter((n) => n.local_language_id === "9").map((n) => [n.location_id, n.name]));
// A few newer places have no English name yet, only an identifier.
for (const { id, identifier } of locationRows)
  if (!places.has(id)) places.set(id, title(identifier));
const when = new Map();
for (const { encounter_id: id, encounter_condition_value_id: value } of maps)
  when.set(id, [...(when.get(id) ?? []), by.values.get(value).identifier]);
const unmapped = new Set();
// PokeAPI lacks most of these for Omega Ruby and Alpha Sapphire. PKHeX has them all.
const hoenn = new Set(["Walk", "Surf", "Old Rod", "Good Rod", "Super Rod", "Rock Smash", "Horde"]);
for (const row of encounters) {
  const targets = versions[by.versions.get(row.version_id).identifier];
  if (!targets) continue;
  const source = by.methods.get(by.slots.get(row.encounter_slot_id).encounter_method_id).identifier;
  if (events.test(source)) continue;
  const flags = when.get(row.id) ?? [];
  let method = methods[source];
  if (!method) { unmapped.add(source); continue; }
  for (const [test, name] of conditions) if (flags.some((f) => test.test(f))) method = name;
  const mon = by.pokemon.get(row.pokemon_id);
  const region = mon.identifier.match(/-(alola|galar|hisui|paldea)\b/)?.[1];
  const name = species[mon.species_id - 1] + (region ? ` (${forms[region]})` : "");
  const place = places.get(by.areas.get(row.location_area_id).location_id)
    .replace(/^(Kanto|Johto|Hoenn|Sinnoh|Unova|Kalos|Alola|Galar) (?=Route|Victory|Safari)/, "")
    .replace(/^(Kanto (?=[A-Z])|(Hoenn|Alola) (?=Altering|Battle|Berry))/, "")
    .replace(/^Sea (?=Route)/, "")
    .replace(/^Royal Avenue$/, "Thrifty Megamart")
    .replace(/ \((Kanto|Johto|Hoenn|Sinnoh|Unova|Kalos|Alola|Galar)\)$/, "");
  if (place.startsWith("Unknown;")) continue; // Phone-call swarms without a real location
  if (/^(omega-ruby|alpha-sapphire)$/.test(targets[0]) && hoenn.has(method)) continue;
  if (targets[0] === "sun" && place === "New Mauville") continue; // Hoenn's Voltorb, filed under Sun
  // The Forces of Nature roam Unova but are filed under a base in Kalos.
  const home = /^(black|white)$/.test(targets[0]) && place === "Team Flare Secret HQ" ? "Unova (Roaming)" : place;
  for (const game of targets) add(game, home, method, name, +row.min_level, +row.max_level);
}
if (unmapped.size) throw Error("Unmapped methods: " + [...unmapped]);

// PKHeX
const text = async (path) => (await download(pkhex + path, path.split("/").at(-1))).toString();
async function binary(path, wide = 4) {
  const data = await download(pkhex + "Resources/legality/wild/" + path + ".pkl", path.split("/").at(-1) + ".pkl");
  const at = (i) => (wide === 4 ? data.readUInt32LE(4 + i * 4) : data.readUInt16LE(4 + i * 2));
  return Array.from({ length: data.readUInt16LE(2) }, (_, i) => data.subarray(at(i), at(i + 1)));
}
async function locationNames(game, folder) {
  const read = async (group) => {
    const file = `Resources/text/locations/${folder}/text_${game}_${group}_en.txt`;
    return (await text(file)).replace(/^\uFEFF/, "").split(/\r?\n/);
  };
  const [main, gifts] = await Promise.all([read("00000"), read("30000")]);
  return (id) => {
    const name = (id >= 30000 ? gifts[id - 30000] : main[id])?.trim();
    if (!name || name.startsWith("—")) throw Error(game + " location " + id);
    return name.replace(/^the (?=[A-Z])/, "").replace(/^a /, "A ");
  };
}
// Form numbers that name a region. Every other form is recorded as its species.
const alolan = [19, 20, 26, 27, 28, 37, 38, 50, 51, 53, 74, 75, 76, 88, 89, 103, 105];
const galarian = [77, 78, 79, 80, 83, 110, 122, 144, 145, 146, 199, 222, 263, 264, 554, 555, 562, 618];
const hisuian = [58, 59, 100, 101, 157, 211, 215, 503, 549, 570, 571, 628, 705, 706, 713, 724];
function named(number, form = 0) {
  const name = species[number - 1];
  if (!name) throw Error("Species " + number);
  let region;
  if (number === 52) region = [, "Alolan", "Galarian"][form];
  else if (number === 128) region = breeds[form - 1];
  else if (number === 194 && form === 1) region = "Paldean";
  else if ((number === 80 || number === 555) && form === 2) region = "Galarian";
  else if (form === 1)
    region = alolan.includes(number) ? "Alolan" : galarian.includes(number) ? "Galarian" : hisuian.includes(number) ? "Hisuian" : undefined;
  return region ? `${name} (${region})` : name;
}

// PokeAPI misses some swarms, surf spots and levels in Generations 4–7. PKHeX's
// tables fill them. Those tables don't say how a Pokémon appears in Alola, so
// the company it keeps separates surfing and fishing from land.
const rods = ["Old Rod", "Good Rod", "Super Rod"];
const tables = {
  4: ["Walk", "Surf", ...rods, "Rock Smash", "Headbutt", "Headbutt", "Bug-Catching Contest", , "Walk", "Surf", ...rods],
  5: ["Walk", "Walk", "Surf", "Super Rod", "Swarm"], // Hidden Grottoes have no location there
  6: ["Walk", "Walk", "Surf", ...rods, "Rock Smash", "Horde"],
};
const merged = [
  [4, "hgss", { heartgold: "hg", soulsilver: "ss" }],
  [5, "bw2", { black: "b", white: "w", "black-2": "b2", "white-2": "w2" }],
  [6, "xy", { x: "x", y: "y" }],
  [7, "sm", { sun: "sn", moon: "mn", "ultra-sun": "us", "ultra-moon": "um" }],
];
const key = (s) => s.normalize("NFD").replace(/[^A-Za-z0-9]/g, "").toLowerCase();
const alias = { "Mt. Silver Cave": "Mt. Silver" };
for (const [gen, label, codes] of merged) {
  const list = (await text(`Resources/text/locations/gen${gen}/text_${label}_00000_en.txt`)).replace(/^\uFEFF/, "").split(/\r?\n/);
  for (const [game, code] of Object.entries(codes)) {
    const areas = new Map(Object.keys(games[game]).map((area) => [key(area), area]));
    for (const data of await binary(`Gen${gen}/encounter_${code}`)) {
      const id = data.readUInt16LE(0);
      const type = data[2];
      if (id >= 30000 || (gen === 5 && type === 5)) continue; // Poké Pelago, Hidden Grottoes
      // One list names both pairs of Unova games, and the sequels built the PWT over Cold Storage.
      const label = /^(black|white)$/.test(game) && list[id]?.trim() === "PWT" ? "Cold Storage" : list[id]?.trim();
      if (!label) throw Error(`${game} location ${id}`);
      const area = areas.get(key(alias[label] ?? label)) ?? label;
      const found = [];
      const [start, size, low] = gen === 4 ? [6, 10, 4] : [4, 4, 2];
      for (let at = start; at < data.length; at += size) {
        const raw = data.readUInt16LE(at);
        const number = gen === 4 ? raw : raw & 0x7ff;
        const form = gen === 4 ? 0 : raw >> 11;
        if (number) found.push([named(number, gen === 7 ? form : 0), data[at + low], data[at + low + 1]]);
      }
      const has = (...list) => found.some(([name]) => list.includes(name));
      if (gen === 7 && found.every(([name]) => name === "Pikipek")) continue; // Unused filler tables
      const method = gen < 7 ? tables[gen][type]
        : type === 1 ? "SOS" : has("Magikarp") ? "Fishing Spot"
        : has("Tentacool", "Finneon", "Psyduck") ? "Surf" : "Walk";
      if (!method) throw Error(`${game} table ${type}`);
      const known = {};
      for (const slots of Object.values(games[game][area] ?? {}))
        for (const [name, levels] of Object.entries(slots)) for (const level of levels) (known[name] ??= new Set()).add(level);
      for (const [name, min, max] of found)
        for (let level = min; level <= max; level++) if (!known[name]?.has(level)) add(game, area, name === "Wimpod" ? "Static" : method, name, level);
    }
  }
}
// The disassembled Gold, Silver and Crystal ROMs settle these.
for (const [targets, area, method, name, levels] of JSON.parse(await readFile("tools/encounter-fixes.json", "utf8")))
  for (const game of targets) {
    delete games[game][area]?.[method]?.[name];
    for (const level of levels) add(game, area, method, name, level);
  }
// Red's table names these buildings and calls overworld grass Grass.
const red = JSON.parse(await readFile("data/games/red/encounters.json", "utf8"));
for (const game of ["blue", "green", "yellow"]) {
  const list = games[game];
  for (const [method, slots] of Object.entries(list["Saffron City"] ?? {}))
    for (const [name, levels] of Object.entries(slots))
      for (const level of levels) add(game, name === "Lapras" ? "Silph Co." : /^Hitmon/.test(name) ? "Fighting Dojo" : "Saffron City", method, name, level);
  for (const building of ["Silph Co.", "Fighting Dojo"])
    for (const name of Object.values(list[building] ?? {}).flatMap(Object.keys))
      for (const slots of Object.values(list["Saffron City"])) delete slots[name];
  for (const area in list)
    if (red[area]?.Grass && list[area].Walk)
      list[area] = Object.fromEntries(Object.entries(list[area]).map(([m, v]) => [m === "Walk" ? "Grass" : m, v]));
}

const oras = await locationNames("xy", "gen6");
const layout = [["Walk", 24], ["DexNav", 3], ["Surf", 5], ["Old Rod", 3], ["Good Rod", 3], ["Super Rod", 3]].flatMap(
  ([method, count]) => Array(count).fill(method),
);
for (const [game, code] of [["omega-ruby", "or"], ["alpha-sapphire", "as"]]) {
  for (const data of await binary("Gen6/encounter_" + code)) {
    const kind = { 6: "Rock Smash", 7: "Horde" }[data[2]];
    if (!kind && (data[2] || (data.length - 4) / 4 !== layout.length)) throw Error("Unread ORAS table");
    for (let at = 4, i = 0; at < data.length; at += 4, i++) {
      const id = data.readUInt16LE(at) & 0x7ff;
      if (id) add(game, oras(data.readUInt16LE(0)), kind ?? layout[i], named(id), data[at + 2], data[at + 3]);
    }
  }
}

const both = ["brilliant-diamond", "shining-pearl"];
const sinnoh = await locationNames("bdsp", "gen8b");
// PKHeX names each floor and lakefront separately, and spells one mountain out.
for (const [i, code] of ["bd", "sp"].entries()) {
  for (const data of await binary(`Gen8/encounter_${code}_underground`)) {
    const area = sinnoh(data.readUInt16LE(0));
    for (let at = 4; at < data.length; at += 4)
      add(both[i], area, "Grand Underground", named(data.readUInt16LE(at) & 0x3ff), data[at + 2], data[at + 3]);
  }
}
const wild = {}; // PKHeX's surface slots, used to check the wiki's levels
for (const [i, code] of ["bd", "sp"].entries()) {
  for (const data of await binary(`Gen8/encounter_${code}`)) {
    for (let at = 4; at < data.length; at += 4) {
      const key = both[i] + named(data.readUInt16LE(at) & 0x3ff);
      for (let level = data[at + 2]; level <= data[at + 3]; level++) (wild[key] ??= new Set()).add(level);
    }
  }
}

async function wikitext(category, file) {
  const cached = dir && join(dir, file);
  if (cached && existsSync(cached)) return JSON.parse(await readFile(cached, "utf8"));
  const query = async (values) => {
    const res = await fetch(wiki + new URLSearchParams({ action: "query", format: "json", formatversion: "2", ...values }));
    if (!res.ok) throw Error(category + " " + res.status);
    return (await res.json()).query;
  };
  const titles = (await query({ list: "categorymembers", cmtitle: "Category:" + category, cmlimit: "500", cmnamespace: "0" })).categorymembers.map((m) => m.title);
  const out = {};
  for (let i = 0; i < titles.length; i += 15) {
    const { pages } = await query({ prop: "revisions", rvprop: "content", rvslots: "main", titles: titles.slice(i, i + 15).join("|") });
    for (const page of pages) out[page.title] = page.revisions[0].slots.main.content;
  }
  if (cached) await writeFile(cached, JSON.stringify(out));
  return out;
}
const surface = {
  Grass: "Walk", Cave: "Walk", Building: "Walk", Surf: "Surf", "Fish Old": "Old Rod", "Fish Good": "Good Rod",
  "Fish Super": "Super Rod", Swarm: "Swarm", "Poké Radar": "Poké Radar", Backlot: "Mr. Backlot",
};
const odd = [];
for (const [title, source] of Object.entries(await wikitext("Brilliant Diamond and Shining Pearl locations", "bdsp.json"))) {
  const area = title.replace(/^Sinnoh (?=Route)/, "").replace(/ \(.*/, "").replace("Mount Coronet", "Mt. Coronet");
  if (/\[\[Grand Underground\]\]|Pokémon Hideaway/i.test(source) && /Cave$|Cavern$/.test(area)) continue;
  for (const t of templates(source.replace(/<!--[\s\S]*?-->/g, ""))) {
    if (!/^catch\/entrybdsp\|/i.test(t.template ?? "")) continue;
    const { pos } = params(t.template);
    const [number, , diamond, pearl, kind, range] = pos;
    const method = surface[plain(kind)] ?? (/^\d+F$/.test(plain(kind)) ? "Walk" : undefined);
    if (!method) continue; // Gifts, fossils and trades come from PKHeX below.
    const ranges = [...plain(range).matchAll(/(\d+)(?:\s*[-–]\s*(\d+))?/g)].map((m) => [Number(m[1]), Number(m[2] ?? m[1])]);
    if (!ranges.length) { odd.push([area, kind, range, pos[1]].join(" · ")); continue; }
    for (const [i, flag] of [diamond, pearl].entries()) {
      if (flag !== "yes") continue;
      const name = species[Number.parseInt(number) - 1];
      const known = wild[both[i] + name];
      if (ranges.some((r) => !r.every((n) => known?.has(n)))) odd.push([both[i], area, method, name, range].join(" · "));
      for (const [min, max] of ranges)
        for (let level = min; level <= max; level++)
          if (known?.has(level)) add(both[i], area, method, name, level);
    }
  }
}
console.log("Underground:", Object.keys(games["shining-pearl"]).filter((a) => games["shining-pearl"][a]["Grand Underground"]).join(", "));
if (odd.length) console.log("Wiki rows PKHeX doesn't confirm:\n" + odd.join("\n"));

// Gifts, fixed encounters and trades are C# object initialisers, one to a line.
const lines = async (file) => (await text("Legality/Encounters/Data/" + file)).split(/\r?\n/).filter((l) => /^\s*new\(/.test(l));
const field = (line, key) => { const m = line.match(new RegExp("\\b" + key + "\\s*=\\s*(\\d+)")); return m && Number(m[1]); };
for (const line of await lines("Gen8/Encounters8b.cs")) {
  const targets = /\((BDSP|BD\s*|\s*SP)\)/.exec(line)?.[1].trim();
  const trade = /TradeNames/.test(line);
  const [number, level, location, egg] = ["Species", "Level", "Location", "EggLocation"].map((k) => field(line, k));
  const method = trade ? "Trade" : egg ? "Egg" : /IsRoaming/.test(line) ? "Roaming" : level === 1 ? "Fossil" : /FixedBall/.test(line) ? "Gift" : "Static";
  const area = trade ? "In-game trade" : egg ? "Egg" : sinnoh(location).replace("Mount Coronet", "Mt. Coronet");
  for (const [i, code] of ["BD", "SP"].entries())
    if (trade || targets === "BDSP" || targets === code) add(both[i], area, method, named(number), level);
}

const hisui = await locationNames("la", "gen8a");
const spawns = ["Overworld", "Space-Time Distortion", "Shaking Tree or Ore", "Mass Outbreak", "Massive Mass Outbreak"];
for (const data of await binary("Gen8/encounter_la")) {
  const count = data[0];
  const start = (count + 2) & ~1;
  for (let i = 0; i < data[start + 1]; i++) {
    const at = start + 2 + i * 8;
    for (const id of data.subarray(1, 1 + count))
      add("legends-arceus", hisui(id), spawns[data[start]], named(data.readUInt16LE(at), data[at + 2]), data[at + 4], data[at + 5]);
  }
}
for (const line of await lines("Gen8/Encounters8a.cs")) {
  const [, number, form, level] = line.match(/new\((\d+),(\d+),(\d+)/).map(Number);
  add("legends-arceus", hisui(field(line, "Location")), /FixedBall/.test(line) ? "Gift" : "Static", named(number, form), level, field(line, "LevelMax") ?? level);
}

// Paldea's table is shared, so remove each version's exclusives.
const paldea = await locationNames("sv", "gen9");
const only = { scarlet: new Set(), violet: new Set() };
const flags = {};
for (const source of Object.values(await wikitext("Scarlet and Violet locations", "sv.json"))) {
  for (const [, body] of source.matchAll(/\{\{[Cc]atch\/entry9\|([^\n]*)/g)) {
    const { pos } = params("x|" + body);
    const form = /paldea/i.test(body.split("|")[0]) || /form=-?Paldea/i.test(body) ? 1 : 0;
    const key = named(Number.parseInt(pos[0]), form && Number.parseInt(pos[0]) === 194 ? 1 : 0);
    if (!["yes", "no"].includes(pos[2]) || !["yes", "no"].includes(pos[3])) continue;
    const seen = (flags[key] ??= [false, false]);
    seen[0] ||= pos[2] === "yes";
    seen[1] ||= pos[3] === "yes";
  }
}
for (const [name, [s, v]] of Object.entries(flags)) if (s !== v) only[s ? "scarlet" : "violet"].add(name);
console.log("Scarlet only:", [...only.scarlet].join(", "), "\nViolet only:", [...only.violet].join(", "));
for (const data of await binary("Gen9/encounter_wild_paldea")) {
  // Skip Pokémon that only wander in from a neighbouring area.
  if (data.length === 4 || (data[2] && data[2] !== data[0])) continue;
  const area = paldea(data[0]);
  for (let at = 4; at < data.length; at += 8) {
    const number = data.readUInt16LE(at);
    const name = named(number, data[at + 2]);
    const breed = number === 128 && data[at + 2];
    if (breed !== 3 && !only.violet.has(name)) add("scarlet", area, "Overworld", name, data[at + 4], data[at + 5]);
    if (breed !== 2 && !only.scarlet.has(name)) add("violet", area, "Overworld", name, data[at + 4], data[at + 5]);
  }
}
for (const line of await lines("Gen9/Encounters9.cs")) {
  const code = line.match(/\b(SV|SL|VL)\b/)?.[1];
  const trade = line.match(/TradeNames, \d+, SV, (\d+), (\d+)/);
  const number = trade ? Number(trade[1]) : field(line, "Species");
  if (!number) throw Error("Unread line: " + line);
  const level = trade ? Number(trade[2]) : field(line, "Level");
  const egg = field(line, "EggLocation");
  const area = trade ? "In-game trade" : egg ? "Egg" : paldea(field(line, "Location"));
  const method = trade ? "Trade" : egg ? "Egg" : /FixedBall/.test(line) ? "Gift" : "Static";
  for (const [game, own] of [["scarlet", "SL"], ["violet", "VL"]])
    if (code === "SV" || code === own) add(game, area, method, named(number, field(line, "Form") ?? 0), level);
}

const lumiose = await locationNames("za", "gen9a");
for (const [file, method] of [["za", "Overworld"], ["hyperspace_za", "Hyperspace"]])
  for (const data of await binary("Gen9/encounter_" + file, 2))
    for (let at = 4; at < data.length; at += 8)
      add("legends-za", lumiose(data.readUInt16LE(0)), method, named(data.readUInt16LE(at), data[at + 2]), data[at + 4], data[at + 5]);
let kind = "Gift";
for (const line of (await text("Legality/Encounters/Data/Gen9/Encounters9a.cs")).split(/\r?\n/)) {
  if (/EncounterStatic9a\[\]/.test(line)) kind = "Static";
  if (/EncounterTrade9a\[\]/.test(line)) kind = "Trade";
  const m = line.match(/^\s*new\((?:TradeNames, ?\d+, ?)?(\d+), ?(\d+), ?(\d+)/);
  if (!m) continue;
  const [, number, form, level] = m.map(Number);
  add("legends-za", kind === "Trade" ? "In-game trade" : lumiose(field(line, "Location")), /\(restoration_/.test(line) ? "Fossil" : kind, named(number, form), level);
}

// Orre's trainers carry its Shadow Pokémon. XD adds wild Pokémon at three Poké Spots.
// Each comment names the holder and place: "// Bayleef: Cipher Peon Verde @ Phenac City".
const orre = { "Shadow PKMN Lab": "Shadow Pokémon Lab", "Tower Colosseum": "Realgam Tower", "Phenac Stadium": "Phenac City", "Poké Spots": "Outskirt Stand" };
for (const [game, file] of [["colosseum", "Colo"], ["xd", "XD"]]) {
  for (const line of await lines(`Gen3/Encounters3${file}.cs`)) {
    if (/Japanese games only/.test(line)) continue; // e-Reader cards
    const place = line.match(/@ (.*?)\s*(?: --|\(|$)/)?.[1];
    const area = orre[place] ?? place;
    const level = field(line, "Level");
    if (level) add(game, area, "Shadow", named(field(line, "Species")), level);
    else if (/TrainerName|Duking|Hordel/.test(line)) {
      const [, number, traded] = line.match(/new\((\d+), (\d+)/).map(Number);
      add(game, game === "xd" ? area : "Pyrite Town", "Trade", named(number), traded);
    } else if (game === "xd" && /Rock|Oasis|Cave/.test(line)) {
      const [, ...slots] = line.match(/new\(([\d, ]+)\)/)[1].split(",").map(Number);
      for (let i = 0; i < 6; i += 2) add(game, line.match(/Rock|Oasis|Cave/)[0] + " Poké Spot", "Poké Spot", named(slots[i]), 10, slots[i + 1]);
    } else {
      const [, number, given] = line.match(/new\((\d+), (\d+)/).map(Number);
      // Colosseum starts with both of its Pokémon, so each has its own entry.
      add(game, game === "xd" && field(line, "Location") ? "Mt. Battle" : number === 197 ? "Second starter" : "Starter", "Gift", named(number), given);
    }
  }
}

// Starters lead each table, as in Red.
const starters = {
  "blue green firered leafgreen": "Bulbasaur Charmander Squirtle",
  "yellow lets-go-pikachu": "Pikachu",
  "lets-go-eevee": "Eevee",
  "gold silver crystal heartgold soulsilver": "Chikorita Cyndaquil Totodile",
  "ruby sapphire emerald omega-ruby alpha-sapphire": "Treecko Torchic Mudkip",
  "diamond pearl platinum brilliant-diamond shining-pearl": "Turtwig Chimchar Piplup",
  "black white black-2 white-2": "Snivy Tepig Oshawott",
  "x y": "Chespin Fennekin Froakie",
  "sun moon ultra-sun ultra-moon": "Rowlet Litten Popplio",
  "sword shield": "Grookey Scorbunny Sobble",
  "legends-arceus": "Rowlet Cyndaquil Oshawott",
  "scarlet violet": "Sprigatito Fuecoco Quaxly",
  "legends-za": "Chikorita Tepig Totodile",
  colosseum: "Espeon",
  xd: "Eevee",
};
for (const [keys, list] of Object.entries(starters)) {
  for (const game of keys.split(" ")) {
    const starter = {};
    for (const name of list.split(" ")) {
      const homes = Object.entries(games[game]).filter(([, kinds]) => ["Gift", "Static"].some((k) => kinds[k]?.[name]));
      const home = homes.find(([, kinds]) => ["Gift", "Static"].some((k) => [...(kinds[k]?.[name] ?? [])].includes(5))) ?? homes[0];
      if (!home) { console.log("No starter record:", game, name); starter[name] = [5]; continue; }
      const group = ["Gift", "Static"].find((k) => home[1][k]?.[name]);
      starter[name] = [...home[1][group][name]];
      delete home[1][group][name];
      if (!Object.keys(home[1][group]).length) delete home[1][group];
      if (!Object.keys(home[1]).length) delete games[game][home[0]];
    }
    games[game].Starter = { Starter: starter };
  }
}

// Pinwheel clause in Black and White. The games use one met location.
// https://bulbapedia.bulbagarden.net/wiki/Pinwheel_Forest#Pokémon_Black_and_White
for (const game of ["black", "white"]) {
  const forest = games[game]["Pinwheel Forest"];
  delete games[game]["Pinwheel Forest"];
  for (const [method, found] of Object.entries(forest)) {
    for (const [species, levels] of Object.entries(found)) {
      for (const level of levels) {
        const outside = ["Tympole", "Timburr", "Sawk", "Throh"].includes(species) ||
          (species === "Pidove" && (method === "Dark Grass" || level <= 13)) ||
          (species === "Audino" && level <= 15);
        if (outside) add(game, "Pinwheel Forest (Outside)", method, species, level);
        if (!outside || (species === "Audino" && level >= 14))
          add(game, "Pinwheel Forest (Inside)", method, species, level);
      }
    }
  }
}

for (const [game, list] of Object.entries(games)) {
  for (const [area, ways] of Object.entries(list)) {
    for (const way in ways) if (!Object.keys(ways[way]).length) delete ways[way];
    if (!Object.keys(ways).length) delete list[area];
  }
  const order = Object.keys(list).sort((a, b) => (b === "Starter") - (a === "Starter") || a.localeCompare(b, "en", { numeric: true }));
  await mkdir("data/games/" + game, { recursive: true });
  await writeFile(
    `data/games/${game}/encounters.json`,
    table(
      order.map((area) => [
        area,
        Object.fromEntries(
          Object.entries(list[area]).map(([method, found]) => [
            method,
            Object.fromEntries(Object.entries(found).map(([name, levels]) => [name, [...levels].sort((a, b) => a - b)])),
          ]),
        ),
      ]),
    ),
  );
}
console.log(Object.entries(games).map(([g, l]) => g + " " + Object.keys(l).length).join(", "));
