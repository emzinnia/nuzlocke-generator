// Radical Red's data: node tools/radical-red.mjs <Radical-Red-Pokedex checkout>
// Writes both modes to data/games and what they share to data/hacks/radical-red.json.
// The source is a JavaScript object literal. It's read as text and never run.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { speciesTypes } from "../src/species-types.ts";
import { searchKey } from "../src/utils/pokemon.ts";

const text = readFileSync(process.argv[2] + "/data.js", "utf8");
const tokens = text.match(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`|-?\d+(?:\.\d+)?|[\w$]+|[{}[\]:,]|[^\s]/gs);
let at = tokens.indexOf("{");
const unquote = (t) => 
  t
    .slice(1, -1)
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/\\n/g, "\n")
    .replace(/\\(.)/g, "$1");
function value() {
  const t = tokens[at++];
  if (t === "{" || t === "[") {
    const out = t === "{" ? {} : [];
    const end = t === "{" ? "}" : "]";
    while (tokens[at] !== end) {
      if (t === "{") {
        const key = tokens[at++];
        assert.equal(tokens[at++], ":", "Expected a colon after " + key);
        out[/^['"`]/.test(key) ? unquote(key) : key] = value();
      } else out.push(value());
      if (tokens[at] === ",") at++;
      else assert.equal(tokens[at], end);
    }
    at++;
    return out;
  }
  if (/^['"`]/.test(t)) return unquote(t);
  if (t === "undefined" || t === "null") return null;
  assert(!Number.isNaN(Number(t)), "Unexpected " + t);
  return Number(t);
}
const dex = value();

const curly = (s) => s.replaceAll("'", "’").replace(/\bPokemon\b/g, "Pokémon").replace(/^Mt Ember/, "Mt. Ember");
const catalog = new Map(JSON.parse(readFileSync("data/core/pokemon.json", "utf8")).map((n) => [searchKey(n), n]));
const places = { Alola: "Alolan", Galar: "Galarian", Hisui: "Hisuian", "Paldea-Combat": "Paldean", "Paldea-Blaze": "Paldean-Blaze", "Paldea-Aqua": "Paldean-Aqua", Paldea: "Paldean", F: "Female" };
const battleOnly = /^(Mega|Primal|Ultra|Eternamax|Gmax)\b|-Mega$/;
// "Rotom-Heat" is Rotom in its Heat form. Megas keep their key, since they're only met in battle.
function identify({ name, key }) {
  const species = catalog.get(searchKey(name)) ?? name;
  const plain = searchKey(key) === searchKey(name) || !key.startsWith(name.slice(0, 3)) || key.length <= name.length;
  const suffix = plain || !key.toLowerCase().startsWith(name.toLowerCase() + "-") ? "" : key.slice(name.length + 1);
  const [region] = Object.entries(places).find(([k]) => suffix === k || suffix.startsWith(k + "-")) ?? [];
  const form = region ? places[region] + suffix.slice(region.length) : suffix;
  return { species, form: form.replaceAll(/-(?!Blaze|Aqua)/g, " "), suffix };
}
const ids = new Map(Object.values(dex.species).map((s) => [s.ID, { ...s, ...identify(s) }]));
const label = (id) => {
  const s = ids.get(id);
  assert(s, "Unknown Pokémon " + id);
  return s.species + (s.form ? ` (${s.form})` : "");
};
// The game shortens long names to fit its menus. These are the names players and the calculator use.
const full = {
  "Drain Kiss": "Draining Kiss", "Disarm Cry": "Disarming Voice", "Flower Guard": "Flower Shield", "Crafty Guard": "Crafty Shield",
  "Prism Laser": "Prismatic Laser", "Inferno Parade": "Infernal Parade", "Soupercell Slam": "Supercell Slam",
  "Neutralize Gas": "Neutralizing Gas", "Valiant Shield": "Dauntless Shield", Electromrphosis: "Electromorphosis",
  "Alchemic Power": "Power of Alchemy", "Wandering Soul": "Wandering Spirit",
  Aerodactlite: "Aerodactylite", Blastoisnite: "Blastoisinite", "Charzardite X": "Charizardite X", "Charzardite Y": "Charizardite Y",
  Duraludite: "Duraludonite", Houndoomnite: "Houndoominite", Kangaskanite: "Kangaskhanite", "Fight Memory": "Fighting Memory",
  "Rusty Sword": "Rusted Sword", "Rusty Shield": "Rusted Shield",
};
const named = (name) => full[name] ?? name;
const moveOf = (id) => dex.moves[id] && named(dex.moves[id].name.replaceAll("’", "'"));
const abilityOf = ([id, name], s) => {
  if (!id) return "";
  const text = named(dex.abilities[id].names[name] ?? dex.abilities[id].names[0]);
  return text === "As One" ? text + (s.key.includes("Shadow") ? " (Spectrier)" : " (Glastrier)") : text;
};
// One stone serves both of Applin's evolutions.
const itemOf = (id, s) => {
  const name = named(dex.items[id].name);
  return name === "Applite" && s ? (s.name === "Flapple" ? "Flapplite" : "Appletunite") : name;
};

// The cartridge uses internal IDs, including gaps and alternate forms.
// Build the optional save lookup separately from the two gameplay tables.
if (process.argv[3] === "--save-table") {
  const { radicalRed } = await import("./cfru-slots.mjs");
  radicalRed(process.argv[4], process.argv[5], { dex, ids, moveOf, abilityOf, itemOf, battleOnly });
  process.exit(0);
}

// Learnsets, abilities and types, by the same names the encounters use.
const before = new Map();
for (const s of ids.values()) for (const [how, , to] of s.evolutions ?? []) if (how < 250 && to !== s.ID && !before.has(to)) before.set(to, s.ID);
function known(s, seen = new Set()) {
  if (!s || seen.has(s.ID)) return [];
  seen.add(s.ID);
  return [
    ...(s.levelupMoves ?? []).map(([m]) => m),
    ...(s.eggMoves ?? []),
    ...(s.tmMoves ?? []).map((i) => dex.tmMoves[i]),
    ...(s.tutorMoves ?? []).map((i) => dex.tutorMoves[i]),
    ...known(ids.get(before.get(s.ID)), seen),
  ];
}
const moves = [...new Set([...ids.values()].flatMap((s) => known(s).map(moveOf)))].filter((n) => n && n !== "None").sort();
const index = new Map(moves.map((name, i) => [name, i]));
const species = {};
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
for (const s of ids.values()) {
  if (battleOnly.test(s.suffix) || Object.hasOwn(species, label(s.ID))) continue;
  const types = [...new Set(s.type.map((t) => dex.types[t].name))];
  const usual = speciesTypes(s.species, 9, s.form || undefined);
  const level = (s.levelupMoves ?? []).flatMap(([m, l]) => (index.has(moveOf(m)) ? [l, index.get(moveOf(m))] : []));
  const all = [...new Set(known(s).map((m) => index.get(moveOf(m))))].filter((m) => m !== undefined).sort((a, b) => a - b);
  species[label(s.ID)] = [
    level.join(" "),
    // Gaps between sorted numbers are short, and there are a lot of them.
    all.map((m, i) => m - (all[i - 1] ?? 0)).join(" "),
    [...new Set((s.abilities ?? []).map((a) => abilityOf(a, s)).filter(Boolean))],
    ...(same([...types].sort(), [...usual].sort()) ? [] : [types]),
  ];
}
// A Pokémon only listed by form, such as Aegislash, starts as its first one.
for (const key of Object.keys(species)) {
  const [, plain] = key.match(/^(.+) \((.+)\)$/) ?? [];
  if (plain) species[plain] ??= species[key];
}
const items = [...new Set(Object.values(dex.items).flatMap((i) => (i.name === "Applite" ? ["Appletunite", "Flapplite"] : named(i.name))))].filter((n) => n && !/^\?|^None$/.test(n)).sort();
mkdirSync("data/hacks", { recursive: true });
const row = ([k, v]) => "    " + JSON.stringify(k) + ": " + JSON.stringify(v);
writeFileSync(
  "data/hacks/radical-red.json",
  `{\n  "moves": ${JSON.stringify(moves)},\n  "details": ${JSON.stringify(
    moves.map((name) => {
      const m = Object.values(dex.moves).find((m) => moveOf(m.ID) === name);
      return [dex.types[m.type]?.name ?? "???", m.pp, m.accuracy];
    }),
  )},\n  "items": ${JSON.stringify(items)},\n  "species": {\n${Object.entries(species).map(row).join(",\n")}\n  }\n}\n`,
);

// Rooms and floors belong to the place they're in, which is one encounter area.
const towns = "Pallet Town|Viridian City|Viridian Forest Heart|Viridian Forest|Pewter City|Mt. Moon|Cerulean City|Cerulean Cave|Vermilion City|Diglett's Cave|S.S. Anne|Rock Tunnel|Lavender Town|Pokemon Tower|Celadon City|Rocket Hideout|Saffron City|Silph Co.|Fuchsia City|Safari Zone|Power Plant|Seafoam Islands|Cinnabar Island|Pokemon Mansion|Victory Road|Indigo Plateau|Pokemon League|Underground Path|One Island|Mt Ember|Two Island|Cape Brink|Three Isle Port|Three Isle Path|Three Island".split("|");
const areaOf = (name) => curly(name.match(/^Route \d+/)?.[0] ?? towns.find((t) => name.startsWith(t)) ?? name);
const methods = { "wild-day": "Day", "wild-night": "Night", "wild-surf": "Surf", "wild-oldRod": "Old Rod", "wild-goodRod": "Good Rod", "wild-superRod": "Super Rod", "wild-smash": "Rock Smash", "fixed-gift": "Gift", "fixed-overworld": "Static", "fixed-trade": "Trade", "fixed-roaming": "Roaming" };
const anyLevel = Array.from({ length: 100 }, (_, i) => i + 1);
const encounters = { Starter: { Starter: {} } };
for (const area of dex.areas) {
  const name = areaOf(area.name);
  for (const [key, method] of Object.entries(methods))
    for (const list of Object.values(area[key] ?? {}))
      for (const entry of list) {
        const [id, min, max] = [entry].flat();
        if (area.name === "Pallet Town Oak's Lab" && key === "fixed-gift") {
          encounters.Starter.Starter[label(id)] = [5];
          continue;
        }
        // The source has no level for gifts, trades and stationary Pokémon.
        const found = (((encounters[name] ??= {})[method] ??= {})[label(id)] ??= []);
        for (const level of min ? anyLevel.slice(min - 1, max) : anyLevel) if (!found.includes(level)) found.push(level);
        found.sort((a, b) => a - b);
      }
}

const rival = (...list) => Object.fromEntries(["Squirtle", "Bulbasaur", "Charmander"].map((s, i) => ["Blue’s " + s, list[i]]));
const teams = (...list) => Object.fromEntries(list.map((id, i) => ["Team " + (i + 1), id]));
// Leaders, rivals and bosses, by the number each has in the game. Archer and Ariana's partner
// battles list the opponents only.
const fights = {
  "Blue · Oak’s Lab": rival(326, 327, 328), "Blue · Route 22": rival(329, 330, 331), "Brendan · Viridian Forest": 44, Falkner: 45, Brock: 414,
  "Archer · Mt. Moon": 46,
  "Blue · Cerulean City": rival(332, 333, 334), Bugsy: 47, Whitney: 49, "Brendan · S.S. Anne": 50, Misty: 415,
  Morty: 52, Chuck: 317, "Lt. Surge": 416, "Bugsy · Rematch": 8, Erika: 417, "Giovanni · Rocket Hideout": 348,
  "Ghost · Pokémon Tower": 2001, "Blue · Silph Co.": rival(432, 433, 434), "Archer · Silph Co.": 53, "Ariana · Silph Co.": 54, "Giovanni · Silph Co.": 349, Sabrina: 420,
  "Misty · Rematch": 48, "Lt. Surge · Rematch": 51, "Brock · Rematch": 56, "Erika · Rematch": 65, "Brendan · Fuchsia City": 57, Koga: 418,
  Pryce: teams(58, 59, 60), Jasmine: teams(62, 63, 64), "May · Cinnabar Island": 61, Blaine: 419,
  "Archer · Cerulean Cave": 67, "Ariana · Cerulean Cave": 68, "Giovanni · Cerulean Cave": 69, Clair: 74,
  "Blue · Route 22 Rematch": rival(435, 436, 437), "Brendan · Route 23": 26,
  Lorelei: teams(77, 78), Bruno: teams(80, 81), Agatha: teams(83, 84), Lance: teams(86, 87), Champion: rival(438, 439, 440),
  "Professor Oak": teams(200, 210), "Morty · Postgame": 28, "Falkner · Postgame": 43, "Misty · Postgame": 32, "Clair · Postgame": 38, "Pryce · Postgame": 79,
  "Bugsy · Postgame": 75, "Whitney · Postgame": 76, "Ariana · Mt. Ember": 41, "Archer · Mt. Ember": 42, Red: 3,
};
const stages = Object.values(dex.caps);
// Levels from 101 follow the strongest Pokémon in the player's party, so they're set for a
// party at the level cap.
// Hidden Power takes its type from the IVs, as it did before Gen VIII.
const hidden = ["Fighting", "Flying", "Poison", "Ground", "Rock", "Bug", "Ghost", "Steel", "Fire", "Water", "Grass", "Electric", "Psychic", "Ice", "Dragon", "Dark"];
const learned = (mon) => (id) => {
  const name = moveOf(id);
  if (name !== "Hidden Power") return name;
  return name + " " + hidden[Math.floor((mon.IVs.reduce((sum, iv, i) => sum + (iv % 2) * 2 ** i, 0) * 15) / 63)];
};
const relative = Object.fromEntries(Object.entries(dex.scaledLevels).map(([k, v]) => [k, v]));
const story = new Map(Object.entries(fights).flatMap(([step, ids]) =>
  (typeof ids === "number" ? [ids] : Object.values(ids)).map((id) => [id, step])));
const atLevel = (level, cap) => {
  const value = level <= 100 ? level : cap + relative[level];
  assert(value >= 1 && value <= 100, level);
  return value;
};
const opponent = (name) => name.replaceAll("PkMnManiac", "Poké Maniac").replaceAll("PkMn", "Pokémon")
  .replace(/^Swimmer[MF] /, "Swimmer ").replace(/^Pokemaniac /, "Poké Maniac ");
const mega = (s, item) => (s.evolutions ?? []).find(([how, needs, to]) => how >= 250 && needs === item && battleOnly.test(ids.get(to)?.suffix));
for (const [m, mode] of ["normal", "hardcore"].entries()) {
  const trainers = {},
    sets = {},
    caps = {};
  for (const [name, found] of Object.entries(fights)) {
    const party = (id) => {
      const t = dex.trainers[id];
      assert(t, name + " " + id);
      const cap = stages[t.cap].cap[m];
      caps[name] = cap;
      return t[mode].map((mon) => {
        const s = ids.get(mon.species);
        const level = atLevel(mon.level, cap);
        const item = mon.item ? itemOf(mon.item, s) : "";
        const to = mega(s, mon.item);
        const slots = s.abilities.map((a) => abilityOf(a, s));
        // Abilities are listed as they're numbered: the hidden one, then the usual ones.
        const ability = slots[mon.ability] || slots[1];
        const spread = (list, usual) => (list.every((v) => v === usual) ? "" : list.every((v) => v === list[0]) ? list[0] : list.join("/"));
        const set = [mon.moves.map(learned(mon)).filter((n) => n && n !== "None"), ability, item, to ? ids.get(to[2]).key : battleOnly.test(s.suffix) ? s.key : "",
          dex.natures[mon.nature], spread(mon.IVs, 31), spread(mon.EVs, 0)];
        while (set.at(-1) === "") set.pop();
        return { entry: [battleOnly.test(s.suffix) ? s.species : label(mon.species), level], set };
      });
    };
    let options = typeof found === "number" ? { "": party(found) } : Object.fromEntries(Object.entries(found).map(([k, id]) => [k, party(id)]));
    // Copies of one team, kept apart in the game for its own reasons, are one fight.
    const [first, ...others] = Object.values(options).map((p) => JSON.stringify(p));
    if (others.every((p) => p === first)) options = { "": JSON.parse(first) };
    const pick = (part) => (options[""] ? [options[""].map((x) => x[part])] : Object.fromEntries(Object.entries(options).map(([k, p]) => [k, p.map((x) => x[part])])));
    trainers[name] = pick("entry");
    sets[name] = pick("set");
  }
  // Several rooms and stages can share one stop. Refer to a guided fight by
  // its existing key, so its starter variants stay together.
  const byArea = {};
  for (const area of dex.areas) {
    const place = areaOf(area.name);
    if (!encounters[place]) continue;
    for (const id of Object.values(area.trainers ?? {}).flat()) {
      const rows = byArea[place] ??= [];
      const step = story.get(id);
      if (step) {
        if (step.startsWith("Ghost · ")) continue;
        if (!rows.includes(step)) rows.push(step);
        continue;
      }
      const t = dex.trainers[id];
      const cap = stages[t.cap].cap[m];
      const team = t[mode].map(({ species, level }) => {
        const mon = ids.get(species);
        return [battleOnly.test(mon.suffix) ? mon.species : label(species), atLevel(level, cap)];
      });
      rows.push([opponent(t.name), team]);
    }
  }
  const dir = "data/games/radical-red" + (m ? "-hardcore" : "");
  mkdirSync(dir, { recursive: true });
  const save = (file, data) => writeFileSync(`${dir}/${file}.json`, "{\n" + Object.entries(data).map(([k, v]) => "  " + JSON.stringify(k) + ": " + JSON.stringify(v)).join(",\n") + "\n}\n");
  save("trainers", trainers);
  save("area-trainers", byArea);
  save("sets", sets);
  save("encounters", encounters);
  save("caps", caps);
}

console.log(Object.keys(species).length, "species,", moves.length, "moves,", items.length, "items");
