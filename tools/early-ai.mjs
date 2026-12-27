// Rebuild how trainers in Gens I and II choose with node tools/early-ai.mjs <directory>.
// The directory keeps downloaded files, so a second run is offline and repeatable.
// The facts come from the pret disassemblies. src/battle/early-ai.ts plays the rules themselves.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { searchKey } from "../src/utils/pokemon.ts";
import { moveID } from "../src/move-catalog.ts";

const cache = process.argv[2];
if (!cache) throw Error("Give a directory for downloads.");
await mkdir(cache, { recursive: true });
async function fetched(repo, path) {
  const file = `${cache}/${repo}-${path.replaceAll("/", "_")}`;
  if (!existsSync(file)) {
    const res = await fetch(`https://raw.githubusercontent.com/pret/${repo}/master/${path}`);
    if (!res.ok) throw Error(`${repo} ${path} ${res.status}`);
    await writeFile(file, await res.text());
  }
  return (await readFile(file, "utf8")).replace(/;.*$/gm, "");
}
const oldMoves = { PSYCHIC_M: "Psychic", VICEGRIP: "Vise Grip", HI_JUMP_KICK: "High Jump Kick", SMELLINGSALT: "Smelling Salts" };
const move = (name) => moveID(oldMoves[name] ?? name.replaceAll("_", " "));
const type = (name) => (name === "CURSE_TYPE" ? "???" : name.replace(/_TYPE$/, "").toLowerCase().replace(/^./, (c) => c.toUpperCase()));
const number = (text) => Number(text);
// What "n percent" comes to in the games: a byte.
const byte = (text) => {
  const [, n, , sign, more] = text.match(/^(\d+)( percent)?(?: ([+-]) (\d+))?$/) ?? assert.fail(text);
  return (text.includes("percent") ? Math.floor((n * 255) / 100) : Number(n)) + (more ? (sign === "+" ? 1 : -1) * more : 0);
};
const list = (text) => [...text.matchAll(/^\tdb (\w+)$/gm)].map(([, x]) => x);
const entries = (text, macro) => [...text.matchAll(new RegExp(`^\\t${macro}\\s+(.*?)\\s*$`, "gm"))].map(([, x]) => x.split(/\s*,\s*/));
const key = (name) => searchKey({ NIDORAN_F: "Nidoran♀", NIDORAN_M: "Nidoran♂", MR_MIME: "Mr. Mime", FARFETCH_D: "Farfetch’d", HO_OH: "Ho-Oh" }[name] ?? name.replaceAll("_", " "));

const same = (a, b) => a.length === b.length && a.every((x) => b.includes(x)) && b.every((x) => a.includes(x));
async function fights(game, known) {
  const trainers = JSON.parse(await readFile(`data/games/${game}/trainers.json`, "utf8"));
  const out = {};
  for (const [step, fight] of Object.entries(trainers)) {
    const rows = Object.entries(fight).map(([choice, party]) => {
      const mine = party.map(([name, level]) => searchKey(name) + level);
      const fits = known.filter((t) => same(mine, t.party));
      // A Grunt can have the same party as one of the Executives, who are the ones with a name.
      const named = fits.filter((t) => t.group?.startsWith("Executive"));
      const found = new Set((named.length ? named : fits).map((t) => JSON.stringify(t.row)));
      if (found.size !== 1) console.log("not one trainer:", game, step, choice, found.size);
      return [choice, found.size === 1 && JSON.parse([...found][0])];
    }).filter(([, row]) => row);
    if (rows.length) out[step] = new Set(rows.map(([, row]) => JSON.stringify(row))).size === 1 ? rows[0][1] : Object.fromEntries(rows);
  }
  return out;
}
async function write(name, facts, known, games) {
  const trainers = {};
  for (const game of games) trainers[game] = await fights(game, known);
  const lines = (all) => "{\n" + Object.entries(all).map(([k, v]) => JSON.stringify(k) + ":" + JSON.stringify(v)).join(",\n") + "\n}";
  await writeFile(`data/ai/${name}.json`, `{"moves":${lines(facts.moves)},\n"lists":${lines(facts.lists)},\n"chart":${JSON.stringify(facts.chart ?? [])},\n"habits":${lines(facts.habits ?? {})},\n"trainers":${lines(trainers)}}\n`);
  console.log(name, Object.keys(facts.moves).length, "moves", known.length, "parties", Object.entries(trainers).map(([g, t]) => g + " " + Object.keys(t).length).join(", "));
}

