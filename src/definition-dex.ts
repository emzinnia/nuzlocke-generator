import charts from "../data/generated/matchups.json" with { type: "json" };
import national from "../data/core/pokemon.json" with { type: "json" };
import { expect, fields, label, labels, list, unique, within } from "./definition-validation.ts";
import { moveID, moveType } from "./move-catalog.ts";
import { searchKey } from "./utils/pokemon.ts";
import type { GameDefinition } from "./game-definition.ts";
import { gameLearnsets, speciesOf } from "./compatibility.ts";
import { nextSpecies } from "./evolution-tables.ts";
import { speciesTypes } from "./species-types.ts";
import type { Game, GameInput, GameChoice } from "./games.ts";
import type { TypeMatrix } from "./hacks.ts";

export type DexMove = {
  name: string; type: string; category: "Physical" | "Special" | "Status"; power: number; accuracy: number; pp: number;
};
export type DexSpecies = {
  name: string;
  form?: string;
  number?: number;
  types?: string[];
  baseStats?: { hp: number; atk: number; def: number; spa: number; spd: number; spe: number };
  abilities?: string[];
  moves?: string[];
  levelMoves?: { level: number; move: string }[];
  evolutions?: { species: string; method?: string }[];
};
export type DefinitionDex = {
  mode: "extend" | "only";
  species?: DexSpecies[];
  moves?: DexMove[];
  items?: string[];
  types?: { name: string; color: string }[];
  matchups?: { attack: string; defense: string; factor: number }[];
};
export const fullName = ({ name, form }: Pick<DexSpecies, "name" | "form">) => form ? name + " (" + form + ")" : name;
const baseChart = (gen: number) => charts[gen < 2 ? 1 : gen < 6 ? 2 : 6];
const standard = new Map(national.map((name) => [searchKey(name), name]));
const statKeys = ["hp", "atk", "def", "spa", "spd", "spe"] as const;
const ensureType = (name: unknown, known: Set<string>, where: string) => {
  label(name, where + " type", 20);
  expect(known.has(name), "Unknown type “" + name + "” in " + where + ".");
};
function checkTypes(value: Record<string, unknown>, gen: number) {
  const known = new Set(Object.keys(baseChart(gen)));
  const keys = new Set([...known].map(searchKey));
  if ("types" in value) {
    list(value.types, "Types", 20);
    const extra = new Set<string>();
    for (const type of value.types) {
      fields(type, "Type", ["name", "color"]);
      label(type.name, "type name", 20);
      expect(/^[A-Za-z][a-zA-Z ]*$/.test(type.name) && type.name !== "None", "Use a type name such as Light.");
      unique(extra, searchKey(type.name), "type “" + type.name + "”");
      if (!known.has(type.name)) unique(keys, searchKey(type.name), "type name");
      known.add(type.name);
      expect(typeof type.color === "string" && /^#[0-9a-f]{6}$/i.test(type.color),
        "Use a six-digit hex color for " + type.name + ".");
    }
  }
  if ("matchups" in value) {
    list(value.matchups, "Type matchups", 1600);
    const seen = new Set<string>();
    for (const row of value.matchups) {
      fields(row, "Type matchup", ["attack", "defense", "factor"]);
      ensureType(row.attack, known, "attack");
      ensureType(row.defense, known, "defense");
      unique(seen, row.attack + "/" + row.defense, "type matchup");
      expect(row.factor === 0 || row.factor === 0.5 || row.factor === 1 || row.factor === 2,
        "Choose a type multiplier of 0, 0.5, 1 or 2.");
    }
  }
  return known;
}

