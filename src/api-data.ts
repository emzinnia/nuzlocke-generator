import { layoutFormat, exampleLayout, exampleMemoryLayout } from "./rom/layout.mjs";
import { randomizerFormat } from "./rom/randomizer.mjs";
import { romReader } from "./rom/integration.ts";
import { gameDraft } from "./creator/template.ts";
import dexExample from "../data/example.dex.game.json" with { type: "json" };
import { definitionDex } from "./definition-dex.ts";
import exampleGame from "../data/example.game.json" with { type: "json" };
import { maxDefinitionBytes } from "./definition-validation.ts";
import { bulkFields } from "./api-bulk.ts";
import { learnedMoves } from "./learned-moves.ts";
import { catchMoves } from "./level-moves.ts";
import { maxPartySize, partyLimit, partySize, validName, isLevel } from "./utils/pokemon.ts";
import { resultEvents } from "./result-events.ts";
import { journalText } from "./journal.ts";
import { routeOf } from "./route.ts";
import { typeColors } from "./utils/type-color.ts";
import { catchAbilities, schemaFor, schemaMoves, strictGames } from "./game-schema.ts";
import { games, rosterGen, type Game } from "./games.ts";
import { ruleLabels, classicRules, maxWording, packages } from "./rulesets.ts";
import { randomizer } from "./randomize.ts";
import { flags, labels } from "./profile.ts";
import { trainerFields, portraits } from "./trainer.ts";
import { team, type Run } from "./run.ts";
import { layouts, streamDefaults } from "./stream.ts";
import { profileFormat } from "./game-profiles/profile.ts";
import { styles, wallpapers } from "./box.ts";
import { presets, fieldGroups, fonts, maxThemeCss } from "./themes/theme.ts";
import { densities, headers, palettes, timelineDefaults, timelineLayouts, timelineParts, timelineWidths } from "./themes/timeline-style.ts";
import { nextSpecies } from "./evolutions.ts";
import { awardAt, defaultVariant, isGuided, journeyFor, levelCap, progress, teamAt, usesLinkedStarter, variants } from "./journey.ts";
import { ApiError, object } from "./api.ts";
import { sheetFields, sheetGroups, type SheetSort } from "./spreadsheet.ts";
import { mapOf, mapsFor } from "./area-map.ts";
import { areaCounts, areasFor, dupesClause } from "./areas.ts";
import { trainersAt } from "./area-trainers.ts";
import { checkpointsFor } from "./checkpoints.ts";
import { customTypes } from "./custom-types.ts";
import { QueryError, searchRoster } from "./search.ts";
import species from "../data/core/pokemon.json" with { type: "json" };
import { hackData, movesIn, typesIn } from "./hacks.ts";
import { dexIndex, rosterNames } from "./dex.ts";

export function catalog() {
  const { number: _, ...details } = labels;
  return {
    games,
    gameProfile: { ...profileFormat },
    partyLayouts: { ...layoutFormat, example: exampleLayout(), memoryExample: exampleMemoryLayout() },
    gameDefinitions: { format: "nuzlocke.game", schema: 1, schemas: [1, 2], maxBytes: maxDefinitionBytes, example: exampleGame, dexExample, draft: gameDraft, romReader, randomizer: randomizerFormat },
    starters: { red: journeyFor("red").starters, other: team.map((m) => m.species) },
    gameStarters: Object.fromEntries(
      (Object.keys(games) as Game[]).map((game) => [game, journeyFor(game).starters]),
    ),
    strictGames,
    trainerFields,
    portraits,
    details,
    flags,
    bulkFields: [...bulkFields],
    styles,
    wallpapers,
    ruleLabels,
    classicRules,
    randomizer,
    maxWording,
    packages,
    presets,
    timeline: {
      defaults: timelineDefaults, layouts: timelineLayouts, densities, headers, palettes,
      widths: timelineWidths, fonts: Object.keys(fonts), parts: timelineParts, maxCss: maxThemeCss,
    },
    fieldGroups,
    typeColors: { ...typeColors },
    stream: { layouts, defaults: streamDefaults() },
    partySize: { min: 1, max: maxPartySize, default: partySize },
    spreadsheet: { fields: sheetFields, directions: ["asc", "desc"] },
    species,
    evolutions: nextSpecies,
  };
}
function catchSubject({ species, form, gender }: Record<string, unknown>) {
  if (gender !== undefined && gender !== "Male" && gender !== "Female" && gender !== "Genderless")
    throw new ApiError("Invalid gender.", 422);
  if (!validName(species) || (form !== undefined && !validName(form)))
    throw new ApiError("Invalid species or form.", 422);
  return { species, form, gender };
}

