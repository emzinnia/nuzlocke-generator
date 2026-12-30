// node tools/renegade-platinum.mjs /path/to/documentation
// See docs/rom-hacks.md for the pinned plain-text references. Read facts only.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { Generations } from "@smogon/calc";
import { searchKey } from "../src/utils/pokemon.ts";
import { moveID } from "../src/move-catalog.ts";
import { gameAbilities, gameItems, gameLearnsets } from "../src/compatibility.ts";
import { nextSpecies } from "../src/evolutions.ts";
import national from "../data/core/pokemon.json" with { type: "json" };
import stock from "../data/generated/learnsets.json" with { type: "json" };
import { packDex, writeTable } from "./hack-tables.mjs";

const read = (name) => readFileSync(join(process.argv[2], name + ".txt"), "utf8").replace(/\r/g, "");
const names = national.slice(0, 493);
const lookup = new Map(names.map((name) => [searchKey(name), name]));
const num = (n) => names[Number(n) - 1];
function pokemon(raw) {
  const name = lookup.get(searchKey(raw));
  assert(name, "Unknown Pokémon " + raw);
  return name;
}
const gen = Generations.get(7);
const changes = read("Move Changes");
const replaced = new Map(Array.from(changes.matchAll(/^([\w -]+?) {3,}([\w -]+)$/gm),
  ([, from, to]) => [from.trim(), to.trim()]).filter(([name]) => name !== "Old Move" && !name.startsWith("-")));
assert.equal(replaced.size, 11);
const moveSlots = Object.fromEntries(Object.entries(stock.moves).filter(([id]) => +id <= 467)
  .map(([id, [name]]) => [id, replaced.get(name) ?? name]));
const moves = {};
const moveLookup = new Map();
for (const name of Object.values(moveSlots)) {
  const info = gen.moves.get(moveID(name));
  const [id, [, pp, accuracy]] = Object.entries(stock.moves).find(([, [n]]) => n === name);
  const row = { type: info.type, pp, accuracy, power: info.basePower, category: info.category ?? "Status" };
  for (const [index, group, pp, accuracy] of stock.changes) {
    if (index !== +id || group <= 18) continue;
    row.pp = pp || row.pp;
    row.accuracy = accuracy || row.accuracy;
  }
  moves[name] = row;
  moveLookup.set(moveID(name), name);
}
for (const block of changes.split("Move Modifications")[1].split("\n\n").slice(1)) {
  const [name, ...lines] = block.trim().split("\n");
  if (!name) continue;
  assert(moves[name], "Unknown move " + name);
  for (const line of lines) {
    const [, key, value] = line.match(/^(Power|PP|Accuracy|Type): .+ >> (\w+)/) ?? [];
    if (key) moves[name][key.toLowerCase()] = key === "Type" ? value : +value;
  }
}
function move(name) {
  name = name.trim();
  const value = moveLookup.get(moveID(replaced.get(name) ?? name));
  assert(value, "Unknown move " + name);
  return value;
}
const tmChanges = new Map([...read("Item Changes").matchAll(/^- TM\d+: (.+) >> (.+)$/gm)]
  .map(([, before, after]) => [before, after]));
