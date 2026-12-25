import names from "../data/core/pokemon.json" with { type: "json" };
import formList from "../data/core/forms.json" with { type: "json" };
import { detailIssues, schemaFor } from "./game-schema.ts";
import { rosterGen } from "./games.ts";
import { moveName } from "./move-catalog.ts";
import { moveList } from "./moves.ts";
import { limit, stats, validDetail, type DetailKey, type Details } from "./profile.ts";
import type { Member, Run } from "./run.ts";
import { isLevel, maxName, searchKey, validName } from "./utils/pokemon.ts";

// Teams in Pokémon Showdown's text format, as pasted from its teambuilder or a Pokepaste.
export type Pasted = { species: string; name: string; level: number; details: Details; notes: string[] };
type Skipped = { text: string; reason: string };

const species = new Map(names.map((name) => [searchKey(name), name]));
const forms = new Map<string, string>();
for (const [name, { iconSuffix }] of Object.entries(formList)) {
  if (iconSuffix) forms.set(searchKey(iconSuffix), name);
  forms.set(searchKey(name), name);
}
forms.set("gmax", "Gigantamax");
const suffixes = new Map(Object.entries(formList).map(([name, form]) => [name, form.iconSuffix.slice(1)]));
suffixes.set("Gigantamax", "Gmax");

// "Raichu-Alola" and "Urshifu-Rapid-Strike", but also "Ho-Oh" and "Porygon-Z".
function readSpecies(text: string): { species: string; form?: string; female?: true } | undefined {
  const whole = species.get(searchKey(text));
  if (whole) return { species: whole };
  for (let at = text.lastIndexOf("-"); at > 0; at = text.lastIndexOf("-", at - 1)) {
    const base = species.get(searchKey(text.slice(0, at)));
    if (!base) continue;
    const form = text.slice(at + 1);
    if (form === "F" && base !== "Unown") return { species: base, female: true };
    if (form === "M" && base !== "Unown") return { species: base };
    return { species: base, form: forms.get(searchKey(form)) ?? form };
  }
}

function heading(line: string) {
  const at = line.lastIndexOf(" @ ");
  let who = (at < 0 ? line : line.slice(0, at)).trim();
  const item = at < 0 ? "" : line.slice(at + 3).trim();
  const [gendered, gender] = who.match(/\s*\(([MFN])\)$/) ?? [];
  if (gendered) who = who.slice(0, -gendered.length);
  // A nickname can hold parentheses of its own, so the last pair names the species.
  const [, nickname, inner] = who.match(/^(.*\S)\s*\(([^()]+)\)$/) ?? [];
  const found = readSpecies(inner ?? who) ?? readSpecies(who);
  return found && { ...found, nickname: inner && readSpecies(inner) ? nickname : "", gender, item };
}

