import { moveID, moveName } from "../move-catalog.ts";
import { originalMoves } from "../level-moves.ts";
import { moveList } from "../moves.ts";
import {
  battleRules,
  hitLimits,
  validHits,
  laterMove,
  laterTraits,
  laterPokemon,
  megaForme,
  levelMoves,
  laterHit,
  laterChance,
  laterReach,
  laterRolls,
  typeFactor,
  modernStats,
  priorityOf,
  type Rules,
  type Gen,
} from "../battle/generations.ts";
import { setsAt } from "../battle/sets.ts";
import { boostFactor, tweaked, type Chance, type Situation, type Standing, type Tweak } from "../battle/conditions.ts";
import data from "../../data/games/red/battle-data.json" with { type: "json" };
import { searchKey } from "../utils/pokemon.ts";
import type { Details } from "../profile.ts";
import { journeyFor, splitForm, teamAt } from "../journey.ts";
import { baseGame, definitionOf, type GameInput } from "../games.ts";

const species = new Map(
  Object.entries(data.species).map(([name, entry]) => [searchKey(name), entry]),
);
const moves = new Map(
  Object.entries(data.moves).map(([name, info]) => [
    moveID(name),
    { name: moveName(name, 1), ...info },
  ]),
);
const chart: Record<string, Record<string, number>> = data.chart;
export const types = Object.keys(chart).sort();
export const statNames = ["HP", "Atk", "Def", "Spe", "Spc"] as const;
const statKeys = ["HP Stat", "Atk Stat", "Def Stat", "Spe Stat", "SpA Stat"] as const;
const specialMoves: Record<string, [number, string]> = {
  Brock: [1, "Bide"],
  Misty: [1, "BubbleBeam"],
  "Lt. Surge": [2, "Thunderbolt"],
  Erika: [2, "Mega Drain"],
  Koga: [3, "Toxic"],
  Sabrina: [3, "Psywave"],
  Blaine: [3, "Fire Blast"],
  Giovanni: [4, "Fissure"],
  Lorelei: [4, "Blizzard"],
  Bruno: [4, "Fissure"],
  Agatha: [4, "Toxic"],
  Lance: [4, "Barrier"],
};
const championMoves: Record<string, string> = {
  Blastoise: "Blizzard",
  Venusaur: "Mega Drain",
  Charizard: "Fire Blast",
};

export function multiplier(attack: string, defense: string[], gen: Gen = 1, game?: GameInput) {
  if (gen !== 1) return typeFactor(gen, attack, defense, game);
  if (!types.includes(attack) || !defense.length || defense.some((t) => !types.includes(t))) return;
  return typeFactor(gen, attack, defense, game);
}
export function moveInfo(name: string, rules: Rules = battleRules("red")) {
  if (rules.gen !== 1) return laterMove(name, rules);
  const move = moves.get(moveID(name));
  if (!move) return;
  let kind: string;
  if (["Bide", "Counter"].includes(move.name)) kind = "Return damage";
  else if (["Fissure", "Guillotine", "Horn Drill"].includes(move.name)) kind = "OHKO";
  else if (move.power === 1 || move.name === "Night Shade") kind = "Special damage";
  else if (!move.power) kind = "Status";
  else
    kind = ["Fire", "Water", "Grass", "Electric", "Ice", "Psychic", "Dragon"].includes(move.type)
      ? "Special"
      : "Physical";
  return { ...move, kind };
}
type Input = { species: string; level: number; statLevel?: number; name?: string; details?: Details; forme?: string };
export function combatant(input: Input, trainer = false, rules: Rules = battleRules("red")) {
  const { level, details: d } = input;
  const entry = species.get(searchKey(input.species));
  const typing = [d?.type1 || entry?.types[0], d?.type2 || entry?.types[1]];
  const types = [...new Set(typing.filter((t): t is string => !!t && t !== "None"))];
  const recorded = moveList(d);
  const moves = recorded.map((name) => moveName(name, rules.gen));
  if (rules.gen !== 1 || rules.group === 2) {
    if (!moves.length) moves.push(...levelMoves(input.species, level, rules, d?.form));
    if (rules.gen !== 1)
      return {
        ...input,
        rules,
        ...laterPokemon(input, rules, trainer),
        statNames: modernStats,
        moves,
        estimatedMoves: !recorded.length && moves.length > 0,
      };
  }
  if (!moves.length && entry && rules.group !== 2)
    moves.push(...originalMoves(input.species, level));
  // Red trainers have 9 Attack DV, 8 elsewhere and zero stat experience.
  // Use the same baseline only when a player hasn't recorded an actual stat.
  const stats = statKeys.map((key, i) => {
    const value = d?.[key] || (i === 4 ? d?.["SpD Stat"] : undefined);
    if (value) return { value, estimate: false };
    if (!entry) return { value: "—", estimate: false };
    const scaled = Math.floor((2 * (entry.base[i] + (i === 1 ? 9 : 8)) * level) / 100);
    return { value: String(scaled + (i === 0 ? level + 10 : 5)), estimate: !trainer };
  });
  return {
    ...input,
    model: undefined,
    rules,
    statNames,
    types,
    stats,
    moves,
    estimatedMoves: !trainer && !recorded.length && moves.length > 0,
  };
}
export type Combatant = ReturnType<typeof combatant> & { standing?: Standing };
// Give a Pokémon its health, status and stat changes for the damage that follows.
export function standing(mon: Combatant, { hp, status, boosts, tera, hits, crits }: Standing = {}): Combatant {
  if (hp === undefined && !status && !boosts && !tera && !hits && !crits?.length) return mon;
  const { model } = mon;
  if (model) {
    if (hp !== undefined) model.originalCurHP = Math.max(1, Math.round((model.rawStats.hp * hp) / 100));
    if (status) model.status = status;
    if (status === "tox") model.toxicCounter = 1;
    if (tera) model.teraType = tera as typeof model.teraType;
    for (const [stat, stage] of Object.entries(boosts ?? {})) model.boosts[stat.toLowerCase() as "atk"] = stage;
  }
  // Stellar changes attacks alone.
  const counts = hits && Object.fromEntries(Object.entries(hits).map(([name, count]) => [moveID(name), count]));
  return { ...mon, ...(tera && tera !== "Stellar" && { types: [tera] }), standing: {
    hp, status, boosts, tera, ...(counts && { hits: counts }), ...(crits?.length && { crits: crits.map(moveID) }),
  } };
}

