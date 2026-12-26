import {
  combatant,
  hitRange,
  koChance,
  standing,
  unlistedIVs,
  opponentTeam,
  moveInfo,
  multiplier,
  type Combatant,
} from "./red/battle.ts";
import { typeChart, battleRules, typeList, type Gen } from "./battle/generations.ts";
import { validDetails, type Details } from "./profile.ts";
import { boostStats, facing, fieldOptions, isStatus, tweaked, type Conditions, type FieldState, type Tweak } from "./battle/conditions.ts";
import { isDouble } from "./battle/doubles.ts";
import { ally, planFor } from "./battle/team.ts";
import { partyMembers, validName, isLevel } from "./utils/pokemon.ts";
import { defaultVariant, isGuided, journeyFor, progress, variants } from "./journey.ts";
import type { Run } from "./run.ts";
import { ApiError, object } from "./api.ts";
import { games } from "./games.ts";
import { teamTypes } from "./team-types.ts";

// Every type against every other, in any generation.
export function chart(gen: unknown) {
  if (typeof gen !== "number" || !Number.isInteger(gen) || gen < 1 || gen > 9) throw new ApiError("Expected generation 1–9.", 422);
  return typeChart(gen as Gen);
}
// Type matchups for the party, or for up to six other members. Reads only.
export function types(run: Run, input: unknown = {}) {
  object(input, ["party", "abilities"]);
  const { party, abilities = true } = input;
  if (typeof abilities !== "boolean") throw new ApiError("Abilities is true or false.", 422);
  if (party === undefined) return teamTypes(run, undefined, abilities);
  if (!Array.isArray(party) || party.length > 6 || new Set(party).size !== party.length)
    throw new ApiError("Expected up to six unique member IDs.", 422);
  const members = party.map((id) => {
    const member = run.members.find((m) => m.id === id);
    if (!member) throw new ApiError("Unknown party member.", 404);
    return member;
  });
  return teamTypes(run, members, abilities);
}

// What to try, checked against what the generation has. Party changes go by member ID and
// opponents' by their place in the team, from "0".
function readConditions(input: unknown, rules: ReturnType<typeof battleRules>): Conditions {
  if (input === undefined) return {};
  object(input, ["field", "party", "opponents"]);
  const allowed = fieldOptions(rules);
  const bad = (what: string): never => {
    throw new ApiError(`${what} isn’t valid in Gen ${rules.gen}.`, 422);
  };
  const { field = {} } = input;
  object(field, ["weather", "terrain", "gravity", "trickRoom", "crit", "double", "party", "opponents"]);
  if (field.weather !== undefined && !allowed.weather.includes(field.weather as string)) bad("Weather");
  if (field.terrain !== undefined && !allowed.terrain.includes(field.terrain as string)) bad("Terrain");
  for (const key of ["gravity", "trickRoom", "double", "crit"] as const)
    if (field[key] !== undefined && (typeof field[key] !== "boolean" || (field[key] && key !== "crit" && !allowed[key]))) bad(key);
  for (const side of [field.party, field.opponents]) {
    if (side === undefined) continue;
    object(side, ["spikes", "stealthRock", "reflect", "lightScreen", "auroraVeil", "tailwind", "helpingHand"]);
    for (const [key, value] of Object.entries(side)) {
      if (key === "spikes" ? !Number.isInteger(value) || (value as number) < 0 || (value as number) > allowed.spikes : typeof value !== "boolean" || (value && !(allowed.side as string[]).includes(key))) bad(key);
    }
  }
  function tweaks(list: unknown): Record<string, Tweak> {
    if (list === undefined) return {};
    object(list, Object.keys(Object(list)));
    for (const tweak of Object.values(list)) {
      object(tweak, ["hp", "status", "boosts", "tera", "level", "moves", "details"]);
      const { hp, status, boosts, tera, level, moves, details } = tweak;
      if (hp !== undefined && !(typeof hp === "number" && hp > 0 && hp <= 100)) bad("hp");
      if (status !== undefined && !isStatus(status)) bad("status");
      if (tera !== undefined && !(allowed.tera && [...typeList(rules.gen), "Stellar"].includes(tera as string))) bad("tera");
      if (level !== undefined && !isLevel(level)) bad("level");
      if (moves !== undefined && !(Array.isArray(moves) && moves.length <= 12 && moves.every((m) => typeof m === "string" && m.length <= 120))) bad("moves");
      if (details !== undefined) {
        object(details, Object.keys(Object(details)));
        if (!validDetails(Object.fromEntries(Object.entries(details).filter(([, v]) => v !== "")))) bad("details");
      }
      if (boosts !== undefined) {
        object(boosts, boostStats);
        if (!Object.values(boosts).every((n) => Number.isInteger(n) && Math.abs(n as number) <= 6)) bad("boosts");
      }
    }
    return list as Record<string, Tweak>;
  }
  return { field: field as FieldState, party: tweaks(input.party), opponents: tweaks(input.opponents) };
}

