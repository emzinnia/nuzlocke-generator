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
import { ApiError } from "./api.ts";
import species from "../reference/pokemon.json" with { type: "json" };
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