// Only attacks whose damage can depend on a critical hit have a switch.
export function canPreviewCrit(name: string, rules: Rules, move = moveInfo(name, rules)) {
  if (!move || (move.kind !== "Physical" && move.kind !== "Special")) return false;
  const id = moveID(name);
  if (Object.hasOwn(fixedDamage, id) ||
      ["superfang", "naturesmadness", "ruination", "guardianofalola", "endeavor", "finalgambit",
        "bide", "counter", "mirrorcoat", "metalburst", "comeuppance"].includes(id)) return false;
  if (id === "spitup" && rules.gen === 3) return false;
  return rules.gen === 1 || !laterTraits(name, rules).willCrit;
}

// Recheck at the moment of the attack. For example, a Pokémon can lose Skill Link in a plan.
export function moveHits(mon: Combatant, name: string, override?: number) {
  const limits = hitLimits(name, mon.rules, mon.model);
  if (!limits) return;
  const asked = mon.standing?.hits?.[moveID(name)];
  const count = validHits(override, limits) ? override : validHits(asked, limits) ? asked : limits.usual;
  return { ...limits, count };
}
function forMove(mon: Combatant, name: string, at: Situation) {
  const hits = moveHits(mon, name, at.hits)?.count;
  if (mon.standing?.crits?.includes(moveID(name))) at = { ...at, crit: true };
  return hits === at.hits ? at : { ...at, hits };
}
// Whether the opponent's IVs are a stand-in, because nothing lists the real ones.
export const unlistedIVs = (mon: Combatant) => mon.rules.gen >= 3 && !mon.details?.["HP IV"];
export function opponentTeam(step: string, starter: string, input: GameInput = "red", tweaks: Record<string, Tweak> = {}) {
  // Blue and Green share Red's trainers, whose moves follow their levels apart from one each.
  const game = baseGame(input);
  const kanto = !definitionOf(input) && (game === "red" || game === "blue" || game === "green");
  const rules = battleRules(input);
  const gear = kanto ? [] : setsAt(input, step, starter);
  return teamAt(journeyFor(input), step, starter).map(({ species, level }, i) => {
    const { form, ...input } = { ...splitForm(species), level };
    const { moves = [], ability, item, forme, nature, ivs, evs, statLevel } = gear[i] ?? {};
    const spread = (list: number[] | undefined, column: "IV" | "EV") =>
      Object.fromEntries((list ?? []).map((n, at) => [modernStats[at] + " " + column, String(n)]));
    const details: Details = {
      ...(form && { form }),
      ...(ability && { ability }),
      ...(item && { item }),
      ...(nature && { nature }),
      ...spread(ivs, "IV"),
      ...spread(evs, "EV"),
      ...Object.fromEntries(moves.map((name, slot) => ["move" + (slot + 1), name])),
    };
    const tweak = tweaks[i];
    const entry = tweaked({ ...input, ...(Object.keys(details).length && { details }) }, tweak);
    const held = entry.details?.item;
    const mon = combatant(
      {
        ...entry,
        ...(statLevel && entry.level === level && { statLevel }),
        // Rotom's appliance is independent of its held item.
        forme: rules.gen <= 5 ? forme : (held === item ? forme : undefined) ?? megaForme(input.species, held, rules),
      },
      true,
      rules,
    );
    if (!kanto || tweak?.moves) return standing(mon, tweak);
    const special =
      step === "Champion"
        ? i === 0
          ? "Sky Attack"
          : championMoves[input.species]
        : specialMoves[step]?.[0] === i
          ? specialMoves[step][1]
          : undefined;
    if (special) mon.moves[2] = special;
    return standing(mon, tweak);
  });
}
export function coverage(attacker: Combatant, defender: Combatant) {
  if (attacker.rules.gen !== defender.rules.gen || attacker.rules.engine !== defender.rules.engine || attacker.rules.hack !== defender.rules.hack) return;
  const attacks = attacker.moves.flatMap((name) => {
    const move = moveInfo(name, attacker.rules);
    const factor =
      move && move.power > 1
        ? multiplier(move.type, defender.types, attacker.rules.gen, attacker.rules.hack)
        : undefined;
    return factor === undefined ? [] : [{ name, factor }];
  });
  return attacks.sort((a, b) => b.factor - a.factor)[0];
}

