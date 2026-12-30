// Read only the documented text sections of a ZX log. No settings, seed,
// diagnostics, file name or raw lines are part of a game definition.
// This module is also delivered as standalone JavaScript by the HTTP API.
export const randomizerFormat = Object.freeze({
  tool: "Universal Pokémon Randomizer ZX", version: "4.6.1", maxBytes: 4194304,
  games: Object.freeze(["ruby", "sapphire", "emerald", "firered", "leafgreen"]),
});
const titles = { ruby: "Ruby", sapphire: "Sapphire", emerald: "Emerald", firered: "FireRed", leafgreen: "LeafGreen" };
const fields = new Map([
  ["Pokemon Base Stats & Types", "traits"], ["Randomized Evolutions", "evolutions"],
  ["Wild Pokemon", "encounters"], ["Trainers Pokemon", "trainers"], ["Pokemon Movesets", "movesets"],
  ["Custom Starters", "starters"], ["Random Starters", "starters"], ["Random 2-Evolution Starters", "starters"],
]);
const key = s => s.normalize("NFD").toLowerCase().replaceAll("♀", "f").replaceAll("♂", "m").replace(/[^a-z0-9]/g, "");
const title = s => s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[ -])([a-z])/g, (_, sep, c) => sep + c.toUpperCase()) : s;
function check(ok, message) {
  if (!ok) throw Error(message);
}
function clean(text, label, max = 32) {
  const name = text.trim().replace(/ +/g, " ");
  check(name && name.length <= max && !/[\p{Cc}\p{Cs}\p{Cf}<>\\|]|:\/\/|\.\.\//u.test(name), "Check the " + label + " in the log.");
  return title(name);
}
function integer(input, label, max = 100) {
  const n = Number(input);
  check(/^\d+$/.test(input) && Number.isInteger(n) && n > 0 && n <= max, "Check " + label + " in the log.");
  return n;
}

function sections(input) {
  check(typeof input === "string" && input.length && input.length <= randomizerFormat.maxBytes &&
    new TextEncoder().encode(input).length <= randomizerFormat.maxBytes, "Choose a ZX text log up to 4 MiB.");
  const rows = input.replace(/^\uFEFF/, "").split(/\r\n?|\n/);
  check(rows.length <= 100000 && !rows.some(r => r.length > 8192 || r.includes("\0")), "Choose a plain text log.");
  const parts = new Map();
  let active, version, base;
  for (const raw of rows) {
    const line = raw.trim();
    const header = line.match(/^Randomizer Version:\s*(.*)$/);
    if (header) {
      check(!version && !base && header[1] === randomizerFormat.version, "Choose a single Universal Pokémon Randomizer ZX 4.6.1 log.");
      version = header[1];
      continue;
    }
    if (!version) continue;
    const end = line.match(/^Randomization of (.+) completed\.$/);
    if (end) {
      check(!base, "Choose one randomizer log at a time.");
      const game = end[1].match(/^(?:Pok[eé]mon )?(Ruby|Sapphire|Emerald|Fire ?Red|Leaf ?Green) \((?:U|E|U\/E)\)(?: 1\.[012])?$/i);
      check(game, "Choose a log from English Ruby, Sapphire, Emerald, FireRed or LeafGreen.");
      base = key(game[1]);
      continue;
    }
    if (base) continue;
    const section = line.match(/^--([^-].*?)--$/);
    if (section) {
      const name = fields.get(section[1]);
      if (name) {
        check(!parts.has(name), "Repeated " + name + " section. Choose one log.");
        active = [];
        parts.set(name, active);
      } else active = undefined;
      continue;
    }
    if (!line || !active) continue;
    if (/^-{5,}$|: unchanged\.?$/i.test(line)) active = undefined;
    else active.push(line);
  }
  check(version && base, "Choose a complete ZX 4.6.1 log, including its version and game name.");
  check(parts.size, "No supported changes were found. Check the settings in the randomizer.");
  return { base, version, parts };
}

// Pick battles by number. Names alone can refer to several different teams.
function trainers(lines = []) {
  const groups = new Map();
  let current;
  for (const line of lines) {
    if (!line.startsWith("#")) {
      // Keep an incomplete slot attached to its team. If selected it must
      // fail validation, never make a partial team look complete.
      if (current) current.rows.push(line);
      continue;
    }
    const match = line.match(/^#(\d+)\s*(?:\((.*?)\))?(?:@[0-9A-F]+)?(?:\s*-\s*(.*))?$/i);
    check(match, "Check the trainer numbers and names in the log.");
    const id = integer(match[1], "trainer number", 65535);
    check(!groups.has(id), "Repeated trainer #" + id + ".");
    check(groups.size < 4096, "Too many trainers for a Gen III log.");
    const name = clean(match[2]?.split(" => ").at(-1) || "Trainer", "trainer name", 48);
    current = { id, name, rows: match[3] ? match[3].split(/,\s+/) : [] };
    groups.set(id, current);
  }
  return groups;
}
export function scanRandomizerLog(text) {
  const { base, version, parts } = sections(text);
  const counts = {};
  for (const [section, pattern] of [
    ["traits", /^\d+\s*\|/], ["evolutions", / -> /], ["movesets", /^\d+ /],
    ["encounters", /^Set #/], ["starters", /^Set starter /],
  ]) counts[section] = parts.get(section)?.filter(line => pattern.test(line)).length ?? 0;
  const teams = [...trainers(parts.get("trainers")).values()].map(({ id, name, rows }) => ({ id, name, size: rows.length }));
  check(counts.traits || counts.evolutions || counts.movesets || counts.encounters || teams.length,
    "Choose a log with wild encounters, trainer teams or Pokédex changes.");
  return { base, version, counts, trainers: teams };
}

function namesFor(dictionary) {
  const index = list => new Map(list.map(s => [key(s), s]));
  check(["species", "moves", "abilities"].every(k => Array.isArray(dictionary?.[k])), "Pass the ROM reader dictionary from the catalog.");
  const species = index(dictionary.species.slice(0, 386));
  const abilities = index(dictionary.abilities);
  const moves = index(dictionary.moves);
  return {
    species(text) {
      const name = clean(text, "Pokémon name");
      const match = species.get(key(name));
      check(match, "Unknown Gen III Pokémon “" + name + "”. Check the log or skip this section.");
      return match;
    },
    ability(text) {
      const name = clean(text, "ability");
      return abilities.get(key(name)) ?? name;
    },
    move(text) {
      const name = clean(text, "move");
      const match = moves.get(key(name));
      check(match, "Unknown move “" + name + "”. Check the log or skip this section.");
      return match;
    },
  };
}

function traits(lines, row, names) {
  const seen = new Set();
  for (const line of lines) {
    if (!/^\d+\s*\|/.test(line)) continue;
    const columns = line.split("|").map(c => c.trim());
    check(columns.length === 12, "Check the Gen III stats and ability columns.");
    const mon = row(columns[1]);
    check(!seen.has(mon.name), "Repeated stats for " + mon.name + ".");
    seen.add(mon.name);
    mon.types = columns[2].split("/").map(type => clean(type, "type"));
    const [hp, atk, def, spa, spd, spe] = columns.slice(3, 9).map(value => integer(value, mon.name + " stats", 255));
    mon.baseStats = { hp, atk, def, spa, spd, spe };
    mon.abilities = [...new Set(columns.slice(9, 11).filter(s => s && !/^-+$/.test(s)).map(names.ability))];
  }
  check(seen.size, "No Pokémon stats were found in the selected section.");
}

function evolutions(lines, row, names) {
  const seen = new Set();
  for (const line of lines) {
    if (!line.includes("->")) continue;
    const [from, to] = line.split(/\s+->\s+/);
    check(to, "Check the evolution targets in the log.");
    const mon = row(from);
    check(!seen.has(mon.name), "Repeated evolution for " + mon.name + ".");
    seen.add(mon.name);
    mon.evolutions = to.split(/, | and /).map(e => ({ species: names.species(e) }));
  }
  check(seen.size, "No randomized evolution targets were found.");
}

function movesets(lines, row, names) {
  let mon, found = 0;
  for (const line of lines) {
    const header = line.match(/^\d+\s+(.+?) (?:-> .+|\(no evolution\))$/);
    if (header) {
      mon = row(header[1]);
      check(!mon.levelMoves, "Repeated moveset for " + mon.name + ".");
      mon.levelMoves = [];
      continue;
    }
    check(!/^invalid move/i.test(line), "The log lists an invalid move. Skip the level moves or choose a different log.");
    if (!/^Level /.test(line)) continue;
    const match = line.match(/^Level (\d+)\s*:\s*(.+)$/);
    check(mon && match, "Check the level moves in the log.");
    mon.levelMoves.push({ level: integer(match[1], "move level"), move: names.move(match[2]) });
    found++;
  }
  check(found, "No level moves were found.");
}

function team(group, names) {
  const label = "Trainer #" + group.id;
  check(group.rows.length >= 1 && group.rows.length <= 6, label + " needs a party of one to six.");
  return group.rows.map(line => {
    const entry = line.match(/^([^@]+?)(?:@(.+?))? Lv(\d+)(?:, Ability: (.*?) -(?: (.*))?)?$/);
    check(entry, "Check the party for " + label + ".");
    const mon = { species: names.species(entry[1]), level: integer(entry[3], label + " level") };
    if (entry[2]) mon.item = clean(entry[2], "held item");
    if (entry[4] && !/^-+$/.test(entry[4])) mon.ability = names.ability(entry[4]);
    if (entry[5]) {
      mon.moves = [...new Set(entry[5].split(/,\s+/).map(names.move))];
      check(mon.moves.length <= 4, "Check the moves for " + label + ".");
    }
    return mon;
  });
}

// The set's rate is not the chance of encountering each species. Union the
// actual slot levels for repeat species, keeping distinct tables separate.
function encounters(lines, names) {
  const areas = new Map(), seen = new Set();
  let current;
  for (const line of lines) {
    if (line.startsWith("Set #")) {
      const header = line.match(/^Set #(\d+) - (.+) (Grass\/Cave|Surfing|Rock Smash|Fishing) \(rate=-?\d+\)$/);
      check(header, "Check the names and methods in the wild encounter section.");
      const id = integer(header[1], "encounter set number", 65535);
      check(!seen.has(id), "Repeated encounter set #" + id + ".");
      seen.add(id);
      const name = clean(header[2], "map name", 80);
      const code = key(name);
      if (!areas.has(code)) {
        check(areas.size < 768, "Too many areas in this log. Skip wild encounters to use the other sections.");
        areas.set(code, { area: name, sets: [] });
      }
      const { sets } = areas.get(code);
      const method = header[3];
      current = { id, method: sets.some(s => s.method === method) ? method + " · Set " + id : method, mons: new Map() };
      sets.push(current);
    } else {
      check(current, "Missing a wild encounter set number.");
      const entry = line.match(/^(.+?) Lv(?:s (\d+)-(\d+)|(\d+))\s*HP /);
      check(entry, "Check the rows in encounter set #" + current.id + ".");
      const species = names.species(entry[1]);
      const lo = integer(entry[2] ?? entry[4], "minimum level");
      const hi = integer(entry[3] ?? entry[4], "maximum level");
      check(lo <= hi, "Check the level range in set #" + current.id + ".");
      if (!current.mons.has(species)) current.mons.set(species, new Set());
      const levels = current.mons.get(species);
      for (let n = lo; n <= hi; n++) levels.add(n);
    }
  }
  check(areas.size, "No wild encounter sets were found.");
  return [...areas.values()].map(({ area, sets }) => ({
    area, encounters: sets.flatMap(({ id, method, mons }) => {
      check(mons.size, "Missing Pokémon in encounter set #" + id + ".");
      return [...mons].map(([species, values]) => ({ method, species, levels: [...values].sort((a, b) => a - b) }));
    }),
  }));
}

function starters(base, lines, names, warnings) {
  let species;
  if (lines) {
    species = lines.filter(line => line.startsWith("Set starter ")).map((line, i) => {
      const match = line.match(/^Set starter (\d+) to (.+)$/);
      check(match && Number(match[1]) === i + 1, "Check the order of the starters in the log.");
      return names.species(match[2]);
    });
    check(species.length === 3, "Expected three choices in the starter section.");
  } else {
    species = ["firered", "leafgreen"].includes(base)
      ? ["Bulbasaur", "Charmander", "Squirtle"] : ["Treecko", "Torchic", "Mudkip"];
    warnings.push("No starter changes listed. Check the base game’s starters and their levels.");
  }
  return [...new Set(species)].map(species => ({ species, level: 5 }));
}

export function readRandomizerLog(text, dictionary, options = {}) {
  const switches = ["traits", "movesets", "evolutions", "encounters"];
  check(options && typeof options === "object" && !Array.isArray(options) &&
    [null, Object.prototype].includes(Object.getPrototypeOf(options)) &&
    Object.keys(options).every(k => k === "trainers" || switches.includes(k) && typeof options[k] === "boolean"),
    "Choose which log sections to include.");
  const ids = options.trainers === undefined ? [] : options.trainers;
  check(Array.isArray(ids) && ids.length <= 768 && Object.keys(ids).length === ids.length &&
    ids.every(id => Number.isInteger(id) && id > 0) &&
    new Set(ids).size === ids.length, "Choose distinct trainer numbers.");
  const { base, version, parts } = sections(text);
  const names = namesFor(dictionary);
  const warnings = [], entries = new Map();
  function row(text) {
    const name = names.species(text);
    if (!entries.has(name)) entries.set(name, { name });
    return entries.get(name);
  }
  const include = name => options[name] !== false && parts.has(name);
  if (include("traits")) traits(parts.get("traits"), row, names);
  if (include("movesets")) {
    movesets(parts.get("movesets"), row, names);
    warnings.push("Only level moves are included. Check TMs, egg moves and move effects separately.");
  }
  if (include("evolutions")) {
    evolutions(parts.get("evolutions"), row, names);
    warnings.push("Evolution targets are listed without requirements. Check the methods in the game.");
  }
  const steps = include("encounters") ? encounters(parts.get("encounters"), names) : [];
  if (steps.length) warnings.push("Areas follow log order. A set’s rate gives no species odds. Check floors, rods and route order.");
  if (ids.length) {
    const groups = trainers(parts.get("trainers"));
    for (const id of ids) {
      const group = groups.get(id);
      check(group, "Trainer #" + id + " is missing from the log.");
      steps.push({ trainer: group.name + " #" + id, team: team(group, names), cap: null });
    }
    warnings.push("Selected battles follow the areas. Set the battle order, doubles, badges and caps in Edit game.");
  }
  check(entries.size || steps.length, "Choose a log section or at least one trainer for the game file.");
  check(steps.length <= 768, "Select fewer trainers or skip wild encounters. A game file can hold 768 steps.");
  const definition = {
    format: "nuzlocke.game", schema: entries.size ? 2 : 1, base, id: base + "-randomized",
    name: titles[base] + " randomized", version: "1.0",
    starters: steps.length ? starters(base, parts.get("starters"), names, warnings) : [], steps,
    ...(entries.size && { dex: { mode: "extend", species: [...entries.values()] } }),
  };
  if (!steps.length) warnings.push("Pokédex only. Add a starter and route in Edit game to use the timeline.");
  check(new TextEncoder().encode(JSON.stringify(definition)).length <= 1048576, "Select fewer sections to fit a 1 MiB game file.");
  return { base, version, warnings, definition };
}
