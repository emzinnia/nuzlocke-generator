import {
  combatant,
  canPreviewCrit,
  hitRange,
  koChance,
  standing,
  unlistedIVs,
  opponentTeam,
  moveHits,
  moveInfo,
  multiplier,
  type Combatant,
} from "./red/battle.ts";
import { typeChart, battleRules, modernStats, typeList, validHits, type Gen } from "./battle/generations.ts";
import { moveID } from "./move-catalog.ts";
import { validDetails, type Details } from "./profile.ts";
import { boostStats, facing, fieldOptions, isStatus, tweaked, type Conditions, type FieldState, type Tweak } from "./battle/conditions.ts";
import { inSun, stagesOf } from "./battle/stages.ts";
import { isDouble } from "./battle/doubles.ts";
import { across, playTurn, type Order, type Who } from "./battle/turn.ts";
import { playForks } from "./battle/forks.ts";
import { loadMinds, mindFor, type Mind } from "./battle/ai.ts";
import { loadEngine } from "./battle/engine.ts";
import { readFightPlan } from "./battle/fight-plan.ts";
import { runSearch, searchStrategies } from "./battle/strategy.ts";
import { ally, battleParty, planFor } from "./battle/team.ts";
import { partyLimit, validName, isLevel } from "./utils/pokemon.ts";
import { defaultVariant, isGuided, journeyFor, progress, usesLinkedStarter, variants } from "./journey.ts";
import type { Run } from "./run.ts";
import { ApiError, object } from "./api.ts";
import { games, isGame, hackOf, rosterGen } from "./games.ts";
import { teamTypes } from "./team-types.ts";

