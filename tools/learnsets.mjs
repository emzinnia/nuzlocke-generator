// Regenerate with node tools/learnsets.mjs [local CSV directory].
// The inputs use identifiers and numbers only. No fields in these columns contain commas.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { toID, Generations } from "@smogon/calc";
const revision = "b5b860c21d16c158c53cf5a26bc576fac17ea1e9";
async function rows(name) {
  const file = name + ".csv";
  let source;
  if (process.argv[2]) source = await readFile(join(process.argv[2], file), "utf8");
  else {
    const res = await fetch(
      "https://raw.githubusercontent.com/PokeAPI/pokeapi/" + revision + "/data/v2/csv/" + file,
    );
    if (!res.ok) throw Error(file + " " + res.status);
    source = await res.text();
  }
  return source
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.split(","));
}
const names = JSON.parse(await readFile("data/core/pokemon.json", "utf8"));
const ids = new Map(
  names.slice(0, 1025).map((name, i) => [i + 1, toID(name.replace("♀", "f").replace("♂", "m"))]),
);
// Alternate forms with their own level-up moves. Use the same names as the guide.
const forms = {
  alola: "Alolan", galar: "Galarian", "galar-standard": "Galarian", hisui: "Hisuian",
  paldea: "Paldean", "paldea-combat-breed": "Paldean", "paldea-blaze-breed": "Paldean-Blaze",
  "paldea-aqua-breed": "Paldean-Aqua", female: "Female",
  "white-striped": "White-Striped", attack: "Attack", defense: "Defense", speed: "Speed",
};
const formIds = new Map();
for (const [id, slug, base] of await rows("pokemon")) {
  if (+id === +base || !ids.has(+base) || slug.includes("-totem-")) continue;
  const suffix = Object.keys(forms).find((key) => slug.endsWith("-" + key));
  if (suffix) formIds.set(+id, ids.get(+base) + toID(forms[suffix]));
}
const moves = {},
  changes = [];
for (const [id, name, , , , pp, accuracy] of await rows("moves")) {
  if (+id >= 10000) continue;
  const key = toID(name);
  const canonical =
    Generations.get(9).moves.get(key)?.name ??
    name
      .split("-")
      .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
      .join(" ");
  moves[id] = [canonical, +pp, +accuracy];
}
for (const [id, group, , , pp, accuracy] of await rows("move_changelog")) {
  if (pp || accuracy) changes.push([+id, +group, +pp, +accuracy]);
}
changes.sort((a, b) => b[1] - a[1]);
const groups = {};
const variants = {};
for (const [id, group, move, method, level, order] of await rows("pokemon_moves")) {
  if (method !== "1" || !moves[move] || [1, 28, 29].includes(+group)) continue;
  const name = ids.get(+id) ?? formIds.get(+id);
  if (!name) continue;
  const table = ids.has(+id) ? groups : variants;
  const learn = (table[group] ??= {});
  (learn[name] ??= []).push([+level, +move, +order]);
}
// Identical learnsets across games share an index. Entries alternate level and move ID.
const sets = new Map();
for (const group of [...Object.values(groups), ...Object.values(variants)]) {
  for (const [key, rows] of Object.entries(group)) {
    const values = rows
      .sort((a, b) => a[0] - b[0] || a[2] - b[2])
      .flatMap(([level, id]) => [level, id]);
    const k = JSON.stringify(values);
    if (!sets.has(k)) sets.set(k, sets.size);
    group[key] = sets.get(k);
  }
}
for (const [group, forms] of Object.entries(variants)) Object.assign(groups[group] ??= {}, forms);
const compact = (obj) =>
  "{\n" +
  Object.entries(obj)
    .map(([k, v]) => "    " + JSON.stringify(k) + ":" + JSON.stringify(v))
    .join(",\n") +
  "\n  }";
await writeFile(
  "data/generated/learnsets.json",
  '{\n  "moves":' +
    compact(moves) +
    ',\n  "changes":' +
    JSON.stringify(changes) +
    ',\n  "groups":' +
    compact(groups) +
    ',\n  "sets":[\n    ' +
    [...sets.keys()].join(",\n    ") +
    "\n  ]\n}\n",
);
