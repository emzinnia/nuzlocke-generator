import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { Generations } from "@smogon/calc";

const read = path => JSON.parse(readFileSync(`data/${path}.json`, "utf8"));
const types = read("battle/types");
const matchups = read("battle/matchups");
const species = read("core/species");
const red = read("games/red/battle-data");
for (const name of read("core/pokemon")) {
  assert(Object.hasOwn(species, name), `Missing species: ${name}`);
  for (const type of species[name].types) assert(types.includes(type), `${name}: ${type}`);
}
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