// Every type against every other, in any generation.
export function chart(gen: unknown, game?: unknown) {
  if (game !== undefined) {
    if (!isGame(game)) throw new ApiError("Unknown game.", 422);
    return typeChart(games[game].gen, game);
  }
  if (typeof gen !== "number" || !Number.isInteger(gen) || gen < 1 || gen > 9) throw new ApiError("Expected generation 1–9.", 422);
  return typeChart(gen as Gen);
}
export function runChart(run: Run) {
  if (run.customGame?.definition?.dex) return typeChart(games[run.game].gen, run);
  return chart(rosterGen(run), run.customGame ? undefined : run.game);
}
// Type matchups for the party, or a proposed lineup within the run’s limit. Reads only.
export function types(run: Run, input: unknown = {}) {
  object(input, ["party", "abilities"]);
  const { party, abilities = true } = input;
  if (typeof abilities !== "boolean") throw new ApiError("Abilities is true or false.", 422);
  if (party === undefined) return teamTypes(run, undefined, abilities);
  if (!Array.isArray(party) || party.length > partyLimit(run) || new Set(party).size !== party.length)
    throw new ApiError(`Expected up to ${partyLimit(run)} unique member IDs.`, 422);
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
      object(tweak, ["hp", "status", "boosts", "tera", "level", "moves", "details", "hits", "crits"]);
      const { crits } = tweak;
      if (crits !== undefined && (!Array.isArray(crits) || crits.length > 12 ||
          !crits.every(name => typeof name === "string" && name.length <= 120 && moveID(name)) ||
          new Set(crits.map(moveID)).size !== crits.length)) bad("crits");
      const { hp, status, boosts, tera, level, moves, details, hits } = tweak;
      if (hp !== undefined && !(typeof hp === "number" && hp > 0 && hp <= 100)) bad("hp");
      if (status !== undefined && !isStatus(status)) bad("status");
      if (tera !== undefined && !(allowed.tera && [...typeList(rules.gen, rules.hack), "Stellar"].includes(tera as string))) bad("tera");
      if (level !== undefined && !isLevel(level)) bad("level");
      if (moves !== undefined && !(Array.isArray(moves) && moves.length <= 12 && moves.every((m) => typeof m === "string" && m.length <= 120))) bad("moves");
      if (hits !== undefined) {
        if (!hits || typeof hits !== "object" || Array.isArray(hits)) bad("hits");
        const names = Object.keys(hits as object);
        if (names.length > 12 || names.some((n) => !n || n.length > 120) || new Set(names.map(moveID)).size !== names.length) bad("hits");
      }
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

// Load what an analysis needs first: the game's calculator, and its trainers' AI if a fight asks for it.
export async function ready(run: Run, input?: unknown) {
  const { fight, strategy, step } = Object(input);
  const needsTrainer = fight?.ai === true || (step !== undefined && strategy && strategy.ai !== false);
  await Promise.all([loadEngine(run.game), needsTrainer && loadMinds(run.game)]);
}
export function analysis(run: Run, input: unknown, signal?: AbortSignal) {
  object(input, ["step", "starter", "opponents", "gen", "party", "conditions", "turn", "fight", "strategy"]);
  const { step, opponents, party, gen = games[run.game].gen } = input;
  if (typeof gen !== "number" || !Number.isInteger(gen) || gen < 1 || gen > 9)
    throw new ApiError("Expected generation 1–9.");
  const rules = battleRules(run, gen as Gen);
  const { field: asked = {}, party: mine = {}, opponents: theirs = {} } = readConditions(input.conditions, rules);
  let targets: Combatant[];
  let field = asked;
  let mind: Mind | undefined;
  if (step !== undefined) {
    const journey = journeyFor(run);
    const { starters, fights } = journey;
    const options = typeof step === "string" ? variants(journey, step) : [];
    const picked = progress(journey, run.journal ?? []).starter;
    const recorded = picked && (!options.length || options.includes(picked)) ? picked : undefined;
    const linked = typeof step === "string" && usesLinkedStarter(run, step);
    const starter =
      (linked ? input.starter ?? recorded : recorded ?? input.starter) ??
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
    field = { double: isDouble(run, step), ...asked };
    targets = opponentTeam(step, starter, run, theirs);
    if (!run.customGame) mind = mindFor(run.game, step, starter);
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
    (!Array.isArray(party) || party.length > partyLimit(run) || new Set(party).size !== party.length)
  )
    throw new ApiError(`Expected up to ${partyLimit(run)} unique member IDs.`);
  const team = (
    party === undefined
      ? battleParty(run)
      : party.map((id) => run.members.find((m) => m.id === id))
  ).map((m) => {
    if (!m) throw new ApiError("Unknown party member.", 404);
    return ally(run, m, rules, mine[m.id]);
  });
  const types = typeList(rules.gen, rules.hack);
  for (const id of Object.keys(mine)) if (!team.some((m) => m.id === id)) throw new ApiError("Unknown party member.", 404);
  for (const at of Object.keys(theirs)) if (!targets[Number(at)]) throw new ApiError("Unknown opponent.", 404);
  // Check the actual set, including any trial moves, ability or held item.
  for (const mon of [...team, ...targets]) {
    for (const id of mon.standing?.crits ?? []) {
      const name = mon.moves.find(move => moveID(move) === id);
      if (!name || !canPreviewCrit(name, rules)) throw new ApiError("Invalid critical hit for " + (name ?? id) + ".", 422);
    }
    for (const [id, count] of Object.entries(mon.standing?.hits ?? {})) {
      const name = mon.moves.find((move) => moveID(move) === id);
      const limits = name ? moveHits(mon, name) : undefined;
      if (!limits || limits.min === limits.max || !validHits(count, limits))
        throw new ApiError(`Invalid hit count for ${name ?? id}.`, 422);
    }
  }
  function describe(mon: Combatant) {
    const { species, level, name, stats, statNames, moves, types: typing, estimatedMoves, forme } = mon;
    const { ability, item, nature } = mon.details ?? {};
    const sunny = inSun(field.weather, mon.model?.item, [mon.model?.ability]);
    // Only report IVs supplied by a set or a trial. The calculator fills the gaps.
    const ivs = Object.fromEntries(modernStats.flatMap((key) => {
      const value = mon.details?.[`${key} IV`];
      return value && /^\d+$/.test(value) && Number(value) <= 31 ? [[key, Number(value)]] : [];
    }));
    return {
      species,
      level,
      ...(mon.statLevel && { statLevel: mon.statLevel }),
      name,
      ...(forme && { forme }),
      ...(ability && { ability }),
      ...(item && { item }),
      ...(rules.gen >= 3 && nature && { nature }),
      ...(rules.gen >= 2 && Object.keys(ivs).length && { ivs }),
      stats,
      statNames,
      types: typing,
      estimatedMoves,
      moves: moves.map((name) => {
        // Against nobody in particular, so the foe's side is what the move does by itself.
        const stages = stagesOf(name, mon, { ...mon, model: undefined }, sunny);
        const hits = moveHits(mon, name);
        return { ...(moveInfo(name, rules) ?? { name }), ...(hits && { hits }),
          ...(mon.standing?.crits?.includes(moveID(name)) && { crit: true }), ...(Object.keys(stages).length && { stages }) };
      }),
      defense: Object.fromEntries(types.map((t) => [t, multiplier(t, typing, rules.gen, rules.hack)])),
    };
  }
  function attacks(a: Combatant, b: Combatant, from: "party" | "opponents") {
    const at = facing(field, from);
    return a.moves.map((name) => ({ name, damage: hitRange(a, b, name, at) ?? null, ko: koChance(a, b, name, at) ?? null }));
  }
  // One turn with two out on each side. Party Pokémon go by member ID and opponents by their place.
  function turn(asked: unknown) {
    object(asked, ["party", "opponents"]);
    if (!field.double) throw new ApiError("Only a double battle has a turn with two on each side. Set conditions.field.double.", 422);
    const find = (side: Who, id: unknown) => {
      const at = side === "party" ? team.findIndex((m) => m.id === id) : typeof id === "number" && targets[id] ? id : -1;
      if (at < 0) throw new ApiError(side === "party" ? "Unknown party member." : "Unknown opponent.", 404);
      return at;
    };
    const lineup = (side: Who) => {
      const list = asked[side];
      const count = side === "party" ? team.length : targets.length;
      if (list === undefined) return Array.from({ length: Math.min(2, count) }, (_, at) => ({ at, move: undefined as unknown, target: undefined as unknown }));
      if (!Array.isArray(list) || !list.length || list.length > 2) throw new ApiError("Send out one or two Pokémon on each side.", 422);
      const out = list.map((entry: unknown) => {
        const name = side === "party" ? "member" : "opponent";
        object(entry, [name, "move", "target"]);
        const { move, target } = entry;
        if (move !== undefined && move !== null && !(typeof move === "string" && move && move.length <= 120)) throw new ApiError("Invalid move.", 422);
        return { at: find(side, entry[name]), move: move as unknown, target: target as unknown };
      });
      if (new Set(out.map((o) => o.at)).size !== out.length) throw new ApiError("Send out two different Pokémon.", 422);
      return out;
    };
    const lines = { party: lineup("party"), opponents: lineup("opponents") };
    const orders = (side: Who) =>
      lines[side].map(({ move, target }): Order => {
        if (target === undefined) return { move: move as Order["move"] };
        const foes = across(side);
        const slot = lines[foes].findIndex((o) => o.at === find(foes, target));
        if (slot < 0) throw new ApiError("A target has to be out.", 422);
        return { move: move as Order["move"], target: slot };
      });
    const { steps, tolls } = playTurn(
      { party: lines.party.map((o) => team[o.at]), opponents: lines.opponents.map((o) => targets[o.at]) },
      { party: orders("party"), opponents: orders("opponents") },
      field,
    );
    const place = (side: Who, slot: number) => (side === "party" ? { member: lines.party[slot].at } : { opponent: lines.opponents[slot].at });
    return {
      moves: steps.map(({ side, slot, target, hits, ...step }) => ({
        ...place(side, slot),
        ...step,
        target: target === null || !lines[across(side)].length ? null : lines[across(side)][target].at,
        hits: hits.map(({ side, slot, ...hit }) => ({ ...place(side, slot), ...hit })),
      })),
      party: tolls.party.map((toll, slot) => ({ ...place("party", slot), ...toll })),
      opponents: tolls.opponents.map((toll, slot) => ({ ...place("opponents", slot), ...toll })),
    };
  }
  // A whole fight, turn by turn. Places in the answer are indices into party and opponents.
  function fight(asked: unknown) {
    object(asked, ["luck", "ai", "leads", "turns", "forks", "observed", "finishBy", "tries"]);
    const { tries = 0, ...rest } = asked;
    if (typeof tries !== "number" || !Number.isInteger(tries) || tries < 0 || tries > 500) throw new ApiError("Tries is a whole number up to 500.", 422);
    if (!team.length) throw new ApiError("A fight needs someone in the party.", 422);
    const fightPlan = readFightPlan(rest, { party: team.map((m) => m.id), opponents: targets.length, rules });
    if (fightPlan.ai && !mind) throw new ApiError("Opponents can use their game’s AI in story fights from Gen I to IV, except in Green.", 422);
    const teams = { party: team, opponents: targets };
    return playForks(teams, field, fightPlan, tries, mind);
  }
  const { bench, plan } = planFor(run, team, targets, rules, field);
  const { races, ...summary } = plan;
  const hack = typeof rules.hack === "string" ? hackOf(rules.hack) : undefined;
  const definition = typeof rules.hack === "object" ? rules.hack.customGame?.definition : undefined;
  const report = {
    rules: definition ? { gen: rules.gen, za: rules.za, group: rules.group, engine: rules.engine,
      definition: { id: definition.id, version: definition.version } } : rules,
    ...(run.customGame?.definition && { approximation: "Estimates use the base game’s battle mechanics." }),
    ...(hack?.support.analysis === "partial" && { approximation: hack.notes }),
    party: team.map(describe),
    double: !!field.double,
    ...(input.turn !== undefined && { turn: turn(input.turn) }),
    ...(input.fight !== undefined && { fight: fight(input.fight) }),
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
  if (input.strategy === undefined) return report;
  const search = searchStrategies({ party: team, opponents: targets }, field, input.strategy, { mind, rules: run.rules });
  return runSearch(search, undefined, signal).then(strategy => ({ ...report, strategy }));
}