export function analysis(run: Run, input: unknown) {
  object(input, ["step", "starter", "opponents", "gen", "party", "conditions"]);
  const { step, opponents, party, gen = games[run.game].gen } = input;
  if (typeof gen !== "number" || !Number.isInteger(gen) || gen < 1 || gen > 9)
    throw new ApiError("Expected generation 1–9.");
  const rules = battleRules(run.game, gen as Gen);
  const { field: asked = {}, party: mine = {}, opponents: theirs = {} } = readConditions(input.conditions, rules);
  let targets: Combatant[];
  let field = asked;
  if (step !== undefined) {
    const journey = journeyFor(run.game);
    const { starters, fights } = journey;
    const options = typeof step === "string" ? variants(journey, step) : [];
    const picked = progress(journey, run.journal ?? []).starter;
    // The run's own starter decides the party where it can. Some fights turn on another choice.
    const starter =
      (picked && (!options.length || options.includes(picked)) ? picked : input.starter) ??
      defaultVariant(journey, String(step)) ??
      starters[0];
    if (
      opponents !== undefined ||
      !isGuided(run) ||
      gen !== games[run.game].gen ||
      typeof step !== "string" ||
      !Object.hasOwn(fights, step) ||
      typeof starter !== "string" ||
      !(starters.includes(starter) || options.includes(starter))
    )
      throw new ApiError("Expected a fight from this run’s game or a custom opponent team.", 422);
    field = { double: isDouble(run.game, step), ...asked };
    targets = opponentTeam(step, starter, run.game, theirs);
  } else {
    if (
      !Array.isArray(opponents) ||
      !opponents.length ||
      opponents.length > 6 ||
      input.starter !== undefined
    )
      throw new ApiError("Supply one to six opponents.");
    targets = opponents.map((m: unknown, i) => {
      object(m, ["species", "level", "details"]);
      if (
        !validName(m.species) ||
        !isLevel(m.level) ||
        (m.details !== undefined && !validDetails(m.details))
      )
        throw new ApiError("Invalid opponent.", 422);
      const entry = { species: m.species, level: m.level, details: m.details as Details | undefined };
      return standing(combatant(tweaked(entry, theirs[i]), false, rules), theirs[i]);
    });
  }
  if (
    party !== undefined &&
    (!Array.isArray(party) || party.length > 6 || new Set(party).size !== party.length)
  )
    throw new ApiError("Expected up to six unique member IDs.");
  const team = (
    party === undefined
      ? partyMembers(run.members)
      : party.map((id) => run.members.find((m) => m.id === id))
  ).map((m) => {
    if (!m) throw new ApiError("Unknown party member.", 404);
    return ally(run, m, rules, mine[m.id]);
  });
  const types = typeList(rules.gen);
  for (const id of Object.keys(mine)) if (!team.some((m) => m.id === id)) throw new ApiError("Unknown party member.", 404);
  for (const at of Object.keys(theirs)) if (!targets[Number(at)]) throw new ApiError("Unknown opponent.", 404);
  function describe(mon: Combatant) {
    const { species, level, name, stats, statNames, moves, types: typing, estimatedMoves, forme } = mon;
    const { ability, item } = mon.details ?? {};
    return {
      species,
      level,
      name,
      ...(forme && { forme }),
      ...(ability && { ability }),
      ...(item && { item }),
      stats,
      statNames,
      types: typing,
      estimatedMoves,
      moves: moves.map((name) => moveInfo(name, rules) ?? { name }),
      defense: Object.fromEntries(types.map((t) => [t, multiplier(t, typing, rules.gen)])),
    };
  }
  function attacks(a: Combatant, b: Combatant, from: "party" | "opponents") {
    const at = facing(field, from);
    return a.moves.map((name) => ({ name, damage: hitRange(a, b, name, at) ?? null, ko: koChance(a, b, name, at) ?? null }));
  }
  const { bench, plan } = planFor(run, team, targets, rules, field);
  const { races, ...summary } = plan;
  return {
    rules,
    party: team.map(describe),
    double: !!field.double,
    opponents: targets.map((m) => ({ ...describe(m), ...(step !== undefined && unlistedIVs(m) && { assumedIVs: true }) })),
    matchups: team.flatMap((m, member) =>
      targets.map((o, opponent) => ({
        member,
        opponent,
        deal: attacks(m, o, "party"),
        take: attacks(o, m, "opponents"),
        race: races[member][opponent],
      })),
    ),
    plan: {
      ...summary,
      bench: plan.bench.map(({ bench: index, covers }) => {
        const { id, name, species, level } = bench[index];
        return { id, name, species, level, covers };
      }),
    },
  };
}