export function suggestedAbilities(run: Run, input: unknown) {
  object(input, ["species", "form", "gender"]);
  const { species, form, gender } = catchSubject(input);
  const schema = schemaFor({ game: run.game, customGame: run.customGame, strict: true });
  return catchAbilities(schema, { species, details: { form, gender } });
}

export function suggestedMoves(run: Run, input: unknown) {
  object(input, ["species", "level", "form", "gender"]);
  const { species, form, gender } = catchSubject(input);
  const { level } = input;
  if (!isLevel(level) || (run.strict && level > 100)) throw new ApiError("Invalid level.", 422);
  return catchMoves(run, species, level, form, gender);
}

export function moveOffers(run: Run, input: unknown) {
  object(input, ["member", "from"]);
  const { member, from } = input;
  if (typeof member !== "string" || !member) throw new ApiError("Expected a member ID.", 422);
  const target = run.members.find((m) => m.id === member);
  if (!target) throw new ApiError("Unknown Pokémon.", 404);
  if (from !== "evolution" && (!isLevel(from) || from > target.level))
    throw new ApiError("Expected a starting level or evolution.", 422);
  return learnedMoves(run, target, from);
}

export function roster(run: Run) {
  const gen = rosterGen(run);
  const schema = schemaFor(run);
  const hack = hackData(run.game);
  const dex = definitionDex(run);
  return {
    gen,
    partySize: partyLimit(run),
    ...(schema && { schema }),
    species: rosterNames(run, schema).map((name) => {
      const record = hack?.record(name);
      const local = dex?.row(name);
      const forms = dex ? (dex.forms.get(name) ?? []).map((form) => ({
        ...dex.row(name, form), name: form, number: dexIndex(name, run, form), types: typesIn(run, name, gen, form),
      })) : hack?.hasStats && hack.forms(name).map((form) => ({
        name: form,
        number: dexIndex(name, run, form),
        types: typesIn(run, name, gen, form),
        baseStats: hack.record(name + " (" + form + ")")!.baseStats,
        abilities: hack.abilityChoices(name, form),
        evolutions: hack.evolutions?.(name, form).map(([species, method]) => ({ species, ...(method && { method }) })),
      }));
      return {
        ...local,
        name,
        number: dexIndex(name, run),
        types: typesIn(run, name, gen),
        ...(record && hack && { baseStats: record.baseStats, abilities: [...hack.abilityChoices(name)] }),
        ...(forms && forms.length > 0 && { forms }),
        ...(hack?.evolutions && record && { evolutions: hack.evolutions(name).map(([species, method]) => ({ species, ...(method && { method }) })) }),
      };
    }),
    moves: schema ? schemaMoves(schema) : movesIn(run, gen),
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

// The run's own types with their colors, and the moves it gives a type.
export const ownTypes = (run: Run) => ({ revision: run.revision, ...customTypes(run) });
// Badges and the run's own checkpoints, with which are earned.
export const checkpoints = (run: Run) => ({ revision: run.revision, checkpoints: checkpointsFor(run) });
// Encounter areas in route order. Pass gifts: false to leave gifts and trades out of the count.
export function areas(run: Run, input: unknown = {}) {
  object(input, ["gifts"]);
  const { gifts = true } = input;
  if (typeof gifts !== "boolean") throw new ApiError("Gifts is true or false.", 422);
  const list = areasFor(run, { gifts }).filter((a) => gifts || !a.gift);
  const journey = isGuided(run) ? journeyFor(run) : undefined;
  const starter = journey && progress(journey, run.journal ?? []).starter;
  // Where each area is drawn, unless it has no fixed spot.
  const areas = list.map((a) => {
    const map = mapOf(run, a.name);
    const trades = gifts && !a.custom && journey?.trades[a.name];
    const trainers = journey && !a.custom ? trainersAt(run, a.name, starter) : [];
    const rates = journey?.rates?.[a.name];
    return { ...a, ...(rates && { rates: structuredClone(rates) }), ...(map && { map }), ...(trades && { trades: structuredClone(trades) }),
      ...(trainers.length && { trainers }) };
  });
  return { revision: run.revision, ...areaCounts(list), maps: structuredClone(mapsFor(run)), areas };
}
export function search(run: Run, query: unknown) {
  if (typeof query !== "string") throw new ApiError("Supply a search.", 422);
  try {
    const members = searchRoster(run, query);
    return { revision: run.revision, total: run.members.length, members };
  } catch (error) {
    if (error instanceof QueryError) throw new ApiError(error.message, 422);
    throw error;
  }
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
  if (!isGuided(run)) throw new ApiError("Custom games have no guided timeline.", 422);
  const journey = journeyFor(run);
  const { done, skipped, starter, next, nextBoss } = progress(journey, run.journal ?? []);
  const preview = starter ?? journey.starters[0];
  const route = routeOf(journey);
  const duplicate = dupesClause(run);
  const stops = new Map(route.stops.flatMap((stop) => stop.steps.map((name) => [name, stop])));
  return {
    next,
    starter,
    preview,
    nextBoss,
    cap: nextBoss && levelCap(journey, nextBoss),
    earned: checkpointsFor(run).flatMap((c) => (c.earned && c.badge ? [c.badge] : [])),
    chapters: route.chapters.map(({ title, badges }) => ({ title, badges })),
    forks: route.forks.map(({ kind, names, paths }) => ({
      kind,
      ...(names && { names }),
      paths: paths.map((path) => path.map((i) => route.stops[i].steps[0])),
    })),
    steps: journey.steps.map((step) => {
      const { chapter, optional, fork, path } = stops.get(step)!;
      const group = journey.groupOf.get(step)!;
      const options = variants(journey, step);
      const trainers = trainersAt(run, step, preview);
      const dupes = new Map<string, string>();
      if (step !== "Starter") {
        for (const method of Object.values(journey.encounters[step] ?? {})) {
          for (const name of Object.keys(method)) {
            const already = duplicate(name);
            if (already) dupes.set(name, already);
          }
        }
      }
      return {
        step,
        complete: done.has(step),
        skipped: skipped.has(step),
        badge: awardAt(journey, step),
        chapter,
        optional,
        ...(fork !== undefined && { fork, ...(path !== undefined && { path }) }),
        ...(group.length > 1 && { alternatives: group.filter((s) => s !== step) }),
        encounters: journey.encounters[step],
        ...(dupes.size && { dupes: Object.fromEntries(dupes) }),
        ...(journey.rates?.[step] && { rates: journey.rates[step] }),
        ...(trainers.length && { trainers }),
        ...(journey.trades[step] && { trades: journey.trades[step] }),
        opponents: journey.fights[step] ? teamAt(journey, step, options.includes(preview) ? preview : defaultVariant(journey, step)) : undefined,
        ...(options.length && {
          ...(usesLinkedStarter(run, step) && { memoryLink: true }),
          variants: Object.fromEntries(options.map((key) => [key, teamAt(journey, step, key)])),
        }),
      };
    }),
  };
}

export const journal = (run: Run) => ({ markdown: journalText(run), entries: run.journal ?? [], events: resultEvents(run) });
