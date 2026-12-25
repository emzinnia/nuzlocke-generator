import { moveID, moveName } from "../move-catalog.ts";
import { moveList } from "../moves.ts";
import {
  battleRules,
  laterMove,
  laterPokemon,
  megaForme,
  levelMoves,
  laterHit,
  typeFactor,
  modernStats,
  type Rules,
  type Gen,
} from "../battle/generations.ts";
import { setsAt } from "../battle/sets.ts";
import data from "../../data/games/red/battle-data.json" with { type: "json" };
import { searchKey } from "../utils/pokemon.ts";
import type { Details } from "../profile.ts";
import { journeyFor, splitForm, teamAt } from "../journey.ts";
import type { Game } from "../games.ts";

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

export function multiplier(attack: string, defense: string[], gen: Gen = 1) {
  if (gen !== 1) return typeFactor(gen, attack, defense);
  if (!types.includes(attack) || !defense.length || defense.some((t) => !types.includes(t))) return;
  return typeFactor(gen, attack, defense);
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
type Input = { species: string; level: number; name?: string; details?: Details; forme?: string };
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
  if (!moves.length && entry && rules.group !== 2) {
    for (const [at, name] of entry.learn) {
      if (Number(at) > level) break;
      const label = moveName(String(name), rules.gen);
      if (!moves.includes(label)) moves.push(label);
      if (moves.length > 4) moves.shift();
    }
  }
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
export type Combatant = ReturnType<typeof combatant>;
export function opponentTeam(step: string, starter: string, game: Game = "red") {
  // Blue and Green share Red's trainers, whose moves follow their levels apart from one each.
  const kanto = game === "red" || game === "blue" || game === "green";
  const rules = battleRules(game);
  const gear = kanto ? [] : setsAt(game, step, starter);
  return teamAt(journeyFor(game), step, starter).map(({ species, level }, i) => {
    const { form, ...input } = { ...splitForm(species), level };
    const { moves = [], ability, item, forme, nature, ivs, evs } = gear[i] ?? {};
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
    const mon = combatant(
      {
        ...input,
        ...(Object.keys(details).length && { details }),
        forme: forme ?? (rules.gen > 5 ? megaForme(input.species, item, rules) : undefined),
      },
      true,
      rules,
    );
    if (!kanto) return mon;
    const special =
      step === "Champion"
        ? i === 0
          ? "Sky Attack"
          : championMoves[input.species]
        : specialMoves[step]?.[0] === i
          ? specialMoves[step][1]
          : undefined;
    if (special) mon.moves[2] = special;
    return mon;
  });
}
export function coverage(attacker: Combatant, defender: Combatant) {
  if (attacker.rules.gen !== defender.rules.gen || attacker.rules.engine !== defender.rules.engine) return;
  const attacks = attacker.moves.flatMap((name) => {
    const move = moveInfo(name, attacker.rules);
    const factor =
      move && move.power > 1
        ? multiplier(move.type, defender.types, attacker.rules.gen)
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

// One unmodified, non-critical hit. Red applies each type in chart order,
// truncating after every operation, before rolling 217–255 for damage.
export function hitRange(attacker: Combatant, defender: Combatant, name: string) {
  if (attacker.rules.gen !== defender.rules.gen) return;
  if (attacker.rules.gen !== 1) return laterHit(attacker.model, defender.model, name, attacker.rules);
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
  if (attack > 255 || defense > 255) {
    attack = Math.max(1, Math.floor(attack / 4));
    defense = Math.floor(defense / 4);
    if (!defense) return;
  }
  if (move.name === "Explosion" || moveID(move.name) === "selfdestruct")
    defense = Math.max(1, Math.floor(defense / 2));
  const level = Math.floor((2 * attacker.level) / 5) + 2;
  let max = Math.min(997, Math.floor((level * move.power * attack) / defense / 50)) + 2;
  if (attacker.types.includes(move.type)) max += Math.floor(max / 2);
  for (const [type, factor] of Object.entries(chart[move.type])) {
    if (defender.types.includes(type)) max = Math.floor(max * factor);
  }
  return { name, hp, min: max < 2 ? max : Math.floor((max * 217) / 255), max };
}

export function strongestHit(attacker: Combatant, defender: Combatant) {
  let best: ReturnType<typeof hitRange>;
  for (const name of attacker.moves) {
    const hit = hitRange(attacker, defender, name);
    if (hit && (!best || hit.max > best.max)) best = hit;
  }
  return best;
}
