import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Generations } from "@smogon/calc";
import { games, hackOf } from "../src/games.ts";
import { tradesFor } from "../src/trades.ts";
import { searchKey } from "../src/utils/pokemon.ts";

const read = path => JSON.parse(readFileSync(`data/${path}.json`, "utf8"));
const types = read("battle/types");
const matchups = read("battle/matchups");
const species = read("core/species");
const natures = new Set(read("core/natures").filter((nature) => nature !== "None"));
const red = read("games/red/battle-data");
const dex = Generations.get(9).species;
const genders = { M: "Male", F: "Female", N: "Genderless" };
const fixedGenders = {};
for (const name of read("core/pokemon")) {
  assert(Object.hasOwn(species, name), `Missing species: ${name}`);
  for (const type of species[name].types) assert(types.includes(type), `${name}: ${type}`);
  // The calculator lists some female forms separately, with a male base (e.g. Indeedee).
  const entry = dex.get(searchKey(name));
  if (entry?.gender && !entry.otherFormes?.some(form => dex.get(searchKey(form))?.gender !== entry.gender))
    fixedGenders[name] = genders[entry.gender];
}
writeFileSync("data/generated/fixed-genders.json", JSON.stringify(fixedGenders, null, 2) + "\n");
function checkMember(name, level) {
  assert(Object.hasOwn(red.species, name), `Unknown Red species: ${name}`);
  assert(Number.isInteger(level) && level >= 1 && level <= 100, `${name}: ${level}`);
}
for (const parties of Object.values(read("games/red/trainers"))) {
  for (const party of parties) for (const member of party) checkMember(...member);
}
for (const area of Object.values(read("games/red/encounters"))) {
  for (const method of Object.values(area)) {
    for (const [name, levels] of Object.entries(method)) {
      for (const level of levels) checkMember(name, level);
    }
  }
}

