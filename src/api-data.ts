import { typeColors } from "./utils/type-color.ts";
import { schemaFor, gameSchemas, redMoves } from "./game-schema.ts";
import { games, rosterGen } from "./games.ts";
import { ruleLabels, classicRules, packages } from "./rulesets.ts";
import { flags, labels } from "./profile.ts";
import { trainerFields, portraits } from "./trainer.ts";
import { team, type Run } from "./run.ts";
import { layouts, streamDefaults } from "./stream.ts";
import { styles, wallpapers } from "./box.ts";
import { presets, fieldGroups } from "./themes/theme.ts";
import { nextSpecies } from "./evolutions.ts";
import {
  badges,
  encounters,
  starters,
  steps,
  levelCap,
  progress,
  trainers,
  teamAt,
} from "./red/journey.ts";
import { ApiError, object } from "./api.ts";
import { sheetFields, sheetGroups, type SheetSort } from "./spreadsheet.ts";
import species from "../data/core/pokemon.json" with { type: "json" };
import { moveChoices } from "./move-catalog.ts";
import { speciesTypes } from "./species-types.ts";

export function catalog() {
  const { number: _, ...details } = labels;
  return {
    games,
    starters: { red: starters, other: team.map((m) => m.species) },
    strictGames: Object.keys(gameSchemas),
    trainerFields,
    portraits,
    details,
    flags,
    styles,
    wallpapers,
    ruleLabels,
    classicRules,
    packages,
    presets,
    fieldGroups,
    typeColors: { ...typeColors },
    stream: { layouts, defaults: streamDefaults() },
    spreadsheet: { fields: sheetFields, directions: ["asc", "desc"] },
    species,
    evolutions: nextSpecies,
  };
}
export function roster(run: Run) {
  const gen = rosterGen(run);
  const schema = schemaFor(run);
  return {
    gen,
    ...(schema && { schema }),
    species: (schema?.species ?? species).map((name, i) => ({
      name,
      number: i + 1,
      types: speciesTypes(name, gen),
    })),
    moves: schema ? redMoves() : moveChoices(gen, run.game === "legends-za" && gen === 9),
  };
}
export function readSheetSort(input: unknown): SheetSort | null {
  object(input, ["by", "direction"]);
  const { by, direction = "asc" } = input;
  if (by === undefined && input.direction === undefined) return null;
  const field = sheetFields.find((key) => key === by);
  if (!field || (direction !== "asc" && direction !== "desc"))
    throw new ApiError("Choose name, species or level and a direction of asc or desc.", 422);
  return { by: field, direction };
}

export function spreadsheet(run: Run, sort: SheetSort | null) {
  return {
    revision: run.revision,
    sort: sort && { ...sort },
    groups: sheetGroups(run, sort).map(({ id, name, members }) => ({
      id,
      name,
      members: members.map(({ id, name, species, level }) => ({ id, name, species, level })),
    })),
  };
}

export function guide(run: Run) {
  if (run.game !== "red" || run.customGame)
    throw new ApiError("The guided timeline requires Red.", 422);
  const { done, starter, next, nextBoss } = progress(run.journal ?? []);
  const preview = starter ?? starters[0];
  return {
    next,
    starter,
    preview,
    nextBoss,
    cap: nextBoss && levelCap(nextBoss),
    earned: Object.entries(badges)
      .filter(([name]) => done.has(name))
      .map(([, badge]) => badge),
    steps: steps.map((step) => ({
      step,
      complete: done.has(step),
      badge: badges[step as keyof typeof badges],
      encounters: encounters[step],
      opponents: trainers[step] ? teamAt(step, preview) : undefined,
    })),
  };
}
