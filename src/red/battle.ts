import data from "./battle-data.json" with { type: "json" };
import { searchKey } from "../utils/pokemon.ts";
import type { Details } from "../profile.ts";
import { teamAt } from "./journey.ts";

const species = new Map(
  Object.entries(data.species).map(([name, entry]) => [searchKey(name), entry]),
);
const moves = new Map(
  Object.entries(data.moves).map(([name, info]) => [searchKey(name), { name, ...info }]),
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

export function multiplier(attack: string, defense: string[]) {
  if (!types.includes(attack) || !defense.length || defense.some((t) => !types.includes(t))) return;
  return defense.reduce((factor, t) => factor * (chart[attack][t] ?? 1), 1);
}
export function moveInfo(name: string) {
  const move = moves.get(searchKey(name));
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
type Input = { species: string; level: number; name?: string; details?: Details };
export function combatant(input: Input, trainer = false) {
  const { level, details: d } = input;
  const entry = species.get(searchKey(input.species));
  const typing = [d?.type1 || entry?.types[0], d?.type2 || entry?.types[1]];
  const types = [...new Set(typing.filter((t): t is string => !!t && t !== "None"))];
  const recorded = [
    d?.move1,
    d?.move2,
    d?.move3,
    d?.move4,
    ...(d?.extraMoves?.split(/[,;\n]/) ?? []),
  ]
    .map((s) => s?.trim())
    .filter((s): s is string => !!s);
  const moves = [...recorded];
  if (!moves.length && entry) {
    for (const [at, name] of entry.learn) {
      if (Number(at) > level) break;
      if (!moves.includes(String(name))) moves.push(String(name));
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
    types,
    stats,
    moves,
    estimatedMoves: !trainer && !recorded.length && moves.length > 0,
  };
}
export type Combatant = ReturnType<typeof combatant>;
export function opponentTeam(step: string, starter: string) {
  return teamAt(step, starter).map((input, i) => {
    const mon = combatant(input, true);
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
  const attacks = attacker.moves.flatMap((name) => {
    const move = moveInfo(name);
    const factor = move && move.power > 1 ? multiplier(move.type, defender.types) : undefined;
    return factor === undefined ? [] : [{ name, factor }];
  });
  return attacks.sort((a, b) => b.factor - a.factor)[0];
}

// One unmodified, non-critical hit. Red applies each type in chart order,
// truncating after every operation, before rolling 217–255 for damage.
export function hitRange(attacker: Combatant, defender: Combatant, name: string) {
  const move = moveInfo(name);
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
  if (move.name === "Explosion" || move.name === "Self-Destruct")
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