const evolutionFacts = read("Evolution Changes");
const evolutions = {};
for (const name of names) {
  const options = (nextSpecies[name] ?? []).filter((n) => names.includes(n));
  if (options.length) evolutions[name] = options.map((n) => [n]);
}
for (const [, from, to, method] of evolutionFacts.matchAll(/^- (.+?): Now .+? into (\S+) (.+)\.$/gm)) {
  const option = evolutions[pokemon(from)]?.find(([name]) => name === pokemon(to));
  assert(option, from + " to " + to);
  option[1] = method.replace(/^at Level /, "Level ").replace(/^(by using an? |with the )/, "Use ")
    .replace("when happy regardless of the time", "High friendship");
}
const baseMoves = gameLearnsets("platinum");
const baseAbilities = gameAbilities(4);
const items = [...gameItems("platinum"), "Ice Stone", "Prism Scale"];
const dex = read("Pokemon Changes").split(/^\d{3} - .+\n=+\n/m).slice(1);
assert.equal(dex.length, 493);
const fields = (text) => text.split(/ *\/ */).filter((v) => v && v !== "None");
const forms = [...baseMoves.keys()].filter((name) => name.includes("(")).concat("Giratina (Origin)");
const species = {};
const slots = {};
const game = "renegade-platinum";
const classic = game + "-classic";
for (const version of [game, classic]) {
  for (const key of [...names, ...forms]) {
    const [, name, form] = key.match(/^(.+?)(?: \((.+)\))?$/);
    const n = names.indexOf(name);
    const data = dex[n];
    const normal = { Deoxys: "Normal", Wormadam: "Plant", Shaymin: "Land" }[name] ?? "Regular";
    const record = gen.species.get(searchKey(name) + (form ?? "").toLowerCase());
    assert(record, key);
    const { hp, atk, def, spa, spd, spe } = record.baseStats;
    const r = {
      base: [hp, atk, def, spa, spd, spe],
      abilities: baseAbilities.get(key) ?? baseAbilities.get(name) ?? [],
      types: record.types, levels: [],
    };
    for (const [, prop, variant, mode, value] of data.matchAll(/^(Ability|Base Stats|Type)(?: \((\w+) Forme\))?(?: \((Complete|Classic)\))?[:;]?\nOld +[^\n]+\nNew +(.+)$/gm)) {
      if (mode && mode !== (version === classic ? "Classic" : "Complete")) continue;
      if (variant && variant !== (form ?? normal)) continue;
      if (prop === "Base Stats") r.base = value.match(/\d+/g).slice(0, 6).map(Number);
      else if (prop === "Type") r.types = fields(value);
      else r.abilities = fields(value);
    }
    for (const [, variant, rows] of data.matchAll(/^Level Up(?: \((\w+) Forme\))?:?\n([^\n]+(?:\n[^\n]+)*)/gm)) {
      if (variant && variant !== (form ?? normal)) continue;
      for (const [, level, technique] of rows.matchAll(/^(\d+) *- *([^(]+?)(?: *\(.+)?$/gm))
        r.levels.push([+level, move(technique)]);
    }
    assert(r.levels.length, key + " has no level moves");
    const extra = new Set();
    // Platinum's pooled machine, tutor and egg compatibility is a starting
    // point. Drop level-only candidates replaced by the new schedule.
    const reference = stock.sets[stock.groups[9][searchKey(key)] ?? stock.groups[9][searchKey(name)]] ?? [];
    const previous = new Set(reference.filter((_, i) => i % 2).map((id) => stock.moves[id][0]));
    for (const technique of baseMoves.get(key) ?? baseMoves.get(name)) {
      if (tmChanges.has(technique)) extra.add(move(tmChanges.get(technique)));
      else if (!previous.has(technique) && !replaced.has(technique)) extra.add(move(technique));
    }
    for (const [line, technique] of data.matchAll(/^Now compatible with (?:[TH]M\d+, )?(.+?)(?: from the Move Tutor)?\..*$/gm)) {
      if (version === classic && line.includes("Complete only")) continue;
      extra.add(move(technique));
    }
    r.extra = [...extra];
    species[key] = r;
  }
  const table = packDex({ moves, items, species, evolutions, chart: 6, moveSlots });
  slots[version] = table.species;
  writeTable("hacks/" + version, table);
  console.log(version, Object.keys(species).length, "species and forms,", table.moves.length, "moves");
}

const encounters = { Starter: { Starter: { Turtwig: [5], Chimchar: [5], Piplup: [5] } } };
const rates = {};
function encounter(area, method, name, levels, percent) {
  const table = ((encounters[area] ??= {})[method] ??= {});
  table[name] = [...new Set([...(table[name] ?? []), ...levels])].sort((a, b) => a - b);
  if (percent) {
    const row = ((rates[area] ??= {})[method] ??= {});
    row[name] = (row[name] ?? 0) + percent;
  }
}
const range = (a, b = a) => Array.from({ length: b - a + 1 }, (_, i) => Number(a) + i);
const wild = read("Wild Pokemon");
const rods = { "Old Rod": [10], "Good Rod": [25], "Super Rod": [50] };
let wildRows = 0;
for (const [, location, ranges, rows] of wild.matchAll(/^(.+)\n(?:Wild )?Levels?: (.+)\n=+\n([^\n]+(?:\n[^\n]+)*)/gm)) {
  const [area, section] = location.split(" ~ ");
  const sectionName = area !== "Turnback Cave" ? section : ranges.startsWith("65") ? "Postgame" : "Before the League";
  const bounds = Object.fromEntries([...ranges.matchAll(/(\d+)(?: *- *(\d+))? \(([^)]+)\)/g)]
    .map(([, a, b, method]) => [method, range(a, b)]));
  if (!ranges.includes("(")) bounds.Walking = range(...ranges.split(" - "));
  for (const row of rows.split("\n")) {
    const [method, list] = row.split(/ {2,}/);
    if (list === "-") continue;
    const levels = rods[method] ?? bounds[method] ?? bounds.Walking;
    assert(levels?.length, location + " " + row);
    const label = [method, sectionName].filter(Boolean).join(" · ");
    for (const slot of list.split(", ")) {
      const [, species, percent] = slot.match(/^(.+) \((\d+)%\)$/);
      encounter(area, label, pokemon(species), levels, Number(percent));
    }
    wildRows++;
  }
}
assert.equal(wildRows, 498);
// Four fishing tables have inconsistent totals. Permit the listed catches,
// but don't normalize a typo to plausible-looking percentages. The Poké
// Radar percentages are additional slots, not complete encounter tables.
const omitted = [];
for (const [area, methods] of Object.entries(rates)) {
  for (const [label, row] of Object.entries(methods)) {
    if (label.startsWith("Poké Radar") || Object.values(row).reduce((n, v) => n + v, 0) === 100) continue;
    omitted.push([area, label]);
    delete methods[label];
  }
}
assert.deepEqual(omitted, ["Route 203", "Route 230"].flatMap((area) => ["Good Rod", "Super Rod"].map((rod) => [area, rod])));
const events = read("Special Events");
for (const [, heading, location, level] of events.matchAll(/^(.+)\n---\nLocation: (.+)\nLevel: (.+)$/gm)) {
  if (location === "N/A") continue;
  const egg = heading.includes("Egg") || heading.includes("Manaphy");
  const ids = [...heading.matchAll(/#(\d+)/g)].map(([, n]) => +n);
  const offers = ids.length ? ids.map(num) : events.match(/^  (Pichu, .+)$/m)[1].split(", ").map(pokemon);
  const method = egg ? "Egg" : ids[0] === 138 ? "Fossil" : events.indexOf(heading) < events.indexOf("#94 Gengar") ? "Gift" : "Static";
  const area = location.replace(/ \(.+?\)$/, "").replace(" Pokémon Center", "")
    .replace("Jubilife City Trainer School", "Trainers’ School").replace("Eterna Galactic Building", "Team Galactic Eterna Building");
  for (const place of area.split(" / "))
    for (const species of offers) encounter(place, method, species, [egg ? 1 : +level]);
}
const trades = [];
for (const [, area, give, take] of read("Trade Changes").matchAll(/^(.+)\n---\nYou will be asked for a (.+) in exchange for a (?:\(German\) )?(\w+)\./gm)) {
  trades.push([area, pokemon(take), pokemon(give)]);
  encounter(area, "Trade", pokemon(take), range(1, 100));
}
assert.equal(trades.length, 4);
console.log(Object.keys(encounters).length, "encounter areas.", wildRows, "wild tables.");
for (const version of [game, classic]) {
  writeTable("games/" + version + "/encounters", encounters);
  writeTable("games/" + version + "/rates", rates);
}

// The document prints every ordinary party, then the move sets of featured
// opponents. A single expanded set may cover several starter combinations.
const text = read("Trainer Pokemon").replace("Leader Bryon", "Leader Byron").replace(/\n\nBlaziken \(Lv\. 63\)/, "\n\nArcade Star Dahlia\nBlaziken (Lv. 63)");
const details = [];
for (const [, name, lines] of text.matchAll(/^(.+)\n((?:[^\n]+ \(Lv\..+\n)+)/gm)) {
  assert(!name.includes("Lv."), name);
  const members = lines.trim().split("\n").map((s) => {
    const [lead, nature, ability, attacks] = s.replaceAll(" (!)", "").split(/ *\/ */);
    const [, species, level, iv, item] = lead.match(/^(.+) \(Lv\. (\d+)(?:, (\d+) IV)?\) @ (.+)$/);
    const moves = attacks.split(",").map(move);
    const form = species === "Rotom" ? moves.includes("Overheat") ? "Rotom-Heat" : "Rotom-Wash" : "";
    const set = [moves, ability, item === "None" ? "" : item, form, nature === "?" ? "" : nature];
    if (iv) set.push(+iv);
    while (set.at(-1) === "") set.pop();
    return { species: pokemon(species), level: +level, set };
  });
  details.push({ name: name.replace(/^\(R\d\) /, ""), members, uses: 0 });
}
const local = {}, trainers = {}, gear = {};
const anchors = {
  "Hearthome City": "Route 208", "Snowpoint City": "Acuity Lakefront",
  "Seven Stars Restaurant": "Valor Lakefront", "Pal Park": "Route 221",
  "Galactic HQ": "Veilstone City", "Battleground": "Route 225", "Fight Area": "Route 225",
  "Pokémon Center": "Jubilife City",
};
const families = [["Turtwig", "Grotle", "Torterra"], ["Chimchar", "Monferno", "Infernape"], ["Piplup", "Prinplup", "Empoleon"]];
const playerStarter = (name, party) => {
  const i = families.findIndex((line) => line.includes(party.at(-1)[0]));
  assert(i >= 0, name + ": " + party.at(-1)[0]);
  return families[(i + (name === "Barry" ? 2 : 1)) % 3][0];
};
const locations = text.split(/^(.+)\n---\n/m);
let total = 0;
for (let i = 1; i < locations.length; i += 2) {
  const [place, section] = locations[i].split(" ~ ");
  const location = ({
    "Trainer School": "Trainers’ School", "Oreburgh Gate": "Oreburgh Gate", "Oreburgh Mine": "Oreburgh Mine",
    "Team Galactic Building": "Team Galactic Eterna Building",
  })[section] ?? place;
  const anchor = anchors[location] ?? location;
  assert(encounters[anchor], location);
  const rows = local[anchor] ??= [];
  const groups = new Map();
  for (const [, label, entries] of locations[i + 1].matchAll(/^(.+?) {2,}(.+ Lv\. \d+)\s*$/gm)) {
    const name = label.trim().replace(/ ?\(!\)| ?\*$/g, "");
    const party = entries.split(", ").map((s) => {
      const [, species, level] = s.match(/^(.+?) Lv\. (\d+)$/);
      return [pokemon(species), +level];
    });
    total++;
    const group = groups.get(name) ?? [];
    group.push(party);
    groups.set(name, group);
  }
  for (const [name, parties] of groups) {
    const who = name.replace(/^(PKMN Trainer|Leader|Elite Four|Galactic Boss|Commander|Champion|Castle Valet|Arcade Star) /, "")
      .replace(/^Wake$/, "Crasher Wake");
    const rival = ["Dawn", "Lucas", "Barry"].includes(who);
    const league = section === "Round 1" || section === "Round 2";
    const key = league ? who + (section === "Round 2" ? " · Rematch" : "") :
      name.startsWith("Leader ") || ["Mira", "Steven", "Cheryl", "Riley", "Marley", "Darach", "Dahlia", "Buck"].includes(who) ? who :
      who + " · " + location;
    const choices = [];
    for (const party of parties) {
      const start = rival ? playerStarter(who, party) : undefined;
      const set = details.find((r) => r.name === name && (!r.uses || rival) &&
        party.every(([species, level]) => r.members.some((m) => m.species === species && m.level === level)));
      if (!set && !(rival && !["Fight Area", "Battleground"].includes(location))) {
        const label = anchor === location ? name : name + " · " + location;
        rows.push(start ? [label, party, start] : [label, party]);
        continue;
      }
      if (set) set.uses++;
      const left = [...(set?.members ?? [])];
      const items = party.map(([species]) => {
        const index = left.findIndex((m) => m.species === species);
        return index < 0 ? [[]] : left.splice(index, 1)[0].set;
      });
      choices.push([start, party, items]);
    }
    if (!choices.length) continue;
    assert.equal(choices.length, parties.length, key);
    const named = choices.length > 1 && (league || rival);
    const register = (step, team, sets) => {
      assert(!trainers[step], step);
      trainers[step] = team;
      gear[step] = sets;
      rows.push(step);
    };
    if (named) {
      const options = (j) => Object.fromEntries(choices.map((r, i) => [r[0] ?? "Team " + (i + 1), r[j]]));
      register(key, options(1), options(2));
    } else {
      for (const [index, [, team, items]] of choices.entries())
        register(key + (choices.length > 1 ? " · " + (index + 1) : ""), [team], [items]);
    }
  }
}
console.log(total, "trainer parties,", Object.keys(trainers).length, "guided fights");
for (const { name, members, uses } of details) if (!uses) console.log("Unused", name, members.map((m) => m.species + " " + m.level).join(", "));
assert.equal(total, 782);
assert(details.every((row) => row.uses));
for (const version of [game, classic]) {
  const path = "games/" + version + "/";
  writeTable(path + "trainers", trainers);
  writeTable(path + "area-trainers", local);
  const sets = structuredClone(gear);
  // The author documents opponents as using slot one. Retain an explicitly
  // listed ability when possible. The alternate edition can lack it entirely.
  for (const [step, teams] of Object.entries(trainers))
    for (const [key, party] of Object.entries(teams))
      party.forEach(([name], i) => {
        const set = sets[step][key][i];
        const abilities = slots[version][name][2];
        if (set[1] && !abilities.includes(set[1])) set[1] = abilities[0];
      });
  writeTable(path + "sets", sets);
}