// Gen I: what each class of trainer weighs up, and a short routine for its items.
const items = { AIUsePotion: "Potion", AIUseSuperPotion: "Super Potion", AIUseHyperPotion: "Hyper Potion", AIUseFullRestore: "Full Restore", AIUseFullHeal: "Full Heal", AIUseGuardSpec: "Guard Spec.", AIUseXAttack: "X Attack", AIUseXDefend: "X Defense", AIUseXSpeed: "X Speed", AIUseXSpecial: "X Special", AISwitchIfEnoughMons: "switch" };
for (const [name, repo, games] of [["red", "pokered", ["red", "blue"]], ["yellow", "pokeyellow", ["yellow"]]]) {
  const [ai, choices, pointers, parties, moves, effects, chart] = await Promise.all(
    ["engine/battle/trainer_ai.asm", "data/trainers/move_choices.asm", "data/trainers/ai_pointers.asm", "data/trainers/parties.asm", "data/moves/moves.asm", "constants/move_effect_constants.asm", "data/types/type_matchups.asm"].map((path) => fetched(repo, path)),
  );
  const layers = choices.split("TrainerClassMoveChoiceModifications:")[1].match(/^\tmove_choices.*$/gm).map((l) => (l.match(/\d/g) ?? []).reduce((n, d) => n | (1 << (d - 1)), 0));
  const routines = entries(pointers, "dbw");
  const habits = {};
  for (const [, routine] of routines) {
    const body = ai.split(`\n${routine}:\n`)[1];
    const steps = [];
    let a;
    for (const line of body.split("\n").map((l) => l.trim().replace(/\s+/g, " "))) {
      if (/^\w+:$/.test(line)) break;
      if (!line || line === "and a") continue;
      if (line.startsWith("cp ")) steps.push(["chance", byte(line.slice(3))]);
      else if (line === "ld a, [wEnemyMonStatus]") steps.push(["status"]);
      else if (line === "ret nc" || line === "ret z") steps.push(["unless"]);
      else if (/^ld a, \d+$/.test(line)) a = number(line.slice(6));
      else if (line === "call AICheckIfHPBelowFraction") steps.push(["below", a]);
      else if (/^jp (c, )?AI\w+$/.test(line)) steps.push([line.includes("c, ") ? "if" : "do", items[line.split(" ").at(-1)] ?? assert.fail(line)]);
      else assert.equal(line, "ret", `${routine}: ${line}`);
    }
    if (steps.length) habits[routine] = steps;
  }
  const groups = [...parties.matchAll(/^\tdw (\w+)Data$/gm)].map(([, x]) => x);
  assert(groups.length === layers.length && groups.length === routines.length);
  const known = groups.flatMap((group, at) =>
    [...(parties.split(`\n${group}Data:`)[1] ?? "").split(/\n\w+:/)[0].matchAll(/^\tdb (.*?), 0\s*$/gm)].map(([, row]) => {
      const [first, ...rest] = row.split(/\s*,\s*/);
      const party = first === "$FF" ? rest.flatMap((x, i) => (i % 2 ? [key(x) + rest[i - 1]] : [])) : rest.map((x) => key(x) + first);
      const [uses, routine] = routines[at];
      return { party, row: [layers[at], [], ...(habits[routine] ? [0, null, routine, number(uses)] : [])] };
    }),
  );
  const order = [...effects.matchAll(/^\tconst (\w+)|^\tconst_skip/gm)].map(([, x]) => x);
  const span = (from, to) => order.slice(order.indexOf(from), order.indexOf(to)).filter(Boolean);
  await write(name, {
    moves: Object.fromEntries(entries(moves, "move").map(([id, effect, power, t]) => [move(id), [effect, number(power), type(t)]])),
    lists: { encouraged: [...span("ATTACK_UP1_EFFECT", "BIDE_EFFECT"), ...span("ATTACK_UP2_EFFECT", "POISON_EFFECT")] },
    // The AI stops at the first line that fits, so the order matters.
    chart: entries(chart, "db").filter((r) => r.length === 3).map(([a, d, x]) => [type(a), type(d), { SUPER_EFFECTIVE: 20, NOT_VERY_EFFECTIVE: 5, NO_EFFECT: 0 }[x]]),
    habits,
  }, known, games);
}

