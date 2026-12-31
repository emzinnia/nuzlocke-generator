import { definitionDex, fullName } from "./definition-dex.ts";
import type { GameDefinition } from "./game-definition.ts";
import type { Change } from "./library.ts";
import { games, hackOf, type Game, type GameChoice } from "./games.ts";
import type { Run, Member } from "./run.ts";
import { memberById } from "./positions.ts";
import { columns, stats, type Details, type DetailKey } from "./profile.ts";
import { moveID, moveName, shadowMoves } from "./move-catalog.ts";
import { moveList, moveKeys } from "./moves.ts";
import { evolutionOptions, evolutionsOf } from "./evolutions.ts";
import { journeyFor, splitForm } from "./journey.ts";
import { hackData, moveTypeIn } from "./hacks.ts";
import { updateIssue } from "./update.ts";
import { gameAbilities, gameItems, gameLearnsets, itemKeys, speciesOf } from "./compatibility.ts";
import { searchKey } from "./utils/pokemon.ts";
import pokemon from "../data/core/pokemon.json" with { type: "json" };
import fixedGenders from "../data/generated/fixed-genders.json" with { type: "json" };
import natures from "../data/core/natures.json" with { type: "json" };
import places from "../data/core/locations.json" with { type: "json" };
import movesByType from "../data/core/moves.json" with { type: "json" };

// A schema describes supported edits, never a destructive migration. Preserve
// values entered before activation for undo, export and returning to free edit.

// The side games without held items, abilities or eggs.
const letsGo = (game: Game) => game.startsWith("lets-go");
const legends = (game: Game) => game.startsWith("legends");
const orre = (game: Game) => game === "colosseum" || game === "xd";
const hasEggs = (game: Game) => games[game].gen > 1 && !letsGo(game) && !legends(game) && !orre(game);

// Fields the editor derives in the first two generations, where stats share values.
const derivedFields: Record<number, DetailKey[]> = { 1: ["HP IV"], 2: ["HP IV", "SpD IV", "SpD EV"] };

