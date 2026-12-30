// Normalize factual game tables once at import time. Strings in the generated
// tables stay unopened until the editor needs that game's data.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { moveID } from "../src/move-catalog.ts";

export function writeTable(path, rows) {
  mkdirSync("data/" + path.slice(0, path.lastIndexOf("/")), { recursive: true });
  writeFileSync("data/" + path + ".json", "{\n" + Object.entries(rows)
    .map(([name, row]) => "  " + JSON.stringify(name) + ": " + JSON.stringify(row)).join(",\n") + "\n}\n");
}
export function packDex({ moves, items, species, evolutions, chart, numbers, moveSlots, itemSlots }) {
  const names = Object.keys(moves);
  const byID = new Map(names.map((name, i) => [moveID(name), i]));
  assert.equal(names.length, byID.size, "Duplicate move");
  const packed = {}, stats = {}, parents = new Map();
  for (const [name, options] of Object.entries(evolutions)) {
    assert(Object.hasOwn(species, name), "Unknown parent " + name);
    for (const [evolution] of options) {
      assert(Object.hasOwn(species, evolution), "Unknown evolution " + evolution);
      assert(!parents.has(evolution), "Ambiguous parent " + evolution);
      parents.set(evolution, name);
    }
  }
  const learnsets = new Map();
  function compatible(name, seen = new Set()) {
    assert(!seen.has(name), "Evolution cycle " + name);
    if (learnsets.has(name)) return learnsets.get(name);
    seen.add(name);
    const { levels, extra = [] } = species[name];
    const parent = parents.get(name) ?? parents.get(name.replace(/ \(.+\)$/, ""));
    const ids = new Set(parent ? compatible(parent, seen) : []);
    for (const move of [...extra, ...levels.map(([, move]) => move)]) {
      const id = byID.get(moveID(move));
      assert(id !== undefined, name + ": unknown move " + move);
      ids.add(id);
    }
    learnsets.set(name, ids);
    return ids;
  }
  for (const [name, { levels, abilities, types, base }] of Object.entries(species)) {
    let last = 0;
    const gaps = [...compatible(name)].sort((a, b) => a - b).map((id) => {
      const gap = id - last;
      last = id;
      return gap;
    });
    assert(base.length === 6 && base.every((n) => Number.isInteger(n) && n > 0 && n <= 255), name + " stats " + base);
    assert(types.length && types.length <= 2 && types.every(Boolean), name + " types");
    assert(levels.every(([n]) => Number.isInteger(n) && n >= 0 && n <= 100), name + " levels");
    const list = levels.toSorted(([a], [b]) => a - b).flatMap(([n, move]) => [n, byID.get(moveID(move))]);
    packed[name] = [list.join(" "), gaps.join(" "), [...new Set(abilities.filter(Boolean))], types];
    stats[name] = base;
  }
  const details = Object.values(moves).map(({ type, pp, accuracy, power, category }) => {
    assert(type && pp >= 0 && accuracy >= 0 && power >= 0 && ["Physical", "Special", "Status"].includes(category),
      "Invalid move details " + JSON.stringify({ type, pp, accuracy, power, category }));
    return [type, pp, accuracy, power, category];
  });
  return Object.fromEntries(Object.entries({
    moves: names, details, items: [...new Set(items)].sort(), species: packed, stats, numbers,
    evolutions, chart, moveSlots, itemSlots,
  }).filter(([, v]) => v !== undefined));
}