// Gen II: flags and two items for each class, and lists the rules look things up in.
const bag = { FULL_RESTORE: "Full Restore", MAX_POTION: "Max Potion", HYPER_POTION: "Hyper Potion", SUPER_POTION: "Super Potion", POTION: "Potion", X_ACCURACY: "X Accuracy", FULL_HEAL: "Full Heal", GUARD_SPEC: "Guard Spec.", DIRE_HIT: "Dire Hit", X_ATTACK: "X Attack", X_DEFEND: "X Defense", X_SPEED: "X Speed", X_SPECIAL: "X Sp. Atk", NO_ITEM: null };
// A prize that shares its number with one of those items can be taken for it.
const prizes = { 14: "Full Restore", 15: "Max Potion", 16: "Hyper Potion", 17: "Super Potion", 18: "Potion", 33: "X Accuracy", 38: "Full Heal", 41: "Guard Spec.", 44: "Dire Hit", 49: "X Attack", 51: "X Defense", 52: "X Speed", 53: "X Sp. Atk" };
const layers = ["BASIC", "SETUP", "TYPES", "OFFENSIVE", "SMART", "OPPORTUNIST", "AGGRESSIVE", "CAUTIOUS", "STATUS", "RISKY"].map((x) => "AI_" + x);
const uses = { SWITCH_OFTEN: 1, SWITCH_RARELY: 2, SWITCH_SOMETIMES: 4, ALWAYS_USE: 16, UNKNOWN_USE: 32, CONTEXT_USE: 64 };
for (const [name, repo, games] of [["gold", "pokegold", ["gold", "silver"]], ["crystal", "pokecrystal", ["crystal"]]]) {
  const tables = ["encore_moves", "rain_dance_moves", "reckless_moves", "residual_moves", "stall_moves", "sunny_day_moves", "useful_moves"];
  const [attributes, pointers, parties, moves, ...lists] = await Promise.all(["data/trainers/attributes.asm", "data/trainers/party_pointers.asm", "data/trainers/parties.asm", "data/moves/moves.asm", ...tables.map((t) => `data/battle/ai/${t}.asm`)].map((path) => fetched(repo, path)));
  const classes = attributes.split("TrainerClassAttributes:")[1].split(/\n\s*\n/).filter((b) => /\tdb \w+, \w+/.test(b)).map((b) => {
    const [, one, two] = b.match(/\tdb (\w+), (\w+)/);
    const [prize] = b.match(/(?<=\tdb )\d+/);
    const [flags, habit] = [...b.matchAll(/\tdw (.*?)\s*$/gm)].map(([, x]) => x.split(/\s*\|\s*/));
    const items = [one, two].map((x) => (assert(x in bag, x), bag[x]));
    return [flags.reduce((n, f) => (f === "NO_AI" || f === "0" ? n : n | (1 << (layers.indexOf(f) < 0 ? assert.fail(f) : layers.indexOf(f)))), 0), items.some(Boolean) ? [...items, prizes[prize] ?? null] : [], 0, null, habit.reduce((n, f) => n | (f === "0" ? 0 : (uses[f] ?? assert.fail(f))), 0)];
  });
  const groups = [...pointers.matchAll(/^\tdw (\w+)/gm)].map(([, x]) => x);
  assert.equal(groups.length, classes.length);
  const known = groups.flatMap((group, at) =>
    [...parties.split(`\n${group}:\n`)[1].split(/\n\w+Group:/)[0].matchAll(/^\tdb "(.*?)@", TRAINERTYPE_\w+\n((?:\tdb\s+\d+,.*\n)+)/gm)].map(([, , body]) => ({
      party: [...body.matchAll(/^\tdb\s+(\d+),\s*(\w+)/gm)].map(([, level, species]) => key(species) + level),
      row: classes[at],
      group,
    })),
  );
  await write(name, {
    moves: Object.fromEntries(entries(moves, "move").map(([id, effect, power, t, accuracy, pp]) => [move(id), [effect.replace("EFFECT_", ""), number(power), type(t), byte(accuracy + " percent"), number(pp)]])),
    lists: Object.fromEntries(tables.map((t, i) => [t.replace("_moves", ""), list(lists[i]).map((x) => (x.startsWith("EFFECT_") ? x.replace("EFFECT_", "") : move(x)))])),
  }, known, games);
}
