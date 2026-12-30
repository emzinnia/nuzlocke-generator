import { games, hackOf, isGame, type Game, type GameChoice } from "./games.ts";
import { checkDex, checkRoster, type DefinitionDex } from "./definition-dex.ts";
import { byteSize, expect, fields, label, labels, list, unique, within } from "./definition-validation.ts";
import { searchKey } from "./utils/pokemon.ts";
import { ApiError } from "./api-input.ts";
import natures from "../data/core/natures.json" with { type: "json" };

export type Starter = { species: string; level: number };
export type Encounter = {
  method: string;
  species: string;
  levels: number[];
  rate?: number;
  give?: string[];
};
export type Opponent = Starter & {
  moves?: string[];
  ability?: string;
  item?: string;
  nature?: string;
  ivs?: number[];
  evs?: number[];
};
export type AreaStep = { area: string; encounters: Encounter[]; optional?: boolean };
export type FightStep = {
  trainer: string;
  team: Opponent[];
  area?: string;
  badge?: string;
  cap?: number | null;
  double?: boolean;
  optional?: boolean;
};
export type DefinitionMap = {
  name: string;
  width: number;
  height: number;
  trail?: boolean;
  places: { area: string; x: number; y: number; kind?: "town" | "spot" }[];
};
export type GameDefinition = {
  format: "nuzlocke.game";
  schema: 1 | 2;
  dex?: DefinitionDex;
  id: string;
  name: string;
  version: string;
  base: Game;
  by?: string;
  region?: string;
  mode?: string;
  notes?: string;
  starters: Starter[];
  steps: (AreaStep | FightStep)[];
  maps?: DefinitionMap[];
};

function checkStarter(entry: Record<string, unknown>, where: string) {
  label(entry.species, where + " Pokémon");
  within(entry.level, where + " level", 1, 100);
}

function checkOpponent(value: unknown, where: string) {
  fields(value, where, ["species", "level", "moves", "ability", "item", "nature", "ivs", "evs"]);
  checkStarter(value, where);
  if ("moves" in value) labels(value.moves, where + " moves", 4);
  for (const key of ["ability", "item", "nature"])
    if (key in value) label(value[key], where + " " + key);
  if ("nature" in value) expect(natures.includes(String(value.nature)), "Unknown nature in " + where + ".");
  for (const key of ["ivs", "evs"]) {
    if (!(key in value)) continue;
    const stats = value[key];
    list(stats, where + " " + key, 6, 6);
    for (const n of stats) within(n, where + " " + key, 0, key === "ivs" ? 31 : 255);
  }
}

function checkEncounters(rows: unknown, area: string) {
  list(rows, area + " encounters", 512);
  const methods = new Map<string, { name: string; names: Set<string>; total: number; rated: number }>();
  for (const [i, value] of rows.entries()) {
    const where = area + ", encounter " + (i + 1);
    fields(value, where, ["method", "species", "levels", "rate", "give"]);
    label(value.method, where + " method", 60);
    label(value.species, where + " Pokémon");
    const key = searchKey(value.method);
    const group = methods.get(key) ?? { name: value.method, names: new Set(), total: 0, rated: 0 };
    expect(group.name === value.method, "Use the same spelling for " + group.name + " in " + area + ".");
    unique(group.names, searchKey(value.species), where + " Pokémon for " + group.name);
    methods.set(key, group);
    list(value.levels, where + " levels", 100);
    let last = 0;
    for (const level of value.levels) {
      within(level, where + " level", 1, 100);
      expect(level > last, "List " + where + " levels once each, lowest first.");
      last = level;
    }
    if ("rate" in value) {
      expect(typeof value.rate === "number" && value.rate > 0 && value.rate <= 100, "Check the percentage for " + where + ".");
      group.total += value.rate;
      group.rated++;
    }
    if ("give" in value) {
      expect(value.method === "Trade", "Only trades have a requested Pokémon.");
      labels(value.give, where + " trade requests", 8);
    }
  }
  for (const { name, names, total, rated } of methods.values())
    expect(!rated || (rated === names.size && Math.abs(total - 100) < 0.01),
      area + " · " + name + " rates must total 100%. Leave all rates blank if unknown.");
}

function checkMaps(maps: unknown, areas: Set<string>) {
  list(maps, "Maps", 12);
  const seen = new Set<string>();
  const names = new Set<string>();
  for (const map of maps) {
    fields(map, "Map", ["name", "width", "height", "trail", "places"]);
    label(map.name, "map name", 48);
    unique(names, searchKey(map.name), "map name");
    within(map.width, "Map width", 4, 48);
    within(map.height, "Map height", 4, 40);
    if ("trail" in map) expect(typeof map.trail === "boolean", "Map trail must be true or false.");
    list(map.places, map.name + " places", 100);
    const positions = new Set<string>();
    for (const point of map.places) {
      fields(point, map.name + " place", ["area", "x", "y", "kind"]);
      label(point.area, "map area", 80);
      expect(areas.has(point.area), "Add “" + point.area + "” to the encounters before mapping it.");
      unique(seen, point.area, "map location for " + point.area);
      within(point.x, point.area + " X", 0, map.width - 1);
      within(point.y, point.area + " Y", 0, map.height - 1);
      unique(positions, point.x + "," + point.y, "position on " + map.name);
      if ("kind" in point) expect(point.kind === "town" || point.kind === "spot", "Choose town or spot.");
    }
  }
}

