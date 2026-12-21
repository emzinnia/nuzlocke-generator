// Keep the large damage calculator out of the initial editor bundle.
// Store each name once per type change, in order of first appearance.
import { Generations, toID } from "@smogon/calc";
import { writeFile } from "node:fs/promises";
import legacy from "../data/core/moves.json" with { type: "json" };
import red from "../data/games/red/battle-data.json" with { type: "json" };
import species from "../data/core/species.json" with { type: "json" };
import { searchKey } from "../src/utils/pokemon.ts";

const changes = {};
const types = new Map();
function add(gen, name, type) {
  if (types.get(name) === type) return;
  types.set(name, type);
  ((changes[gen] ??= {})[type] ??= []).push(name);
}
for (let gen = 1; gen <= 9; gen++) {
  for (const move of Generations.get(gen).moves) {
    if (["(No Move)", "Paleo Wave", "Polar Flare", "Shadow Strike"].includes(move.name)) continue;
    add(gen, move.name, gen === 1 && move.name === "Bide" ? red.moves.Bide.type : move.type);
  }
}
// Retain the side-game moves that the singles calculator doesn't model.
const modern = Generations.get(9).moves;
for (const [type, names] of Object.entries(legacy)) {
  for (const name of names) {
    if (
      modern.get(toID(name)) ||
      name.startsWith("HP ") ||
      [
        "Faint Attack",
        "Hi Jump Kick",
        "SmellingSalt",
        "ViceGrip",
        "Vice Grip",
        "Tera Sandstorm",
      ].includes(name)
    )
      continue;
    add(type === "Shadow" ? 3 : 7, name === "Floaty Tail" ? "Floaty Fall" : name, type);
  }
}
await writeFile("data/generated/move-index.json", JSON.stringify(changes) + "\n");

// Keep only species that changed type or differ from the old editor table.
// Resolve forms by the same keys as the damage calculator.
const overrides = {};
for (const [name, entry] of Object.entries(species)) {
  for (const form of ["", ...(entry.additionalForms ?? [])]) {
    const id = searchKey(name) + searchKey(form);
    const reference = [...new Set(entry.formTypes?.[form] ?? entry.types)];
    const history = {};
    let previous;
    for (let gen = 1; gen <= 9; gen++) {
      const current = Generations.get(gen).species.get(id)?.types;
      if (!current || previous?.join() === current.join()) continue;
      history[gen] = previous = current;
    }
    if (previous && (Object.keys(history).length > 1 || previous.join() !== reference.join()))
      overrides[id] = history;
  }
}
await writeFile("data/generated/type-changes.json", JSON.stringify(overrides) + "\n");
