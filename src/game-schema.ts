import type { Change } from "./library.ts";
import type { GameChoice } from "./games.ts";
import type { Run, Member } from "./run.ts";
import { memberById } from "./positions.ts";
import { columns, stats, type Details, type DetailKey } from "./profile.ts";
import { moveID, moveName, moveType } from "./move-catalog.ts";
import { moveList, moveKeys } from "./moves.ts";
import { evolutionOptions } from "./evolutions.ts";
import { encounters } from "./red/journey.ts";
import data from "../data/games/red/battle-data.json" with { type: "json" };
import machines from "../data/games/red/machines.json" with { type: "json" };

// A schema describes supported edits, never a destructive migration. Preserve
// values entered before activation for undo, export and returning to free edit.
const species = Object.keys(data.species);
const names = new Set(species);
const evolutions = Object.fromEntries(
  species.map((name) => [name, evolutionOptions(name).filter((n) => names.has(n))]),
);
const previous = new Map(
  species.flatMap((name) => evolutions[name].map((next) => [next, name] as const)),
);
const moveNames = Object.keys(data.moves);
const learnsets: Record<string, string[]> = {};
for (const name of species) {
  const moves = new Set<string>();
  for (let stage: string | undefined = name; stage; stage = previous.get(stage)) {
    const key = stage as keyof typeof data.species;
    for (const [, move] of data.species[key].learn) moves.add(moveName(String(move), 1));
    for (const move of machines[key]) moves.add(moveName(move, 1));
  }
  learnsets[name] = [...moves].sort();
}
const allowedMoves = new Map(species.map((name) => [name, new Set(learnsets[name].map(moveID))]));
const redFields: DetailKey[] = [
  "move1",
  "move2",
  "move3",
  "move4",
  "met",
  "metLevel",
  "method",
  "ball",
  "metDate",
  "tradedFor",
  "gift",
  "status",
  "linkedTo",
  "linkedId",
  "badges",
  "deathDate",
  "mvp",
  "hidden",
  "notes",
  "checkpoints",
];
for (const stat of stats) {
  if (stat === "SpD") continue;
  for (const col of columns) if (stat !== "HP" || col !== "IV") redFields.push(`${stat} ${col}`);
}
const red = {
  expShareLabel: "Exp. All",
  hiddenRules: ["shiny"],
  maxLevel: 100,
  maxDV: 15,
  maxStatExperience: 65535,
  maxMoves: 4,
  fields: redFields,
  species,
  evolutions,
  learnsets,
  balls: ["Poké Ball", "Great Ball", "Ultra Ball", "Master Ball", "Safari Ball"],
  methods: [
    ...new Set(Object.values(encounters).flatMap((area) => Object.keys(area))),
    "Trade",
    "Game Corner",
    "Fossil",
  ],
  locations: [
    ...new Set([
      ...Object.keys(encounters).filter((n) => n !== "Starter"),
      "Pewter City",
      "Lavender Town",
      "Saffron City",
      "Indigo Plateau",
      "Pokémon Lab",
      "Celadon Game Corner",
      "S.S. Anne",
      "Underground Path",
      "Route 2 Gate",
      "Route 11 Gate",
      "Route 18 Gate",
    ]),
  ].sort((a, b) => a.localeCompare(b, "en", { numeric: true })),
};
export const gameSchemas = { red };
export function supportsStrict(choice: GameChoice) {
  return !choice.customGame && Object.hasOwn(gameSchemas, choice.game);
}
export function schemaFor(run: GameChoice & { strict?: boolean }) {
  return run.strict && supportsStrict(run)
    ? gameSchemas[run.game as keyof typeof gameSchemas]
    : undefined;
}
// Use this projection for sprites and output, never for writing the save.
export function displayMember(run: Run, member: Member): Member {
  const schema = schemaFor(run);
  if (!schema || !member.details) return member;
  const details: Details = {};
  for (const key of schema.fields) {
    const value = member.details[key];
    if (value) details[key] = value;
  }
  const hp = hpDV(details);
  if (hp) details["HP IV"] = hp;
  return { ...member, details };
}
export function availableEvolutions(run: Run, name: string) {
  const schema = schemaFor(run);
  if (!schema) return evolutionOptions(name);
  return Object.hasOwn(schema.evolutions, name) ? schema.evolutions[name] : [];
}
export function redMoves(name?: string) {
  const list =
    name === undefined
      ? moveNames.filter((m) => m !== "Struggle")
      : Object.hasOwn(learnsets, name)
        ? learnsets[name]
        : [];
  return list.map((m) => ({ value: moveName(m, 1), hint: moveType(m, 1) }));
}
export function hpDV(d: Details) {
  const values = [d["Atk IV"], d["Def IV"], d["Spe IV"], d["SpA IV"]];
  if (values.some((v) => !v || !inRange(v, 0, red.maxDV))) return "";
  return String(values.reduce<number>((n, v) => n * 2 + (Number(v) % 2), 0));
}
function inRange(s: string, min: number, max: number) {
  return /^\d+$/.test(s) && Number(s) >= min && Number(s) <= max;
}
export function moveIssue(run: Run, member: Member, list: string[]) {
  const schema = schemaFor(run);
  if (!schema) return;
  const old = moveList(member.details);
  // Older runs may contain custom moves. Always allow removing those.
  if (list.length < old.length) {
    let index = 0;
    for (const move of old) if (move === list[index]) index++;
    if (index === list.length) return;
  }
  if (list.length > schema.maxMoves) return "Choose up to four moves.";
  if (new Set(list.map(moveID)).size !== list.length)
    return "Choose four different moves or fewer.";
  const allowed = allowedMoves.get(member.species);
  for (const move of list)
    if (!allowed?.has(moveID(move)) || !/^[a-z .'-]+$/i.test(move))
      return member.species + " can’t learn " + move + " in Red.";
}

export function strictIssue(run: Run, change: Change): string | undefined {
  const schema = schemaFor(run);
  if (!schema) return;
  if ("action" in change) {
    if (change.action === "add") {
      if (!names.has(change.species)) return "Choose a Pokémon from Red’s Pokédex.";
      if (change.level && change.level > schema.maxLevel) return "Level must be between 1 and 100.";
    }
    if (change.action === "moves") {
      const m = memberById(run, change.member);
      if (m) return moveIssue(run, m, moveList({ ...m.details, ...change.values }));
    }
    return;
  }
  const { field, value } = change;
  if (field === "level")
    return !inRange(String(value), 1, schema.maxLevel)
      ? "Level must be between 1 and 100."
      : undefined;
  if (field === "species") {
    const species = String(value);
    if (!names.has(species)) return "Choose a Pokémon from Red’s Pokédex.";
    const member = memberById(run, change.member);
    if (member && moveIssue(run, { ...member, species }, moveList(member.details)))
      return "Remove incompatible moves before changing species.";
    return;
  }
  if (field === "slot" || field === "cause" || field === "name") return;
  if (!schema.fields.includes(field)) return "That field is unavailable in Pokémon Red.";
  if (value === "") return;
  const text = String(value);
  if (moveKeys.some((k) => field === k)) {
    const m = memberById(run, change.member);
    if (m) return moveIssue(run, m, moveList({ ...m.details, [field]: text }));
  }
  if (field === "metLevel" && !inRange(text, 1, schema.maxLevel))
    return "Met level must be between 1 and 100.";
  if (field === "tradedFor" && !names.has(text)) return "Choose a Pokémon from Red’s Pokédex.";
  if (field === "ball" && !schema.balls.includes(text)) return "Choose a ball available in Red.";
  if (field === "method" && !schema.methods.includes(text))
    return "Choose an encounter method from Red.";
  if (field === "met" && !schema.locations.includes(text)) return "Choose a location from Red.";
  if (field.endsWith(" IV") && !inRange(text, 0, schema.maxDV)) return "DVs range from 0 to 15.";
  if (field.endsWith(" EV") && !inRange(text, 0, schema.maxStatExperience))
    return "Stat experience ranges from 0 to 65,535.";
  if (field.endsWith(" Stat") && !inRange(text, 1, 999)) return "Enter a stat from 1 to 999.";
}