// In Gen I these ignore stats and types, even immunities.
const fixedDamage: Record<string, (level: number) => [number, number]> = {
  sonicboom: () => [20, 20],
  dragonrage: () => [40, 40],
  seismictoss: (level) => [level, level],
  nightshade: (level) => [level, level],
  psywave: (level) => [1, Math.max(1, Math.floor(level * 1.5) - 1)],
};

// One use of a move. Red applies each type in chart order,
// truncating after every operation, before rolling 217–255 for damage.
export function hitRange(attacker: Combatant, defender: Combatant, name: string, at: Situation = {}) {
  if (attacker.rules.gen !== defender.rules.gen) return;
  if (attacker.rules.gen !== 1) return laterHit(attacker.model, defender.model, name, attacker.rules, forMove(attacker, name, at));
  if (attacker.standing?.crits?.includes(moveID(name))) at = { ...at, crit: true };
  const move = moveInfo(name, attacker.rules);
  const fixed = move && fixedDamage[moveID(move.name)]?.(attacker.level);
  const health = Number(defender.stats[0].value);
  if (fixed) return health > 0 ? { name, hp: health, min: fixed[0], max: fixed[1] } : undefined;
  if (!move || move.power <= 1 || multiplier(move.type, defender.types) === undefined) return;
  const physical = move.kind === "Physical";
  let attack = Number(attacker.stats[physical ? 1 : 4].value);
  let defense = Number(defender.stats[physical ? 2 : 4].value);
  const hp = Number(defender.stats[0].value);
  if (![attack, defense, hp].every((n) => Number.isInteger(n) && n > 0 && n <= 999)) return;
  // A critical hit doubles the level and ignores stat changes, burns and screens.
  if (!at.crit) {
    const changed = (n: number, stage?: number) => Math.min(999, Math.max(1, Math.floor(n * boostFactor(stage))));
    attack = changed(attack, attacker.standing?.boosts?.[physical ? "Atk" : "SpA"]);
    defense = changed(defense, defender.standing?.boosts?.[physical ? "Def" : "SpA"]);
    if (physical && attacker.standing?.status === "brn") attack = Math.max(1, Math.floor(attack / 2));
    if (physical ? at.defender?.reflect : at.defender?.lightScreen) defense *= 2;
  }
  if (attack > 255 || defense > 255) {
    attack = Math.max(1, Math.floor(attack / 4));
    defense = Math.floor(defense / 4);
    if (!defense) return;
  }
  if (move.name === "Explosion" || moveID(move.name) === "selfdestruct")
    defense = Math.max(1, Math.floor(defense / 2));
  const level = Math.floor((2 * attacker.level * (at.crit ? 2 : 1)) / 5) + 2;
  let max = Math.min(997, Math.floor((level * move.power * attack) / defense / 50)) + 2;
  if (attacker.types.includes(move.type)) max += Math.floor(max / 2);
  for (const [type, factor] of Object.entries(chart[move.type])) {
    if (defender.types.includes(type)) max = Math.floor(max * factor);
  }
  const hits = moveHits(attacker, name, at.hits)?.count ?? 1;
  const min = max < 2 ? max : Math.floor((max * 217) / 255);
  return { name, hp, min: min * hits, max: max * hits, ...(hits > 1 && { hits }) };
}