// The same validator runs before preview, editing, storing, syncing and opening a portable save.
export function checkDefinition(value: unknown): asserts value is GameDefinition {
  fields(value, "Definition", ["format", "schema", "id", "name", "version", "base", "by", "region", "mode",
    "notes", "starters", "steps", "maps", "dex"]);
  expect(value.format === "nuzlocke.game" && (value.schema === 1 || value.schema === 2),
    "Choose a nuzlocke.game definition with schema 1 or 2.");
  expect((value.schema === 2) === ("dex" in value), "Use schema 2 with a Pokédex or schema 1 without one.");
  expect(isGame(value.base) && !hackOf(value.base), "Choose a standard base game.");
  label(value.id, "game ID", 64);
  expect(/^[a-z0-9]+(-[a-z0-9]+)*$/.test(value.id), "Use lowercase letters, numbers and single hyphens for the game ID.");
  label(value.name, "game name", 48);
  label(value.version, "version");
  for (const name of ["by", "region", "mode", "notes"])
    if (name in value) label(value[name], name, name === "notes" ? 480 : 64);
  const custom = value.schema === 2;
  if (custom) checkDex(value.dex, games[value.base].gen, value.base);
  list(value.starters, "Starters", 64, custom ? 0 : 1);
  const starters = new Set<string>();
  for (const entry of value.starters) {
    fields(entry, "Starter", ["species", "level"]);
    checkStarter(entry, "Starter");
    unique(starters, searchKey(String(entry.species)), "starter");
  }
  list(value.steps, "Guide steps", 768, custom ? 0 : 1);
  expect(!!value.steps.length === !!value.starters.length, "Include both starters and guide steps, or leave both empty.");
  const areas = new Set<string>();
  const badges = new Set<string>();
  const seen = new Set(["starter", "dead"]);
  const locations = new Set<string>();
  for (const [i, entry] of value.steps.entries()) {
    const where = "Step " + (i + 1);
    fields(entry, where, ["trainer", "team", "area", "cap", "badge", "double", "optional", "encounters"]);
    if ("optional" in entry) expect(typeof entry.optional === "boolean", where + " optional must be true or false.");
    if ("trainer" in entry) {
      expect(!("encounters" in entry), "Use separate steps for encounters and fights.");
      label(entry.trainer, where + " trainer", 60);
      unique(seen, searchKey(entry.trainer), "step “" + entry.trainer + "”");
      list(entry.team, entry.trainer + " team", 6);
      for (const [n, mon] of entry.team.entries()) checkOpponent(mon, entry.trainer + " slot " + (n + 1));
      if ("area" in entry) {
        label(entry.area, where + " area", 80);
        locations.add(entry.area);
      }
      if ("badge" in entry) {
        label(entry.badge, where + " badge", 40);
        unique(badges, searchKey(entry.badge), "badge");
      }
      if ("cap" in entry && entry.cap !== null) within(entry.cap, where + " cap", 1, 100);
      if ("double" in entry) expect(typeof entry.double === "boolean" && (!entry.double || games[value.base].gen >= 3),
        "Double battles require a base game in Gen III or later.");
    } else {
      fields(entry, where, ["area", "encounters", "optional"]);
      label(entry.area, where + " area", 80);
      unique(seen, searchKey(entry.area), "step “" + entry.area + "”");
      areas.add(entry.area);
      checkEncounters(entry.encounters, entry.area);
    }
  }
  for (const area of locations) expect(areas.has(area), "Unknown trainer location “" + area + "”.");
  if ("maps" in value) checkMaps(value.maps, areas);
  if (custom) checkRoster(value as GameDefinition, games[value.base].gen);
  byteSize(value);
}

export function gameDefinition(choice: GameChoice) {
  if (!choice.customGame?.definition) throw new ApiError("This run has no custom game file.", 404);
  return structuredClone(choice.customGame.definition);
}

export function previewDefinition(value: unknown) {
  checkDefinition(value);
  const definition = structuredClone(value);
  const { base, name, steps, starters, maps } = definition;
  const choice: GameChoice = { game: base, customGame: { name, gen: games[base].gen, definition } };
  return {
    choice,
    summary: {
      ...(definition.dex && { dex: {
        mode: definition.dex.mode,
        species: definition.dex.species?.filter((s) => !s.form).length ?? 0,
        forms: definition.dex.species?.filter((s) => s.form).length ?? 0,
        moves: definition.dex.moves?.length ?? 0,
        types: definition.dex.types?.length ?? 0,
      } }),
      starters: starters.map((m) => m.species),
      areas: steps.filter((s) => "encounters" in s).length,
      trainers: steps.filter((s) => "trainer" in s).length,
      badges: steps.flatMap((s) => "trainer" in s && s.badge ? [s.badge] : []),
      maps: maps?.length ?? 0,
    },
  };
}