// Every built-in game has both files.
const regional = /^(.+) \((Alolan|Galarian|Hisuian|Paldean|Paldean-Blaze|Paldean-Aqua)\)$/;
const hacks = {};
for (const game of Object.keys(games)) if (hackOf(game)) hacks[hackOf(game).id] ??= read("hacks/" + hackOf(game).id);
function checkSpecies(game, name) {
  // A hack lists its own Pokémon and forms.
  const known = hackOf(game) ? hacks[hackOf(game).id].species : species;
  assert(Object.hasOwn(known, hackOf(game) ? name : (name.match(regional)?.[1] ?? name)), `${game}: unknown species ${name}`);
}
function checkEntry(game, name, level, max = 100) {
  checkSpecies(game, name);
  assert(Number.isInteger(level) && level >= 1 && level <= max, `${game}: ${name} ${level}`);
}
for (const group of read("trades")) {
  for (const game of group.games) assert(Object.hasOwn(games, game), `Unknown trade game: ${game}`);
}
const localTrainers = read("generated/fight-areas");
for (const game of Object.keys(localTrainers)) assert(Object.hasOwn(games, game), `Unknown fight game: ${game}`);
const ordinary = {};
for (const [titles, byArea] of Object.entries(read("generated/area-trainers"))) {
  for (const game of titles.split(" ")) {
    assert(Object.hasOwn(games, game) && !hackOf(game), `Unknown area trainer game: ${game}`);
    const table = ordinary[game] ??= {};
    for (const [area, rows] of Object.entries(byArea)) {
      assert(!Object.hasOwn(table, area), `${game}: duplicate trainers at ${area}`);
      table[area] = rows;
    }
  }
}
for (const game of Object.keys(games)) {
  const trainers = Object.entries(read(`games/${game}/trainers`));
  assert(trainers.length, `${game}: no trainers`);
  for (const [name, fights] of trainers) {
    // A fight that depends on the player's starter is keyed by that starter.
    if (!Array.isArray(fights) && !hackOf(game)) for (const starter of Object.keys(fights)) checkEntry(game, starter, 5);
    const parties = Object.values(fights);
    assert(parties.length, `${game}: ${name} has no parties`);
    for (const party of parties) {
      assert(party.length >= 1 && party.length <= 6, `${game}: ${name} has ${party.length} members`);
      // Mega Dimension's Hyperspace fights go past level 100.
      for (const [name, level] of party) checkEntry(game, name, level, game === "legends-za" ? 200 : 100);
    }
  }
  const areas = read(`games/${game}/encounters`);
  assert(areas.Starter, `${game}: no starter`);
  const local = hackOf(game) ? read(`games/${game}/area-trainers`) : localTrainers[game];
  for (const [area, rows] of [...Object.entries(local), ...Object.entries(ordinary[game] ?? {})]) {
    assert(Object.hasOwn(areas, area) && rows.length, `${game}: invalid trainer list for ${area}`);
    for (const row of rows) {
      if (typeof row === "string") {
        assert(trainers.some(([step]) => step === row), `${game}: unknown fight ${row}`);
        continue;
      }
      const [name, party, starter] = row;
      assert(name && name.trim() === name && name.length <= 60 && !/[{}|[\]<>]|&\w+;/.test(name), `${game}: invalid trainer ${name}`);
      assert(party.length >= 1 && party.length <= 6, `${game}: ${name} at ${area} has ${party.length} members`);
      for (const [species, level] of party) checkEntry(game, species, level);
      if (starter !== undefined) assert(Object.hasOwn(areas.Starter.Starter, starter), `${game}: unknown starter ${starter}`);
    }
  }
  const trades = tradesFor(game);
  for (const [area, offers] of Object.entries(trades)) {
    assert(areas[area]?.Trade, `${game}: no trades at ${area}`);
    for (const request of Object.values(offers)) {
      if ("kind" in request) assert(["gift", "any", "league-club"].includes(request.kind), `${game}: ${area} trade kind`);
      else {
        assert(request.give.length && [undefined, "female", "purified"].includes(request.condition), `${game}: ${area} trade request`);
        for (const name of request.give) checkSpecies(game, name);
      }
    }
  }
  for (const [area, methods] of Object.entries(areas)) {
    assert.deepEqual(Object.keys(trades[area] ?? {}).sort(), Object.keys(methods.Trade ?? {}).sort(), `${game}: ${area} trade offers`);
    assert(Object.keys(methods).length, `${game}: ${area} is empty`);
    for (const [method, found] of Object.entries(methods)) {
      assert(Object.keys(found).length, `${game}: ${area} ${method} is empty`);
      for (const [name, levels] of Object.entries(found)) {
        assert(levels.length && levels.every((v, i) => !i || v > levels[i - 1]), `${game}: ${area} ${name} levels`);
        for (const level of levels) checkEntry(game, name, level);
      }
    }
  }
}

