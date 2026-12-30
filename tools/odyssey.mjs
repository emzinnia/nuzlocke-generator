// Import factual Odyssey v4.1.1 tables. See docs/rom-hacks.md for sources.
// Usage: node tools/odyssey.mjs /path/to/extracted-docs /path/to/talrega/data.json [PKMN_save_editor.html]
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { packDex, writeTable } from "./hack-tables.mjs";

const [folder, talrega] = process.argv.slice(2);
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const docs = (name) => read(folder + "/" + name + ".json");
const sheets = docs("sheets");
const { species: dex, types, moves: attacks, abilities, splits } = read(talrega);
const meta = docs("meta");
assert.equal(meta.version, "v4.1.1");
const key = (s) => s.toLowerCase().replaceAll("♀", "f").replaceAll("♂", "m").replace(/[^0-9a-z]/g, "");
const title = (s) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\bOf\b/g, "of")
  .replace(/\bB(\d)f/g, "B$1F").replace(/'S\b/g, "'s").replace(/\bThe\b/g, "the");
const chart = Object.fromEntries(meta.types.map((name) => [name, Object.fromEntries(meta.types.map((defense) =>
  [defense, meta.type_chart[name][defense] ?? 1]))]));
for (const row of Object.values(types))
  for (const other of Object.values(types))
    assert.equal(chart[row.name][other.name], { 0: 1, 1: 0, 5: 0.5, 20: 2 }[row.matchup[other.ID]]);
const species = {}, numbers = {}, evolutions = {}, moves = {};
const itemNames = new Set(docs("items").items.map((row) => row.name.replace(/ (?:↑↑|\(Key Item\))$/, ""))
  .filter((name) => !/^TM\d| SHOP |^[-/]+$/.test(name)));
const names = new Map();
const moveName = (id) => attacks[id].name;
for (const { name, type, pp, accuracy, power, split } of Object.values(attacks)) {
  assert(!moves[name]);
  moves[name] = { type: types[type].name, pp, accuracy: accuracy === "/" ? 0 : accuracy, power, category: splits[split] };
}
const itemMethods = [null, null, null, "Moon Stone", "Fire Stone", "Thunderstone", "Leaf Stone", "Sun Stone",
  "Water Stone", "Link Stone", "Protector", "Black Augurite", "Electirizer", "Magmarizer", "Upgrade",
  "Shiny Stone", "Dusk Stone", "Dubious Disc", "Prism Scale", "Dawn Stone", "Reaper Cloth", "Icy Rock",
  "Musky Rock", "Yggdra Rock"];
function condition(method, n) {
  const value = itemMethods[method];
  if (value) {
    itemNames.add(value);
    return value;
  }
  const label = {
    1: "Level " + n, 2: "Level up with high friendship", 24: "Level " + n + " with Attack above Defense",
    25: "Level " + n + " with equal Attack and Defense", 26: "Level " + n + " with Attack below Defense",
    27: "Level " + n + " with an open party slot and a Poké Ball", 28: "Level " + n + " · 50% chance",
  }[method];
  assert(label, "Unknown evolution " + method);
  return label;
}
const nameOf = (row) => (row.key.startsWith("Nidoran-") ? row.name : row.key).replaceAll("’", "'");
const index = new Map(Object.values(sheets.Pokédex).filter(({ B }) => +B).map(({ B, C }) => [+B, C]));
assert.equal(index.size, 409);
for (const row of Object.values(dex).toSorted((a, b) => a.dexID - b.dexID)) {
  const name = nameOf(row);
  const printed = index.get(row.dexID);
  assert(printed && !species[name]);
  names.set(key(name), name);
  if (row.dexID !== 144) names.set(key(printed), name);
  numbers[name] = row.dexID;
  const [hp, atk, def, spe, spa, spd] = row.stats;
  species[name] = {
    types: row.type.map((id) => types[id].name),
    base: [hp, atk, def, spa, spd, spe],
    levels: row.levelupMoves.map(([id, level]) => [level, moveName(id)]),
    extra: [...row.tmMoves, ...row.tutorMoves, ...row.eggMoves].map(moveName),
    abilities: row.abilities.filter(([id]) => id).map(([id, i]) => abilities[id].names[i]),
  };
  if (row.evolutions?.length)
    evolutions[name] = row.evolutions.map(([method, n, to]) => [nameOf(dex[to]), condition(method, n)]);
}
assert.equal(Object.keys(species).length, 409);
assert.equal(Object.keys(moves).length, 443);
assert.equal(Object.keys(chart).length, 18);
// Two discrepancies between the companion dex and the 4.1.1 slot
// data. See docs/rom-hacks.md for the manual cross-checks.
species.Murkrow.base[4] = 42;
species.Probopass.abilities = ["Sturdy", "Levitate"];
const pack = async () => {
  const table = packDex({ species, moves, items: itemNames, numbers, evolutions, chart });
  if (process.argv[4]) {
    const { odyssey } = await import("./cfru-slots.mjs");
    odyssey(process.argv[4], table);
  }
  writeTable("hacks/odyssey", table);
};

// Read the encounter columns independently. Fishing can share a row with a
// different land method, and FOE moves below a species are not encounters.
const aliases = {
  grimeralola: "Grimer", mukalola: "Muk", voltorbhisui: "Voltorb", electrodehisui: "Electrode",
  sandyshock: "Sandy Shocks",
};
function resolve(raw) {
  const id = key(raw);
  const name = aliases[id] ?? names.get(id) ?? names.get("bb" + id.replace(/bb$/, ""));
  assert(species[name], "Unknown species " + raw);
  return name;
}
const encounters = {
  Starter: { Starter: { Plusle: [5], Minun: [5] } },
  "Starter partner": { Gift: { Plusle: [5], Minun: [5] } },
};
const rates = {};
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
function levels(raw) {
  // Excel autoformatted day-month ranges such as 2-4 as serial dates.
  if (+raw > 100) {
    const date = new Date((+raw - 25569) * 86400000);
    return range(date.getUTCDate(), date.getUTCMonth() + 1);
  }
  const [lo, hi = lo] = raw.split("-").map(Number);
  return range(lo, hi);
}
function add(area, method, raw, level, rate) {
  assert(area && method, "No area for " + raw);
  const name = resolve(raw);
  const table = (encounters[area] ??= {})[method] ??= {};
  const values = levels(level);
  assert(values.length && values[0] >= 1 && values.at(-1) <= 100, raw + " at " + level);
  table[name] = [...new Set([...(table[name] ?? []), ...values])].sort((a, b) => a - b);
  if (rate && +rate > 0) {
    const bySpecies = (rates[area] ??= {})[method] ??= {};
    bySpecies[name] = +((bySpecies[name] ?? 0) + Number(rate) * 100).toFixed(4);
  }
}
const areaName = (value) => title(value).replace(" - ", " · ");
const wild = sheets["Pokémon"];
const habitats = new Map();
let area;
// For the five sidequest trades, use the existing choose-a-level prompt.
// Their partners are documented in the Sidequests sheet and data/trades.json.
const missing = [];
for (const [num, row] of Object.entries(wild)) {
  if (row.A && Object.keys(row).length === 1 && !/^(GRASS|TALL GRASS|SAND|FISHING|FLOOR|EVENT|.* ROD)$/.test(row.A))
    area = areaName(row.A);
  for (const [a, b, c] of ["ABC", "EFG", "IJK"]) {
    if (!row[b]) continue;
    if (row[a] === "POKÉMON") {
      const label = wild[num - 1][a];
      habitats.set(a, label === "F.O.E." ? label : title(label));
      continue;
    }
    if (row[b] === "???") {
      assert.equal(row[c], "Trade - Sidequest");
      missing.push([area, row[a]]);
      add(area, "Trade", row[a], "1-100");
      continue;
    }
    const method = row[c] === "Sidequest" ? "Sidequest" : habitats.get(a);
    for (const raw of row[a].split("/")) add(area, method, raw, row[b], row[c]);
  }
}
assert.equal(missing.length, 5);
const post = sheets["Pokémon (Postgame)"];
for (const n of [5, 10])
  for (const [a, b] of ["BC", "FG", "JK"])
    if (post[n][a]) add(areaName(post[n - 3][a]), "Postgame", post[n][a], post[n][b]);
const naval = sheets["Naval Explorations"];
for (const [num, row] of Object.entries(naval)) {
  const start = Math.floor((num - 2) / 14) * 14 + 2;
  const label = naval[start].A.replace("Normal Encounters", "Before the First Stratum");
  for (const [a, b] of ["AB", "DE", "GH", "KL"]) {
    if (!row[b] || row[b] === "LEVEL") continue;
    const method = a === "G" || a === "K" ? naval[start].G.replace(" (Eastern side - ", " · ").replace(")", "") : label;
    add("Naval Exploration", method, row[a], row[b]);
  }
}
const wonder = sheets["Wonder Trade"];
for (const row of Object.values(wonder))
  for (const [a, b] of ["BC", "EF", "HI"])
    if (+row[b]) add("Wonder Trade", title(wonder[3][a]), row[a], row[b]);
const oddRates = [];
for (const [place, methods] of Object.entries(rates)) {
  for (const [method, values] of Object.entries(methods)) {
    const total = Object.values(values).reduce((a, b) => a + b, 0);
    if (Math.abs(100 - total) > 0.001) oddRates.push([place, method, total]);
  }
}
assert.deepEqual(oddRates, []);

const named = (rows) => new Map(rows.map((name) => [key(name), name]));
const moveNames = named(Object.keys(moves));
const abilityNames = named(Object.values(species).flatMap((x) => x.abilities));
const itemKeys = named([...itemNames]);
const spelling = {
  crabhamemer: "Crabhammer", hihorsepower: "High Horsepower", hijumpkick: "High Jump Kick",
  powerjem: "Power Gem", windattack: "Wing Attack",
};
const ignore = (s) => /^(\/|-|Random|None)$/i.test(s) ? "" : s ?? "";
function evs(value) {
  if (!ignore(value)) return "";
  if (value.includes("all stats")) return parseInt(value, 10);
  const spread = [0, 0, 0, 0, 0, 0];
  for (const part of value.split("/")) {
    const stat = ["hp", "atk", "def", "speed", "spatk", "spdef"].indexOf(key(part.replace("252", "")).replace("atksp", "spatk"));
    assert(stat !== -1 && parseInt(part, 10) === 252, value);
    spread[stat] = 252;
  }
  return spread.join("/");
}
const trainers = {}, sets = {};
const main = ["Olympia · Guild", "Ethan · Guild", "Brody · Abandoned Lab", "Karin", "Brody · Thieves Lair",
  "Rockey", "Dirg", "Zero", "Malna", "Manuela", "Ethan · Third Stratum", "Kozuki", "Olympia · Silva's Lab",
  "Cassian", "Aimée", "Brady", "Abyssal Aberration", "Olympia · Underground City", "Ethan · Underground City",
  "Mathilda", "Zinnia", "Lixin", "Kitt · Sixth Stratum", "Gutrune", "Kitt · Abyssal Palace", "Frey", "Visil", "Progenitor"];
const special = {};
const overrides = new Set();
function parties(tab, stride, count, label) {
  const rows = sheets[tab];
  const lord = stride === 16, ship = stride === 17;
  for (let i = 0; i < count; i++) {
    const start = 1 + i * stride;
    const at = (offset, col) => rows[start + offset]?.[col];
    const step = label(at(0, "A"), i);
    const party = [], details = [];
    assert(step && !trainers[step], step);
    for (const [a, b] of lord ? ["AB"] : ["AB", "CD", "EF", "GH", "IJ", "KL"]) {
      if (!at(2, a)) continue;
      const name = resolve(at(2, a));
      const level = Number(at(lord ? 3 : 4, b));
      const nature = ignore(at(lord ? 5 : 6, b));
      const raw = ignore(at(lord ? 6 : 7, b));
      const item = itemKeys.get(key(raw)) ?? raw;
      if (item) itemNames.add(item);
      const trait = ship ? "" : ignore(at(lord ? 8 : 11, a));
      const ability = abilityNames.get(key(trait)) ?? trait;
      const first = lord ? 10 : ship ? 11 : 13;
      const list = range(first, first + 3).map((n) => ignore(at(n, a))).filter(Boolean).map((s) => {
        const move = moveNames.get(key(s)) ?? spelling[key(s)];
        assert(Object.hasOwn(moves, move), name + " " + s);
        return move;
      });
      const efforts = lord ? "" : evs(at(9, a));
      assert(Number.isInteger(level) && level > 0 && level <= 100, step + " " + level);
      party.push([name, level]);
      details.push([list, ability, item, "", nature, "", efforts]);
      if (ability && !species[name].abilities.includes(ability)) overrides.add(name + " · " + ability);
    }
    assert(party.length > 0 && party.length <= 6);
    trainers[step] = [party];
    sets[step] = [details];
    if (lord || ship) special[step] = lord ? title(at(0, "A").split(" - ")[1]) : "Naval Exploration";
  }
}
parties("Bosses (Hard Mode)", 19, main.length, (_, i) => main[i]);
parties("Bosses (Hard Mode) - Postgame", 19, 9, (s, i) => i === 8 ? "Asher" : title(s.split(" - ")[0]) + " · Café");
parties("Sea Bosses", 17, 3, (s) => title(s.split(" - ")[0]));
parties("Lords of the sea", 16, 5, (s) => title(s.split(" - ")[0]));
// One opponent has an ability outside the player dex. Keep both sources distinct.
assert.deepEqual([...overrides], ["Gliscor · Hyper Cutter"]);
await pack();

// Normal and Picnic do not inherit Hard sets. The listed regional party
// substitutions are independent of the shared species and encounter tables.
// Where we only have a range for a Normal party, scout at its upper bound.
const normal = structuredClone(trainers);
const changes = [
  ["Manuela", "Venusaur", "Leafeon"], ["Aimée", "Togekiss", "Farigiraf"], ["Brady", "Weezing", "Muk"],
];
for (const [step, from, to] of changes) {
  const slot = normal[step][0].find((m) => m[0] === from);
  assert(slot && species[to]);
  slot[0] = to;
}
for (const [step, level] of Object.entries({
  "Brody · Abandoned Lab": 10, "Olympia · Silva's Lab": 40, Dirg: 32, Zero: 32, Malna: 32,
  "Abyssal Aberration": 58,
})) for (const member of normal[step][0]) member[1] = level;
normal.Karin = [[["Lileep", 16], ["Jigglypuff", 16], ["Illumise", 17], ["Volbeat", 17]]];
normal["Brody · Thieves Lair"] = [[["Grimer", 28], ["Mightyena", 28], ["Seviper", 28], ["Sneasel", 28]]];
normal.Rockey = [[["Skarmory", 30], ["Gligar", 30], ["Marshtomp", 30], ["Donphan", 30], ["Aerodactyl", 30]]];
// The sea bosses have one documented team. Other Normal parties use level-up
// moves, without assigning the Hard mode items, natures, abilities or EVs.
const plainSets = Object.fromEntries(Object.entries(normal).map(([step, [team]]) =>
  [step, special[step] ? sets[step] : [team.map(() => [[]])]]));
const locals = {
  "Abandoned Lab": ["Brody · Abandoned Lab"], "First Stratum · Emerald Grove": ["Karin"],
  "Desert of Golgonda": ["Rockey"], "Brigit Farm": ["Dirg", "Zero", "Malna"],
  "Third Stratum (Deepest Part)": ["Manuela", "Ethan · Third Stratum", "Kozuki"],
  "Fourth Stratum (5)": ["Cassian"], "Aqua Resort": ["Brady"], "Fifth Stratum · B4F": ["Mathilda"],
  "Mount Chimney": ["Zinnia"], "Seventh Stratum · B4F": ["Gutrune"],
};
for (const [step, area] of Object.entries(special)) (locals[area] ??= []).push(step);
const caps = Object.values(sheets["Level Caps"]).filter((row) => row.C?.startsWith("LV.")).map((row) => +row.C.slice(3));
assert.deepEqual(caps, [18, 30, 40, 50, 60, 65, 70, 75]);
const leaders = ["Karin", "Rockey", "Kozuki", "Aimée", "Mathilda", "Kitt · Sixth Stratum", "Gutrune", "Progenitor"];
for (const game of ["odyssey", "odyssey-hard", "odyssey-picnic"]) {
  const path = "games/" + game + "/";
  writeTable(path + "encounters", encounters);
  writeTable(path + "rates", rates);
  writeTable(path + "area-trainers", locals);
  const teams = game === "odyssey-hard" ? trainers : normal;
  writeTable(path + "trainers", teams);
  writeTable(path + "sets", game === "odyssey-hard" ? sets : plainSets);
  const limit = {};
  for (const [step, [team]] of Object.entries(teams)) {
    const at = leaders.indexOf(step);
    limit[step] = game === "odyssey-picnic" ? null : at < 0 ? Math.max(...team.map(([, n]) => n)) : caps[at];
  }
  writeTable(path + "caps", limit);
}