function fieldsFor(game: Game) {
  const { gen } = games[game];
  const fields: DetailKey[] = [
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
  if (gen > 1) fields.push("form", "gender", "shiny", "friendship");
  if (gen > 1 && !letsGo(game) && game !== "legends-arceus") fields.push("item");
  if (gen > 2) fields.push("nature");
  if (gen > 2 && !letsGo(game) && !legends(game)) fields.push("ability");
  if (hasEggs(game)) fields.push("egg");
  if (legends(game)) fields.push("alpha");
  if (game === "scarlet" || game === "violet") fields.push("teraType");
  for (const stat of stats) {
    if (gen === 1 && stat === "SpD") continue;
    for (const col of columns) {
      const key = `${stat} ${col}` as const;
      if (!derivedFields[gen]?.includes(key)) fields.push(key);
    }
  }
  return fields;
}

function trainingLabel(game: Game): "EV" | "AV" | "Effort level" | "Stat exp." {
  if (games[game].gen < 3) return "Stat exp.";
  return letsGo(game) ? "AV" : game === "legends-arceus" ? "Effort level" : "EV";
}
const basic = ["Poké", "Great", "Ultra", "Master"];
const apricorn = ["Fast", "Level", "Lure", "Heavy", "Love", "Friend", "Moon"];
const special = ["Net", "Dive", "Nest", "Repeat", "Timer", "Luxury", "Premier"];
const later = [...basic, ...special, "Dusk", "Heal", "Quick", "Cherish"];
function ballsFor(game: Game) {
  const { gen } = games[game];
  let names: string[];
  if (gen === 1) names = [...basic, "Safari"];
  else if (gen === 2) names = [...basic, ...apricorn, "Park"];
  else if (gen === 3) names = [...basic, ...special, ...(orre(game) ? [] : ["Safari"])];
  else if (letsGo(game)) names = [...basic, "Premier"];
  else if (game === "legends-arceus")
    names = ["Poké", "Great", "Ultra", "Feather", "Wing", "Jet", "Heavy", "Leaden", "Gigaton", "Origin"];
  else if (gen === 5) names = [...later, "Dream"];
  else if (gen === 6) names = later;
  else if (gen === 7) names = [...later, ...apricorn, "Beast"];
  else if (games[game].region === "Sinnoh") names = [...later, "Safari", ...(gen === 8 ? apricorn : [])];
  else if (gen === 4) names = [...later, ...apricorn, "Safari", "Sport"];
  else names = [...later, ...apricorn, "Beast", "Dream", "Safari", "Sport"];
  return names.map((name) => name + " Ball");
}

function locationsFor(game: Game) {
  const { gen, region } = games[game];
  const { encounters } = journeyFor(game);
  const found = Object.keys(encounters).filter((name) => name !== "Starter");
  if (gen === 1)
    found.push(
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
      ...(game === "red" ? [] : ["Pallet Town"]),
    );
  else {
    const lists = places.locations as Record<string, string[]>;
    const regions = [region.replaceAll(" ", ""), "Misc"];
    if (region === "Johto") regions.push("Kanto");
    if (region === "Kanto" && (gen === 3 || hackOf(game))) regions.push("Sevii");
    if (hasEggs(game)) found.push("Day Care");
    for (const name of regions) found.push(...(lists[name] ?? []));
  }
  // The encounter tables come first, so their spelling wins.
  const seen = new Set<string>();
  return found
    .filter((name) => !seen.has(searchKey(name)) && seen.add(searchKey(name)))
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
}

function gendersFor(present: Set<string>) {
  return Object.fromEntries(Object.entries(fixedGenders).filter(([name]) => present.has(name)));
}

// Sketch copies nearly any move the game has.
const unsketchable = new Set(
  ["Struggle", "Chatter", "Dark Void", "Hyperspace Fury", "Revival Blessing", "Tera Starstorm"].map(moveID),
);
function build(game: Game) {
  const { gen } = games[game];
  const lists = gameLearnsets(game);
  // Shadow Pokémon in XD each know some of 18 Shadow moves. Any of them is accepted.
  const shadow = game === "colosseum" ? ["Shadow Rush"] : game === "xd" ? shadowMoves : [];
  if (shadow.length)
    for (const methods of Object.values(journeyFor(game).encounters))
      for (const name of Object.keys(methods.Shadow ?? {}))
        for (let stages = [name]; stages.length; stages = stages.flatMap((stage) => evolutionOptions(stage)))
          for (const stage of stages) {
            const list = lists.get(stage);
            if (list && !list.includes(shadow[0])) list.push(...shadow);
          }
  if (lists.has("Smeargle"))
    lists.set("Smeargle", [
      ...new Set([...lists.values()].flat()),
    ].filter((name) => !unsketchable.has(moveID(name)) && (!shadow.includes(name) || game === "colosseum")));
  const present = new Set([...lists.keys()].map(speciesOf));
  // A hack may add Pokémon of its own, which go last.
  const species = [...pokemon.filter((name) => present.has(name)), ...[...present].filter((name) => !pokemon.includes(name))];
  const learnsets: Record<string, string[]> = {};
  for (const name of species) {
    // Some species only appear in a regional form, such as Voltorb in Hisui.
    const base = lists.get(name) ?? [...lists].flatMap(([key, list]) => (speciesOf(key) === name ? list : []));
    learnsets[name] = [...new Set(base.map((move) => moveName(move, gen)))].sort();
  }
  for (const [key, list] of lists)
    if (!Object.hasOwn(learnsets, key)) learnsets[key] = [...new Set(list.map((move) => moveName(move, gen)))].sort();
  const eggs = hasEggs(game);
  const { encounters } = journeyFor(game);
  const fields = fieldsFor(game);
  return {
    game,
    gen,
    expShareLabel: gen === 1 ? "Exp. All" : "Exp. Share",
    hiddenRules: gen === 1 ? ["shiny"] : [],
    maxLevel: 100,
    ...(gen < 3 && { maxDV: 15, maxStatExperience: 65535 }),
    maxIV: gen < 3 ? 15 : 31,
    maxEV: gen < 3 ? 65535 : letsGo(game) ? 200 : game === "legends-arceus" ? 10 : gen < 6 ? 255 : 252,
    ...(gen > 2 && !letsGo(game) && game !== "legends-arceus" && { maxTotalEV: 510 }),
    // What this game calls the values stored as IVs and EVs.
    ivLabel: gen < 3 ? ("DV" as const) : ("IV" as const),
    evLabel: trainingLabel(game),
    maxMoves: 4,
    fields,
    species,
    evolutions: Object.fromEntries(
      species.map((name) => [name, evolutionOptions(name, game).filter((next) => present.has(next))]),
    ),
    learnsets,
    ...(fields.includes("gender") && { fixedGenders: gendersFor(present) }),
    ...(fields.includes("ability") && {
      abilities: Object.fromEntries(
        [...gameAbilities(gen, game)].filter(([key]) => present.has(speciesOf(key)) && (key === speciesOf(key) || lists.has(key))),
      ),
    }),
    ...(fields.includes("item") && { items: gameItems(game) }),
    ...(fields.includes("nature") && { natures }),
    balls: ballsFor(game),
    methods: [
      ...new Set([
        ...Object.values(encounters).flatMap((area) => Object.keys(area)),
        ...(gen > 1 ? ["Gift"] : []),
        "Trade",
        ...(gen < 5 && !orre(game) ? ["Game Corner"] : []),
        ...(orre(game) || game === "legends-arceus" ? [] : ["Fossil"]),
        ...(eggs ? ["Hatched"] : []),
      ]),
    ],
    locations: locationsFor(game),
  };
}
export type Schema = ReturnType<typeof build>;
const built = new Map<Game, Schema>();
function gameSchema(game: Game) {
  let schema = built.get(game);
  if (!schema) built.set(game, (schema = build(game)));
  return schema;
}
// Extend the base game's compatibility lists without modifying its shared tables.
// With a closed roster only the named species and forms are available.
const customized = new WeakMap<GameDefinition, Schema>();
const customRules = new WeakMap<Schema, GameChoice>();
function definedSchema(def: GameDefinition, choice: GameChoice) {
  const cached = customized.get(def);
  if (cached) return cached;
  const { dex, rows, names, row: effective } = definitionDex(choice)!;
  const base = gameSchema(def.base);
  const extend = dex.mode === "extend";
  const species = [...new Set([...(extend ? base.species : []), ...names])];
  const present = new Set(species);
  const learnsets: Record<string, string[]> = extend ? { ...base.learnsets } : {};
  const abilities: Record<string, string[]> = extend ? { ...base.abilities } : {};
  const evolutions: Record<string, string[]> = {};
  for (const name of species)
    evolutions[name] = (base.evolutions[name] ?? []).filter((target) => present.has(target));
  for (const original of rows) {
    const row = effective(original.name, original.form)!;
    const key = fullName(row);
    const known = base.learnsets[key] ?? base.learnsets[row.name] ?? [];
    const levels = (row.levelMoves ?? []).map(({ move }) => move);
    learnsets[key] = [...new Set([...(row.moves ?? known), ...levels])].sort();
    const list = row.abilities ?? base.abilities?.[key] ?? base.abilities?.[row.name];
    if (list) abilities[key] = list;
    if (!row.form && row.evolutions) evolutions[key] = row.evolutions.map(({ species }) => species);
  }
  const { encounters } = journeyFor(choice);
  const schema = {
    ...base, species, learnsets, evolutions,
    ...(base.fixedGenders && { fixedGenders: gendersFor(present) }),
    ...(base.abilities && { abilities }),
    ...(base.items && { items: [...new Set([...base.items, ...(dex.items ?? [])])].sort() }),
    methods: [...new Set([...Object.values(encounters).flatMap((m) => Object.keys(m)), ...base.methods])],
    locations: def.steps.length ? Object.keys(encounters).filter((name) => name !== "Starter") : base.locations,
  };
  customRules.set(schema, { game: choice.game, customGame: choice.customGame });
  customized.set(def, schema);
  return schema;
}

export const strictGames = Object.keys(games) as Game[];
export function supportsStrict(choice: GameChoice) {
  return !choice.customGame || !!choice.customGame.definition?.dex;
}
export function schemaFor(run: GameChoice & { strict?: boolean }) {
  if (!run.strict || !supportsStrict(run)) return;
  const def = run.customGame?.definition;
  return def ? definedSchema(def, run) : gameSchema(run.game);
}

// Typed Hidden Powers, such as "Hidden Power Fire", are one move.
export const learnID = (name: string) => moveID(name).replace(/^hiddenpower.+/, "hiddenpower");
const formKeys = new WeakMap<Schema, Map<string, string>>();
// The learnset a Pokémon uses: its form's own where it has one, otherwise its species'.
function learnKey(schema: Schema, species: string, details?: Details) {
  let keys = formKeys.get(schema);
  if (!keys)
    formKeys.set(schema, (keys = new Map(Object.keys(schema.learnsets).map((key) => [searchKey(key), key]))));
  for (const form of [details?.form, details?.gender === "Female" ? "Female" : undefined]) {
    const key = form && keys.get(searchKey(species) + searchKey(form));
    if (key && speciesOf(key) === species) return key;
  }
  return species;
}
const listed = <T,>(table: Record<string, T> | undefined, key: string) =>
  table && Object.hasOwn(table, key) ? table[key] : undefined;
export function fixedGender(schema: Schema | undefined, species: string) {
  return listed(schema?.fixedGenders, species);
}

// Capture the default when making an edit, never while replaying old edits or imports.
export function withGenderDefault(run: Run, change: Change): Change {
  if (!run.strict) return change;
  if (!("action" in change)) {
    if (change.field !== "species") return change;
    const species = String(change.value);
    const gender = fixedGender(schemaFor(run), species);
    const member = memberById(run, change.member);
    if (!gender || !member || member.species === species || member.details?.gender === gender) return change;
    // Keep both field versions in the same order as the values, including
    // the species version from when the user started editing.
    const base = [change.base, member.versions.gender ?? ""].join(",");
    return {
      action: "update", id: change.id, runId: run.id, speciesEdit: true,
      members: [{ id: member.id, values: { species, gender }, base }],
    };
  }
  if (change.action !== "add" && change.action !== "log") return change;
  if (change.details?.gender || (change.action === "log" && change.entry.kind !== "catch")) return change;
  const species = change.action === "add" ? change.species : splitForm(change.entry.species!).species;
  const gender = fixedGender(schemaFor(run), species);
  return gender ? { ...change, details: { ...change.details, gender } } : change;
}

export function memberAbilities(schema: Schema, member: Pick<Member, "species" | "details">) {
  const key = learnKey(schema, member.species, member.details);
  return listed(schema.abilities, key) ?? listed(schema.abilities, member.species) ?? [];
}

export function catchAbilities(schema: Schema | undefined, member: Pick<Member, "species" | "details">) {
  const choices = schema ? [...new Set(memberAbilities(schema, member))] : [];
  return { choices, ability: choices.length === 1 ? choices[0] : "" };
}

// Values worked out from others, so nobody can enter them.
export function derived(schema: Schema, key: string, d: Details = {}) {
  if (!derivedFields[schema.gen]?.some((field) => field === key)) return;
  if (key === "HP IV") return hpDV(d);
  return d[key.replace("SpD", "SpA") as DetailKey] ?? "";
}
// Use this projection for sprites and output, never for writing the save.
export function displayMember(run: Run, member: Member): Member {
  const schema = schemaFor(run);
  if (!schema) return member;
  const gender = fixedGender(schema, member.species);
  if (!member.details && !gender) return member;
  const details: Details = {};
  for (const key of schema.fields) {
    const value = member.details?.[key];
    if (value) details[key] = value;
  }
  if (gender && !details.gender) details.gender = gender;
  for (const key of derivedFields[schema.gen] ?? []) {
    const value = derived(schema, key, details);
    if (value) details[key] = value;
  }
  return { ...member, details };
}
export function availableEvolutions(run: Run, { species, details }: Pick<Member, "species" | "details">) {
  const dex = definitionDex(run);
  if (dex) {
    const custom = dex.row(species, details?.form)?.evolutions;
    if (custom) return custom.map((e) => e.species);
    if (dex.graph.has(species) || run.strict) return evolutionsOf(dex.graph.get(species) ?? [], details?.form);
  }
  const local = hackData(run.game)?.evolutions;
  if (local) return local(species, details?.form).map(([name]) => name);
  const schema = schemaFor(run);
  const all = !schema ? evolutionOptions(species, run.game) : Object.hasOwn(schema.evolutions, species) ? schema.evolutions[species] : [];
  return evolutionsOf(all, details?.form);
}
const typedHiddenPowers = Object.keys(movesByType)
  .filter((type) => !["Normal", "Fairy", "Shadow"].includes(type))
  .map((type) => "Hidden Power " + type);
// Moves this Pokémon can learn, or every move in the game when none is given.
export function schemaMoves(schema: Schema, member?: Pick<Member, "species" | "details">) {
  const { gen, game, learnsets } = schema;
  const list = member
    ? (listed(learnsets, learnKey(schema, member.species, member.details)) ?? [])
    : [...new Set(Object.values(learnsets).flat())].sort();
  return list
    .flatMap((name) => (name === "Hidden Power" ? [name, ...typedHiddenPowers] : [name]))
    .map((name) => ({ value: name, hint: moveTypeIn(customRules.get(schema) ?? game, name, gen) }));
}
export function hpDV(d: Details) {
  const values = [d["Atk IV"], d["Def IV"], d["Spe IV"], d["SpA IV"]];
  if (values.some((v) => !v || !inRange(v, 0, 15))) return "";
  return String(values.reduce<number>((n, v) => n * 2 + (Number(v) % 2), 0));
}
function inRange(s: string, min: number, max: number) {
  return /^\d+$/.test(s) && Number(s) >= min && Number(s) <= max;
}
// Some titles already end in punctuation, such as Let’s Go, Pikachu!
const sentence = (text: string) => text + (/[!?.]$/.test(text) ? "" : ".");
const titleFor = (schema: Schema) => customRules.get(schema)?.customGame?.name ?? games[schema.game].name;
const inGame = (text: string, schema: Schema) => sentence(text + " in " + titleFor(schema));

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
  if (new Set(list.map(learnID)).size !== list.length)
    return "Choose four different moves or fewer.";
  const key = learnKey(schema, member.species, member.details);
  const allowed = new Set(listed(schema.learnsets, key)?.map(learnID));
  for (const move of list)
    if (!allowed.has(learnID(move)) || !/^[a-z0-9 .'’-]+$/i.test(move))
      return inGame(key + " can’t learn " + move, schema);
}

const regional = /^(alolan|galarian|hisuian|paldean)/i;
function formIssue(schema: Schema, member: Member, form: string) {
  const { gen, game } = schema;
  const custom = definitionDex(customRules.get(schema));
  if (custom && learnKey(schema, member.species, { form }) !== member.species) return;
  const wrong =
    custom?.dex.mode === "only" ||
    (regional.test(form) &&
      learnKey(schema, member.species, { form }) === member.species) ||
    (/^mega\b/i.test(form) && gen !== 6 && gen !== 7 && game !== "legends-za" && hackOf(game)?.engine !== "radical-red") ||
    (/^primal\b/i.test(form) && gen !== 6 && gen !== 7 && hackOf(game)?.engine !== "radical-red") ||
    (/gigantamax/i.test(form) && game !== "sword" && game !== "shield");
  return wrong ? inGame(`${member.species} has no ${form} form`, schema) : undefined;
}

export function strictIssue(run: Run, change: Change): string | undefined {
  const schema = schemaFor(run);
  if (!schema) return;
  const title = titleFor(schema);
  const missing = sentence("Choose a Pokémon available in " + title);
  if ("action" in change) {
    if (change.action === "log" && change.entry.kind === "catch" && change.details) {
      const { species, form } = splitForm(change.entry.species!);
      return detailIssues(run, species, change.entry.level!, {
        ...change.details, ...(form && { form }),
      }).issues[0];
    }
    if (change.action === "add") {
      if (!schema.species.includes(change.species)) return missing;
      if (change.level && change.level > schema.maxLevel) return "Level must be between 1 and 100.";
      return change.details && detailIssues(run, change.species, change.level ?? 1, change.details).issues[0];
    }
    if (change.action === "update") return updateIssue(run, change);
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
  const member = memberById(run, change.member);
  if (field === "species") {
    const species = String(value);
    if (!schema.species.includes(species)) return missing;
    if (member && moveIssue(run, { ...member, species }, moveList(member.details)))
      return "Remove incompatible moves before changing species.";
    return;
  }
  if (field === "slot" || field === "cause" || field === "name") return;
  if (!schema.fields.includes(field)) return sentence("That field is unavailable in Pokémon " + title);
  const text = String(value);
  if (field === "form" || field === "gender") {
    if (!member) return;
    const issue = field === "form" && text && formIssue(schema, member, text);
    if (issue) return issue;
    const next = { ...member, details: { ...member.details, [field]: text } };
    // Entries from before strict mode shouldn't block a correction that doesn't affect moves.
    if (
      learnKey(schema, member.species, next.details) !== learnKey(schema, member.species, member.details) &&
      moveIssue(run, next, moveList(member.details))
    )
      return `Remove incompatible moves before changing ${field}.`;
    return;
  }
  if (value === "") return;
  if (moveKeys.some((k) => field === k)) {
    if (member) return moveIssue(run, member, moveList({ ...member.details, [field]: text }));
  }
  // Eggs count as met at level 0 or 1, depending on the generation.
  const lowest = schema.fields.includes("egg") ? 0 : 1;
  if (field === "metLevel" && !inRange(text, lowest, schema.maxLevel))
    return `Met level must be between ${lowest} and 100.`;
  if (field === "tradedFor" && !schema.species.includes(text)) return missing;
  if (field === "ball" && !schema.balls.includes(text))
    return sentence("Choose a ball available in " + title);
  if (field === "method" && !schema.methods.includes(text))
    return sentence("Choose an encounter method from " + title);
  if (field === "met" && !schema.locations.includes(text))
    return sentence("Choose a location from " + title);
  if (field === "nature" && !natures.includes(text)) return "Choose one of the 25 natures.";
  if (field === "ability" && member) {
    const list = memberAbilities(schema, member);
    if (list.length && !list.includes(text))
      return inGame(`${member.species} can’t have ${text}`, schema);
  }
  // The item list isn't complete, so only turn away items known to be from other games.
  if (field === "item") {
    const key = searchKey(text);
    if (itemKeys.has(key) && !schema.items?.some((name) => searchKey(name) === key))
      return sentence(text + " isn’t available in " + title);
  }
  if (field === "friendship" && !inRange(text, 0, 255)) return "Friendship ranges from 0 to 255.";
  if (field === "teraType" && (text === "Shadow" || (text !== "Stellar" && !Object.hasOwn(movesByType, text))))
    return "Choose a Tera type.";
  if (field.endsWith(" IV") && !inRange(text, 0, schema.maxIV))
    return `${schema.ivLabel}s range from 0 to ${schema.maxIV}.`;
  if (field.endsWith(" EV")) {
    const { maxEV, maxTotalEV, evLabel } = schema;
    if (!inRange(text, 0, maxEV))
      return evLabel === "Stat exp."
        ? "Stat experience ranges from 0 to 65,535."
        : `${evLabel}s range from 0 to ${maxEV}.`;
    const before = Number(member?.details?.[field]) || 0;
    if (maxTotalEV && member && Number(text) > before) {
      const others = stats.reduce((sum, stat) => {
        const key = `${stat} EV` as const;
        return sum + (key === field ? 0 : Number(member.details?.[key]) || 0);
      }, 0);
      if (others + Number(text) > maxTotalEV) return `EVs can’t total more than ${maxTotalEV}.`;
    }
  }
  if (field.endsWith(" Stat") && !inRange(text, 1, 999)) return "Enter a stat from 1 to 999.";
}

// Fill in a new Pokémon one field at a time, leaving out what a strict run's game doesn't allow.
export function detailIssues(run: Run, species: string, level: number, details: Details) {
  if (!schemaFor(run)) return { details, issues: [] };
  const id = "pidgey";
  const member: Member = { id, species, name: species, level, slot: 0, versions: { name: "", level: "", slot: "", species: "" } };
  const kept: Details = {};
  const issues: string[] = [];
  // Form and gender decide which moves and abilities fit.
  const keys = Object.keys(details) as DetailKey[];
  const first = ["form", "gender"];
  for (const key of [...keys.filter((k) => first.includes(k)), ...keys.filter((k) => !first.includes(k))]) {
    const value = details[key]!;
    const edit = { id, runId: run.id, member: id, field: key, value, base: "" };
    const issue = strictIssue({ ...run, members: [{ ...member, details: { ...kept } }] }, edit);
    if (issue) issues.push(issue);
    else kept[key] = value;
  }
  return { details: kept, issues: [...new Set(issues)] };
}