// What each trainer's Pokémon knows and holds, in the same order as its party. Loaded with the
// battle code, so the timeline alone stays small. Red's sets are in battle.ts.
const gear = {};
for (const game of Object.keys(games)) {
  if (!existsSync(`data/games/${game}/sets.json`)) continue;
  const trainers = read(`games/${game}/trainers`);
  const sets = read(`games/${game}/sets`);
  assert.deepEqual(Object.keys(sets), Object.keys(trainers), `${game}: sets don't match its trainers`);
  for (const [name, fight] of Object.entries(trainers))
    for (const [key, party] of Object.entries(fight)) {
      assert.equal(sets[name][key]?.length, party.length, `${game}: ${name} ${key} sets`);
      for (const [moves] of sets[name][key]) assert(moves.length <= 4, `${game}: ${name} moves`);
    }
  // As in journeys.json, a fight with one party holds it directly.
  gear[game] = Object.fromEntries(Object.entries(sets).map(([name, fight]) => [name, Array.isArray(fight) ? fight[0] : fight]));
  // IVs from the games' own data, where it's known. They take the same place a hack's do.
  if (!existsSync(`data/games/${game}/ivs.json`)) continue;
  const ivs = read(`games/${game}/ivs`);
  for (const [name, fight] of Object.entries(ivs))
    for (const [key, row] of Object.entries(fight)) {
      if (!row) continue;
      const party = sets[name]?.[key];
      assert.equal(row.length, party?.length, `${game}: ${name} ${key} IVs`);
      row.forEach((entry, i) => {
        if (entry === null) return;
        // HGSS and Gen V supply [IV, nature] and, in Challenge Mode, the level before the boost.
        const [iv, knownNature, statLevel] = Array.isArray(entry) ? entry : [entry];
        if (Array.isArray(entry)) {
          const challenge = name.includes(" · Challenge Mode") && (game === "black-2" || game === "white-2");
          assert(entry.length === (challenge ? 3 : 2) && natures.has(knownNature), `${game}: ${name} nature ${knownNature}`);
          if (challenge) assert(Number.isInteger(statLevel) && statLevel > 0 && statLevel < trainers[name][key][i][1], `${game}: ${name} stat level ${statLevel}`);
        }
        const each = typeof iv === "number" ? [iv] : iv.split("/").map(Number);
        assert((each.length === 1 || each.length === 6) && each.every((n) => Number.isInteger(n) && n >= 0 && n <= 31), `${game}: ${name} IV ${iv}`);
        const [moves, ability = "", item = "", forme = "", nature = "", evs = ""] = party[i];
        party[i] = [moves, ability, item, forme, knownNature ?? nature, iv];
        if (statLevel !== undefined) party[i].push(evs, statLevel);
      });
    }
}
// Each hack's own table is text until a run needs it.
writeFileSync("data/generated/hacks.json", "{\n" + Object.keys(hacks).map((id) =>
  JSON.stringify(id) + ":" + JSON.stringify(JSON.stringify(hacks[id]))).join(",\n") + "\n}\n");
writeFileSync("data/generated/sets.json", "{\n" + Object.keys(gear).map((game) =>
  JSON.stringify(game) + ":" + JSON.stringify(JSON.stringify(gear[game]))).join(",\n") + "\n}\n");

const factors = { superEffective: 2, notVeryEffective: 0.5, immune: 0 };
assert.deepEqual(Object.keys(matchups), types);
const base = {};
for (const [attack, groups] of Object.entries(matchups)) {
  const row = base[attack] = Object.fromEntries(types.map(t => [t, 1]));
  for (const [key, targets] of Object.entries(groups)) {
    assert(Object.hasOwn(factors, key) && Array.isArray(targets), `${attack}: ${key}`);
    for (const target of targets) {
      assert.equal(row[target], 1, `Unknown or repeated target: ${attack} → ${target}`);
      row[target] = factors[key];
    }
  }
}
const charts = {};
for (const gen of [1, 2, 6]) {
  const active = types.filter(t => gen >= 6 || (t !== "Fairy" && (gen >= 2 || !["Dark", "Steel"].includes(t))));
  const chart = charts[gen] = {};
  for (const attack of active) {
    chart[attack] = Object.fromEntries(active.map(t => [t, base[attack][t]]));
  }
  if (gen === 6) continue;
  for (const [attack, overrides] of Object.entries(read(`generations/gen${gen}/type-overrides`))) {
    assert(active.includes(attack));
    for (const [target, factor] of Object.entries(overrides)) {
      assert(active.includes(target) && [0, 0.5, 1, 2].includes(factor));
      chart[attack][target] = factor;
    }
  }
}
// Keep analysis consistent with the damage engines, including Red's ordered chart.
for (let gen = 1; gen <= 9; gen++) {
  const chart = charts[gen === 1 ? 1 : gen <= 5 ? 2 : 6];
  for (const [attack, row] of Object.entries(chart)) {
    const expected = gen === 1 ? red.chart[attack] : Generations.get(gen).types.get(attack.toLowerCase()).effectiveness;
    for (const [target, factor] of Object.entries(row)) {
      assert.equal(factor, expected[target] ?? 1, `Gen ${gen}: ${attack} → ${target}`);
    }
  }
}
writeFileSync("data/generated/matchups.json", JSON.stringify(charts) + "\n");

