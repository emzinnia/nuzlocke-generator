import {
  combatant,
  hitRange,
  opponentTeam,
  moveInfo,
  multiplier,
  type Combatant,
} from "./red/battle.ts";
import { typeChart, battleRules, typeList, type Gen } from "./battle/generations.ts";
import { validDetails, type Details } from "./profile.ts";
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

export function analysis(run: Run, input: unknown) {
  object(input, ["step", "starter", "opponents", "gen", "party"]);
  const { step, opponents, party, gen = games[run.game].gen } = input;
  if (typeof gen !== "number" || !Number.isInteger(gen) || gen < 1 || gen > 9)
    throw new ApiError("Expected generation 1–9.");
  const rules = battleRules(run.game, gen as Gen);
  let targets: Combatant[];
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
    targets = opponentTeam(step, starter, run.game);
  } else {
    if (
      !Array.isArray(opponents) ||
      !opponents.length ||
      opponents.length > 6 ||
      input.starter !== undefined
    )
      throw new ApiError("Supply one to six opponents.");
    targets = opponents.map((m: unknown) => {
      object(m, ["species", "level", "details"]);
      if (
        !validName(m.species) ||
        !isLevel(m.level) ||
        (m.details !== undefined && !validDetails(m.details))
      )
        throw new ApiError("Invalid opponent.", 422);
      return combatant(
        { species: m.species, level: m.level, details: m.details as Details | undefined },
        false,
        rules,
      );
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
    return ally(run, m, rules);
  });
  const types = typeList(rules.gen);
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
  function attacks(a: Combatant, b: Combatant) {
    return a.moves.map((name) => ({ name, damage: hitRange(a, b, name) ?? null }));
  }
  const { bench, plan } = planFor(run, team, targets, rules);
  const { races, ...summary } = plan;
  return {
    rules,
    party: team.map(describe),
    opponents: targets.map(describe),
    matchups: team.flatMap((m, member) =>
      targets.map((o, opponent) => ({
        member,
        opponent,
        deal: attacks(m, o),
        take: attacks(o, m),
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