function checkMoves(value: Record<string, unknown>, types: Set<string>) {
  const seen = new Set<string>();
  if ("moves" in value) {
    list(value.moves, "Move definitions", 1500);
    for (const move of value.moves) {
      fields(move, "Move", ["name", "type", "category", "power", "accuracy", "pp"]);
      label(move.name, "move name");
      expect(/^[a-z0-9 .'’-]+$/i.test(move.name), "Use letters, digits, spaces, dots, apostrophes or dashes in a move name.");
      unique(seen, moveID(move.name), "move “" + move.name + "”");
      ensureType(move.type, types, move.name);
      expect(["Physical", "Special", "Status"].includes(String(move.category)) && typeof move.category === "string",
        move.name + " needs a Physical, Special or Status category.");
      within(move.power, move.name + " power", 0, 999);
      within(move.accuracy, move.name + " accuracy", 0, 100);
      within(move.pp, move.name + " PP", 1, 64);
      expect(move.category !== "Status" || move.power === 0, "Use 0 power for a status move.");
    }
  }
  return seen;
}

function checkSpecies(row: unknown, types: Set<string>, knownMoves: Set<string>, gen: number) {
  fields(row, "Pokémon", ["name", "form", "number", "types", "baseStats", "abilities", "moves", "levelMoves", "evolutions"]);
  label(row.name, "Pokémon name");
  const name = row.name;
  expect(!/[|]/.test(name), "Remove the bar in " + name + ".");
  expect(!/[()]/.test(name), "Give " + name + " a separate form field.");
  const canonical = standard.get(searchKey(name));
  expect(!canonical || canonical === name, "Use the spelling “" + canonical + "” for " + name + ".");
  if ("form" in row) {
    label(row.form, name + " form");
    expect(!/[()]/.test(row.form) && name.length + row.form.length + 3 <= 32,
      "Shorten the form name for " + name + " to fit a catch.");
  }
  if ("number" in row) within(row.number, name + " number", 1, 99999);
  if ("types" in row) {
    labels(row.types, name + " types", 2);
    for (const type of row.types) ensureType(type, types, name);
  }
  if ("baseStats" in row) {
    fields(row.baseStats, name + " stats", [...statKeys]);
    for (const key of statKeys) within(row.baseStats[key], name + " " + key, 1, 255);
  }
  if (!canonical && !row.form) expect(row.types && row.baseStats, "Supply types and stats for " + name + ".");
  if ("abilities" in row) labels(row.abilities, name + " abilities", 8, 0);
  const checkMove = (move: unknown) => {
    label(move, name + " move");
    expect(knownMoves.has(moveID(move)) || moveType(move, gen), "Define “" + move + "” before giving it to " + name + ".");
  };
  if ("moves" in row) {
    labels(row.moves, name + " moves", 1000, 0);
    for (const move of row.moves) checkMove(move);
  }
  if ("levelMoves" in row) {
    list(row.levelMoves, name + " level moves", 512, 0);
    let last = 0;
    for (const pair of row.levelMoves) {
      fields(pair, name + " level move", ["level", "move"]);
      within(pair.level, name + " move level", 0, 100);
      expect(pair.level >= last, "List " + name + " moves in level order.");
      last = pair.level;
      checkMove(pair.move);
    }
  }
  if ("evolutions" in row) {
    list(row.evolutions, name + " evolutions", 32, 0);
    const targets = new Set<string>();
    for (const evolution of row.evolutions) {
      fields(evolution, name + " evolution", ["species", "method"]);
      label(evolution.species, "evolution name");
      unique(targets, searchKey(evolution.species), "evolution for " + name);
      if ("method" in evolution) label(evolution.method, "evolution requirement", 100);
    }
  }
}

const native = new Map<Game, Set<string>>();
function nativeNames(game: Game) {
  let names = native.get(game);
  if (!names) {
    const keys = [...gameLearnsets(game).keys()];
    native.set(game, (names = new Set([...keys, ...keys.map(speciesOf)])));
  }
  return names;
}

// Resolve inherited entries before validating references. This catches cycles
// made from both a new edge and an existing evolution in the base game.
function roster(dex: DefinitionDex, game: Game) {
  const names = new Set(dex.mode === "extend" ? nativeNames(game) : []);
  for (const row of dex.species ?? []) names.add(fullName(row));
  const graph = new Map<string, string[]>();
  for (const name of names) {
    if (name !== speciesOf(name)) continue;
    const list = Object.hasOwn(nextSpecies, name) ? nextSpecies[name] : [];
    graph.set(name, list.filter((next) => names.has(next)));
  }
  for (const row of dex.species ?? []) {
    if (row.evolutions && !row.form) graph.set(row.name, row.evolutions.map((e) => e.species));
  }
  return { names, graph };
}

export function checkDex(value: unknown, gen: number, game: Game): asserts value is DefinitionDex {
  expect(gen >= 2, "Choose a Gen II or later base for a custom Pokédex.");
  fields(value, "Dex", ["mode", "species", "moves", "items", "types", "matchups"]);
  expect(value.mode === "extend" || value.mode === "only", "Choose extend or only for dex.mode.");
  expect(Object.keys(value).length > 1, "Add some changes to this Pokédex.");
  const types = checkTypes(value, gen);
  const moves = checkMoves(value, types);
  if ("items" in value) labels(value.items, "Items", 2000);
  if (value.mode === "only" || "species" in value) {
    list(value.species, "Pokémon", 2400);
    const keys = new Set<string>();
    const rows = value.species as DexSpecies[];
    for (const row of rows) {
      checkSpecies(row, types, moves, gen);
      unique(keys, searchKey(fullName(row)), "Pokémon “" + fullName(row) + "”");

    }
    const { names, graph } = roster(value as DefinitionDex, game);
    const present = (name: string) => names.has(name) && name === speciesOf(name);
    const byName = new Map(rows.filter((row) => !row.form).map((row) => [row.name, row]));
    for (const row of rows) {
      expect(present(row.name), "Add the base species for " + fullName(row) + ".");
      if (!row.types && !(row.form && byName.get(row.name)?.types)) {
        for (const type of speciesTypes(row.name, gen, row.form)) ensureType(type, types, fullName(row));
      }
      for (const { species } of row.evolutions ?? []) {
        expect(present(species), "Add " + species + " before using it as an evolution.");
        expect(species !== row.name, "A Pokémon cannot evolve into itself.");
        if (row.form) graph.get(row.name)!.push(species);
      }
    }
    const path = new Set<string>(), done = new Set<string>();
    const visit = (name: string) => {
      if (done.has(name)) return;
      expect(!path.has(name), "Evolution loop at " + name + ".");
      expect(path.size < 32, "Check the length of " + name + "’s evolution family.");
      path.add(name);
      for (const next of graph.get(name) ?? []) visit(next);
      path.delete(name);
      done.add(name);
    };
    for (const name of graph.keys()) visit(name);
  }
}

export function checkRoster(def: GameDefinition, gen: number) {
  const dex = def.dex!;
  const { names } = roster(dex, def.base);
  const moves = new Set(dex.moves?.map((m) => moveID(m.name)));
  function known(name: string, where: string) {
    expect(names.has(name), "Add “" + name + "” to the Pokédex before using it in " + where + ".");
  }
  for (const { species } of def.starters) known(species, "starters");
  for (const step of def.steps) {
    if ("encounters" in step) {
      for (const row of step.encounters) {
        known(row.species, step.area);
        for (const give of row.give ?? []) known(give, step.area);
      }
    } else {
      for (const mon of step.team) {
        known(mon.species, step.trainer + "’s team");
        for (const move of mon.moves ?? [])
          expect(moves.has(moveID(move)) || moveType(move, gen), "Add “" + move + "” to " + step.trainer + "’s moves.");
      }
    }
  }
}

// Each editor-owned definition is immutable for the life of its game revision. Using the
// object as the key keeps different editions separate and releases old tables with the run.
function index(def: GameDefinition, gen: number) {
  const dex = def.dex!;
  const rows = dex.species ?? [];
  const species = new Map(rows.map((row) => [searchKey(fullName(row)), row]));
  for (const row of rows) {
    if (row.form) species.set(searchKey(fullName(row)), { ...species.get(searchKey(row.name)), ...row });
  }
  const { graph } = roster(dex, def.base);
  const parents = new Map<string, string>();
  for (const row of rows)
    for (const target of row.evolutions ?? []) if (!parents.has(target.species)) parents.set(target.species, row.name);
  for (const [from, list] of graph)
    for (const to of list) if (!parents.has(to)) parents.set(to, from);
  const choice: GameChoice = { game: def.base, customGame: { definition: def, gen, name: def.name } };
  const forms = new Map<string, string[]>();
  const numbers = new Map<string, number>();
  for (const row of rows) {
    if (row.number) numbers.set(searchKey(fullName(row)), row.number);
    if (row.form) forms.set(row.name, [...(forms.get(row.name) ?? []), row.form]);
  }
  const palette = Object.fromEntries((dex.types ?? []).map((t) => [t.name, t.color]));
  const base: TypeMatrix = baseChart(gen);
  const types = [...new Set([...Object.keys(base), ...Object.keys(palette)])];
  const chart: TypeMatrix = Object.fromEntries(types.map((attack) => [attack, Object.fromEntries(
    types.map((defense) => [defense, base[attack]?.[defense] ?? 1]))]));
  for (const { attack, defense, factor } of dex.matchups ?? []) chart[attack][defense] = factor;
  const moves = new Map((dex.moves ?? []).map((m) => [moveID(m.name), m]));
  return {
    def, dex, choice, chart, palette, moves, numbers, forms, rows, graph, parents,
    names: rows.filter((m) => !m.form).map((m) => m.name),
    row(name: string, form?: string) {
      const id = searchKey(name);
      return (form && species.get(id + searchKey(form))) || species.get(id);
    },
  };
}
const tables = new WeakMap<GameDefinition, ReturnType<typeof index>>();
export function definitionDex(game?: GameInput) {
  if (!game || typeof game === "string" || !game.customGame?.definition?.dex) return;
  const { gen, definition } = game.customGame;
  let cached = tables.get(definition);
  if (!cached) tables.set(definition, (cached = index(definition, gen)));
  return cached;
}
