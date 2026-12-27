// Regenerate with node tools/move-effects.mjs [local CSV directory].
// What each move does besides damage, for playing a fight out turn by turn. Kept to what the
// calculator doesn't know. The inputs use identifiers and numbers only.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { searchKey } from "../src/utils/pokemon.ts";
const revision = "b5b860c21d16c158c53cf5a26bc576fac17ea1e9";
async function rows(name) {
  const file = name + ".csv";
  let source;
  if (process.argv[2]) source = await readFile(join(process.argv[2], file), "utf8");
  else {
    const res = await fetch("https://raw.githubusercontent.com/PokeAPI/pokeapi/" + revision + "/data/v2/csv/" + file);
    if (!res.ok) throw Error(file + " " + res.status);
    source = await res.text();
  }
  return source.trim().split(/\r?\n/).slice(1).map((line) => line.split(","));
}
const [moves, meta, stats, flags] = await Promise.all(["moves", "move_meta", "move_meta_stat_changes", "move_flag_map"].map(rows));
const ailments = { 1: "par", 2: "slp", 3: "frz", 4: "brn", 5: "psn", 18: "seed" };
const statNames = { 2: "Atk", 3: "Def", 4: "SpA", 5: "SpD", 6: "Spe" };
const marks = { 2: "charge", 3: "recharge", 4: "protect", 11: "thaws", 14: "piercing", 15: "powder" };
const info = new Map(meta.map((row) => [row[0], row.map(Number)]));
const result = {};
for (const [id, name, , , , , , , target, kind] of moves) {
  if (+id >= 10000 || !info.has(id)) continue;
  const [, category, ailment, , , , , , healing, crit, ailmentChance, flinch, statChance] = info.get(id);
  const damaging = kind !== "1";
  const entry = {};
  // Toxic is the only one of these that is "badly".
  const status = ["toxic", "poison-fang"].includes(name) ? "tox" : ailments[ailment];
  if (status) entry.status = [status, damaging ? ailmentChance : 100];
  if (flinch) entry.flinch = flinch;
  if (healing > 0) entry.heal = healing;
  if (crit) entry.crit = crit;
  const changes = Object.fromEntries(stats.filter((s) => s[0] === id && statNames[s[1]]).map((s) => [statNames[s[1]], +s[2]]));
  // Changes that always happen are in src/battle/stages.ts, which knows what each generation did.
  if (damaging && statChance && statChance < 100 && Object.keys(changes).length) entry[category === 7 ? "self" : "foe"] = [statChance, changes];
  // Status moves need their reach: 7 is the user and 11 both foes.
  if (!damaging && target === "7") entry.at = "self";
  if (!damaging && target === "11") entry.at = "foes";
  for (const [move, flag] of flags) if (move === id && marks[flag] && !(marks[flag] === "protect" && damaging)) entry[marks[flag]] = 1;
  if (Object.keys(entry).length) result[searchKey(name)] = entry;
}
await writeFile("data/generated/move-effects.json", "{\n" + Object.entries(result).map(([k, v]) => JSON.stringify(k) + ":" + JSON.stringify(v)).join(",\n") + "\n}\n");