// Gen I repeats the first damage roll on every strike, including its rounding.
const firstRolls = ({ min, max, hits = 1 }: { min: number; max: number; hits?: number }) =>
  min === Math.floor(((max / hits) * 217) / 255) * hits
    ? Array.from({ length: 39 }, (_, i) => Math.floor(((max / hits) * (217 + i)) / 255) * hits)
    : Array.from({ length: max - min + 1 }, (_, i) => min + i);
// How likely one use of a move is to do each amount of damage.
export function damageOdds(attacker: Combatant, defender: Combatant, name: string, at: Situation = {}, criticals?: boolean[]) {
  let strikes: number[][] | undefined;
  let once: boolean;
  if (attacker.rules.gen === 1) {
    const hit = hitRange(attacker, defender, name, at);
    strikes = hit && [firstRolls(hit)];
    once = !hit?.hits;
  } else {
    const use = forMove(attacker, name, at);
    strikes = laterRolls(attacker.model, defender.model, name, attacker.rules, use);
    // Each strike can have its own power, stat boosts and item effects. Select the
    // matching row for each critical before combining the rolls for this attack.
    if (criticals && strikes?.length === criticals.length) {
      const other = laterRolls(attacker.model, defender.model, name, attacker.rules, { ...use, crit: !use.crit });
      if (other?.length === strikes.length)
        strikes = strikes.map((row, i) => criticals[i] === !!use.crit ? row : other[i]);
    }
    // A hack's calculator can already have combined several strikes into one roll.
    once = strikes?.length === 1 && (use.hits ?? 1) === 1;
  }
  if (!strikes) return;
  let odds = new Map([[0, 1]]);
  for (const rolls of strikes) {
    const next = new Map<number, number>();
    for (const [sum, p] of odds) for (const roll of rolls) next.set(sum + roll, (next.get(sum + roll) ?? 0) + p / rolls.length);
    odds = next;
  }
  return { odds, once };
}
export const moveReach = (name: string | null, rules: Rules) =>
  name && rules.gen > 1 ? laterReach(name, rules) : { reach: "one" as const, priority: name ? priorityOf(name, 0, rules.gen) : 0, type: "" };

// Hits to knock the defender out from the health it has, and how likely that many are to do it.
export function koChance(attacker: Combatant, defender: Combatant, name: string, at: Situation = {}): Chance | undefined {
  if (attacker.rules.gen !== defender.rules.gen) return;
  if (attacker.rules.gen !== 1) return laterChance(attacker.model, defender.model, name, attacker.rules, forMove(attacker, name, at));
  const hit = hitRange(attacker, defender, name, at);
  if (!hit?.max) return;
  const health = currentHP(defender, hit.hp);
  const n = Math.ceil(health / hit.max);
  if (n > 9) return;
  const label = n === 1 ? "OHKO" : n + "HKO";
  if (hit.min * n >= health) return { n, chance: 1, text: "guaranteed " + label };
  if (n > 4) return { n, text: "possible " + label };
  const rolls = firstRolls(hit);
  let totals = new Map([[0, 1]]);
  for (let i = 0; i < n; i++) {
    const next = new Map<number, number>();
    for (const [sum, odds] of totals)
      for (const roll of rolls) next.set(Math.min(health, sum + roll), (next.get(Math.min(health, sum + roll)) ?? 0) + odds / rolls.length);
    totals = next;
  }
  const chance = totals.get(health) ?? 0;
  return { n, chance, text: Math.max(0.1, Math.min(99.9, Math.round(chance * 1000) / 10)) + "% chance to " + label };
}
export const currentHP = (mon: Combatant, max: number) => Math.max(1, Math.round((max * (mon.standing?.hp ?? 100)) / 100));

export function strongestHit(attacker: Combatant, defender: Combatant, at: Situation = {}) {
  let best: ReturnType<typeof hitRange>;
  for (const name of attacker.moves) {
    const hit = hitRange(attacker, defender, name, at);
    if (hit && (!best || hit.max > best.max)) best = hit;
  }
  return best;
}