// A suggested order for each game. Steps joined by " | " are alternatives: one player only
// meets one of them. A name ending in "(*)" stands for every area it begins.
// A listed step can be missing from one version of a pair, but not from all of them.
const steps = {};
const rivals = [["May", "Brendan"], ["Calem", "Serena"], ["Akari", "Rei"], ["Urbain", "Taunie"]];
const common = ["Grass", "Walk", "Overworld", "Shadow"];
const ranges = (levels) => {
  const out = [];
  for (const n of levels) {
    const last = out.at(-1);
    if (last && n === last[1] + 1) last[1] = n;
    else out.push([n, n]);
  }
  return out.map(([a, b]) => (a === b ? a : a + "-" + b)).join();
};
for (const { games: titles, badges, league, steps: listed, forks = [], optional = [] } of read("journeys")) {
  const used = new Set();
  for (const game of titles) {
    assert(!steps[game], `${game}: listed twice`);
    const areas = read(`games/${game}/encounters`);
    const fights = read(`games/${game}/trainers`);
    const rates = existsSync(`data/games/${game}/rates.json`) ? read(`games/${game}/rates`) : undefined;
    for (const [area, methods] of Object.entries(rates ?? {})) {
      for (const [method, table] of Object.entries(methods)) {
        let sum = 0;
        for (const [name, n] of Object.entries(table)) {
          assert(areas[area]?.[method]?.[name] && Number.isFinite(n) && n > 0, `${game} ${area} ${method}: ${name} rate`);
          sum += n;
        }
        assert(sum <= 100.001, `${game} ${area} ${method}: ${sum}%`);
      }
    }
    const has = (name) => Object.hasOwn(areas, name) || Object.hasOwn(fights, name);
    for (const name of Object.keys(areas)) assert(!Object.hasOwn(fights, name), `${game}: ${name} is a place and a fight`);
    const peak = (name) => Math.max(...Object.values(fights[name]).flat().map(([, level]) => level));
    const present = (text) => text.split(" | ").filter((name) => has(name) && used.add(name));
    const order = listed.flatMap((text) => {
      if (!text.endsWith("(*)")) return [present(text)];
      const found = Object.keys(areas).filter((name) => name.startsWith(text.slice(0, -2)));
      if (found.length) used.add(text);
      return found.map((name) => [name]);
    }).filter((group) => group.length);
    const placed = new Set(order.flat());
    assert.equal(placed.size, order.flat().length, `${game}: repeated step`);
    // Later fights follow the story by level. A Challenge Mode fight replaces its normal one.
    const extra = Object.keys(fights).filter((name) => !placed.has(name)).sort((a, b) => peak(a) - peak(b));
    for (const name of extra) {
      if (placed.has(name)) continue;
      placed.add(name);
      const normal = order.find((group) => name.startsWith(group[0] + " · Challenge Mode"));
      const pair = rivals.find(([first]) => name.startsWith(first + " · "));
      const other = pair && name.replace(pair[0], pair[1]);
      if (normal) normal.push(name);
      else order.push(other && extra.includes(other) ? [name, other] : [name]);
      if (other && extra.includes(other)) placed.add(other);
    }
    for (const name of Object.keys(areas)) if (!placed.has(name)) order.push([name]);
    const find = (text) => {
      const names = text.split(" | ").filter(has);
      const group = order.find((g) => names.some((name) => g.includes(name)));
      if (group) assert(group.every((name) => fights[name]), `${game}: ${text} is not a fight`);
      return group;
    };
    const earned = Object.entries(badges).flatMap(([text, badge]) => (find(text) ? [[find(text), badge]] : []));
    const bosses = [...earned.map(([group]) => group), ...league.flatMap((text) => (find(text) ? [find(text)] : []))];
    bosses.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    assert(bosses.length, `${game}: no bosses`);
    // "A > B" is every step from A to B. The result is positions in this game's own order.
    const expand = (ref) => {
      const [from, to] = ref.split(" > ").map((name) => listed.findIndex((text) => text === name || text.split(" | ").includes(name)));
      assert(from >= 0 && (to === undefined || to >= from), `${titles}: unknown step in ${ref}`);
      return listed.slice(from, (to ?? from) + 1).flatMap((text) => {
        const fits = text.endsWith("(*)") ? (name) => name.startsWith(text.slice(0, -2)) : (name) => text.split(" | ").includes(name);
        return order.flatMap((group, i) => (group.some(fits) ? [i] : []));
      });
    };
    const branches = forks.flatMap(({ kind, names, paths }) => {
      assert(["any", "either", "tracks"].includes(kind) && (!names || names.length === paths.length), `${game}: fork`);
      const found = paths.map((path) => path.flatMap(expand)).filter((path) => path.length);
      return found.length > 1 ? [{ kind, names, paths: found }] : [];
    });
    const covered = new Set();
    for (const { kind, paths } of branches) {
      const all = paths.flat().sort((a, b) => a - b);
      for (let i = all[0]; i <= all.at(-1); i++) {
        assert(!covered.has(i), `${game}: overlapping forks at ${order[i]}`);
        covered.add(i);
      }
      assert.equal(new Set(all).size, all.length, `${game}: a step is on two paths`);
      // Tracks run side by side for much of a game. The paths of other forks are listed in turn.
      if (kind !== "tracks") assert(paths.flat().every((n, i, list) => !i || n === list[i - 1] + 1), `${game}: fork at ${order[all[0]]} has gaps`);
    }
    // Level caps the game sets itself, where they aren't the boss's highest level.
    const caps = existsSync(`data/games/${game}/caps.json`) ? read(`games/${game}/caps`) : undefined;
    if (caps) assert.deepEqual(Object.keys(caps), Object.keys(fights), `${game}: caps don't match its trainers`);
    steps[game] = {
      ...(rates && { rates }),
      ...(caps && { caps: Object.fromEntries(Object.entries(caps).filter(([name, cap]) => cap !== peak(name))) }),
      ...(hackOf(game) && { localTrainers: read(`games/${game}/area-trainers`) }),
      steps: order.map((group) => (group.length > 1 ? group : group[0])),
      badges: earned.map(([[name], badge]) => [name, badge]),
      bosses: bosses.map(([name]) => name),
      forks: branches,
      optional: optional.flatMap(expand),
      areas: Object.fromEntries(Object.entries(areas).map(([area, methods]) => [area,
        // The guide opens on the first method, so ordinary encounters lead.
        Object.fromEntries(Object.entries(methods).sort(([a], [b]) => common.includes(b) - common.includes(a)).map(([method, found]) => [method,
          Object.fromEntries(Object.entries(found).map(([name, levels]) => [name, ranges(levels)]))]))])),
      // Red's parties are listed in the order of the starters they answer.
      fights: Object.fromEntries(Object.entries(fights).map(([name, parties]) => [name,
        !Array.isArray(parties) ? parties : parties.length === 1 ? parties[0]
          : Object.fromEntries(["Charmander", "Squirtle", "Bulbasaur"].map((starter, i) => [starter, parties[i]]))])),
    };
  }
  for (const text of listed) assert(text.endsWith("(*)") ? used.has(text) : text.split(" | ").every((name) => used.has(name)), `${titles}: unknown step ${text}`);
  for (const text of [...Object.keys(badges), ...league])
    assert(text.split(" | ").every((name) => used.has(name)), `${titles}: unknown boss ${text}`);
}
assert.deepEqual(Object.keys(steps).sort(), Object.keys(games).sort(), "Every game needs a journey");
// Each game is kept as text, so opening the editor parses only the one it shows.
const lines = Object.keys(games).map((game) => JSON.stringify(game) + ":" + JSON.stringify(JSON.stringify(steps[game])));
writeFileSync("data/generated/journeys.json", "{\n" + lines.join(",\n") + "\n}\n");