function readOne(text: string, run: Run): Pasted | undefined {
  const [first, ...lines] = text.split("\n").map((line) => line.trim());
  const head = heading(first);
  if (!head) return;
  const notes: string[] = [];
  const details: Details = {};
  function set(key: DetailKey, value: string) {
    value = value.trim();
    if (value && value.length <= limit(key) && validDetail(key, value)) details[key] = value;
  }
  if (head.form) set("form", head.form);
  if (head.gender === "M" || head.gender === "F") set("gender", head.gender === "M" ? "Male" : "Female");
  else if (head.gender === "N") set("gender", "Genderless");
  else if (head.female) set("gender", "Female");
  set("item", head.item);
  const gen = rosterGen(run);
  // Showdown leaves the level out at 100.
  let level = 100;
  const moves: string[] = [];
  for (const line of lines) {
    const move = line.match(/^[-–]\s*(.+)$/)?.[1];
    const nature = line.match(/^(\w+) Nature\b/)?.[1];
    const [, label, value = ""] = line.match(/^([\w é]+):\s*(.*)$/) ?? [];
    if (move) {
      // A choice of moves is written as "Surf / Hydro Pump". Take the first.
      const name = move.split(" / ")[0].replace(/^Hidden Power \[(\w+)\].*/, "Hidden Power $1").trim();
      if (name) moves.push(moveName(name, gen));
    } else if (nature) set("nature", nature);
    else if (label === "Level") level = Number(value);
    else if (label === "Ability") set("ability", value);
    else if (label === "Shiny" && value === "Yes") set("shiny", "1");
    else if (label === "Tera Type") set("teraType", value);
    else if (label === "Happiness") set("friendship", value);
    else if (label === "Pokeball") set("ball", value);
    else if (label === "Gigantamax" && value === "Yes" && !details.form) set("form", "Gigantamax");
    else if (label === "EVs" || label === "IVs")
      for (const part of value.split("/")) {
        const [, amount, name] = part.trim().match(/^(\d+)\s+(\w+)$/) ?? [];
        const stat = stats.find((s) => s.toLowerCase() === name?.toLowerCase()) ?? (name === "Spc" ? "SpA" : undefined);
        if (stat) set(`${stat} ${label === "EVs" ? "EV" : "IV"}`, amount);
      }
  }
  moves.slice(0, 4).forEach((name, i) => set(`move${i + 1}` as DetailKey, name));
  if (moves.length > 4) set("extraMoves", moves.slice(4).join(", "));
  if (!isLevel(level)) {
    notes.push("Its level wasn’t readable, so it’s 100.");
    level = 100;
  }
  let name = head.nickname.replace(/[\x00-\x1f]/g, "").trim();
  if (name.length > maxName) name = name.slice(0, maxName).trim();
  if (!validName(name)) name = head.species;
  // Strict mode only takes what the game allows.
  const checked = detailIssues(run, head.species, level, details);
  return { species: head.species, name, level, details: checked.details, notes: [...notes, ...checked.issues] };
}

export function readTeam(text: string, run: Run) {
  const pokemon: Pasted[] = [];
  const skipped: Skipped[] = [];
  const schema = schemaFor(run);
  // Exports of several teams have headings such as "=== [gen3ou] Untitled ===".
  const blocks = text.replace(/\r\n?/g, "\n").split(/\n\s*\n/).map((b) => b.replace(/^\s*===.*===\s*$/gm, "").trim());
  for (const block of blocks.filter(Boolean)) {
    const found = readOne(block, run);
    const line = block.split("\n")[0].slice(0, 80);
    if (!found) skipped.push({ text: line, reason: "No Pokémon has that name" });
    else if (schema && !schema.species.includes(found.species))
      skipped.push({ text: line, reason: "Not in this game, and strict mode is on" });
    else pokemon.push(found);
  }
  return { pokemon, skipped };
}

function formName(form: string) {
  const suffix = suffixes.get(form) ?? form;
  return suffix.split(/[- ]/).map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("-");
}
export function writeTeam(members: Member[]) {
  return members
    .map(({ species, name, level, details: d = {} }) => {
      const full = species + (d.form && d.form !== "Normal" ? "-" + formName(d.form) : "");
      const gender = d.gender === "Male" ? " (M)" : d.gender === "Female" ? " (F)" : "";
      const spread = (column: "EV" | "IV") =>
        stats.filter((s) => /^\d+$/.test(d[`${s} ${column}`] ?? "")).map((s) => d[`${s} ${column}`] + " " + s).join(" / ");
      return [
        (name && name !== species ? `${name} (${full})` : full) + gender + (d.item ? " @ " + d.item : ""),
        d.ability && "Ability: " + d.ability,
        "Level: " + level,
        d.shiny && "Shiny: Yes",
        d.friendship && "Happiness: " + d.friendship,
        d.teraType && "Tera Type: " + d.teraType,
        spread("EV") && "EVs: " + spread("EV"),
        d.nature && d.nature + " Nature",
        spread("IV") && "IVs: " + spread("IV"),
        ...moveList(d).map((move) => "- " + move.replace(/^Hidden Power (\w+)$/, "Hidden Power [$1]")),
      ].filter(Boolean).join("\n");
    })
    .join("\n\n");
}
