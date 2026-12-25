import { moveID, moveName, moveType } from "../move-catalog.ts";
import { games, type Game } from "../games.ts";
import {
  Generations,
  Move,
  Pokemon,
  calculate,
  toID,
  type StatsTable,
  type StatID,
} from "@smogon/calc";
import { searchKey } from "../utils/pokemon.ts";
import type { Details } from "../profile.ts";
import charts from "../../data/generated/matchups.json" with { type: "json" };
import data from "../../data/generated/learnsets.json" with { type: "json" };

export type Gen = (typeof games)[Game]["gen"];
// PokeAPI version groups. Use standard generation mechanics for spin-offs.
const groups: Record<Game, number> = {
  red: 1,
  blue: 1,
  green: 1,
  yellow: 2,
  gold: 3,
  silver: 3,
  crystal: 4,
  ruby: 5,
  sapphire: 5,
  emerald: 6,
  firered: 7,
  leafgreen: 7,
  diamond: 8,
  pearl: 8,
  platinum: 9,
  heartgold: 10,
  soulsilver: 10,
  black: 11,
  white: 11,
  colosseum: 12,
  xd: 13,
  "black-2": 14,
  "white-2": 14,
  x: 15,
  y: 15,
  "omega-ruby": 16,
  "alpha-sapphire": 16,
  sun: 17,
  moon: 17,
  "ultra-sun": 18,
  "ultra-moon": 18,
  "lets-go-pikachu": 19,
  "lets-go-eevee": 19,
  sword: 20,
  shield: 20,
  "brilliant-diamond": 23,
  "shining-pearl": 23,
  "legends-arceus": 24,
  scarlet: 25,
  violet: 25,
  "legends-za": 25,
};
const defaults = [0, 1, 3, 5, 8, 11, 15, 17, 20, 25];
export function battleRules(game: Game, gen: Gen = games[game].gen) {
  return {
    gen,
    za: game === "legends-za" && gen === 9,
    group: games[game].gen === gen ? groups[game] : defaults[gen],
  };
}
export type Rules = ReturnType<typeof battleRules>;
const learn: Record<number, Record<string, number>> = data.groups;
const moves: Record<number, (string | number)[]> = data.moves;
const ids = new Map(
  Object.entries(moves).map(([id, entry]) => [moveID(String(entry[0])), Number(id)]),
);
function moveDetails(name: string, group: number) {
  const id = ids.get(moveID(name));
  if (!id) return {};
  let [, pp, accuracy] = moves[id];
  // Colosseum and XD are Gen III despite their later group IDs.
  const version = group === 12 || group === 13 ? 5 : group;
  for (const [move, changed, oldPP, oldAcc] of data.changes) {
    if (move === id && changed > version) {
      pp = oldPP || pp;
      accuracy = oldAcc || accuracy;
    }
  }
  return { pp: Number(pp), accuracy: Number(accuracy) };
}
export function levelMoves(name: string, level: number, rules: Rules) {
  const key = searchKey(name);
  const index = learn[rules.group]?.[key] ?? learn[defaults[rules.gen]]?.[key];
  const set = data.sets[index] ?? [];
  const result: string[] = [];
  for (let i = 0; i < set.length && set[i] <= level; i += 2) {
    const move = moveName(String(moves[set[i + 1]][0]), rules.gen);
    if (!result.includes(move)) result.push(move);
  }
  return result.slice(-4);
}
export function typeList(gen: Gen) {
  return Array.from(Generations.get(gen).types, (t) => String(t.name))
    .filter((t) => t !== "???" && t !== "Stellar")
    .sort();
}
export function typeFactor(gen: Gen, attack: string, defense: string[]) {
  const type = Generations.get(gen).types.get(toID(attack));
  if (!type || !defense.length) return;
  const matrix: Record<string, Record<string, number>> = charts[gen === 1 ? 1 : gen <= 5 ? 2 : 6];
  // The calculator also supports special types outside the standard chart.
  const chart: Record<string, number | undefined> = matrix[type.name] ?? type.effectiveness;
  let factor = 1;
  for (const t of defense) {
    const row: Record<string, number | undefined> = Object.hasOwn(chart, t) ? chart : type.effectiveness;
    if (!Object.hasOwn(row, t)) return;
    factor *= row[t]!;
  }
  return factor;
}
export function laterMove(name: string, rules: Rules) {
  const gen = Generations.get(rules.gen);
  const info = gen.moves.get(toID(moveID(name)));
  if (!info) return;
  const move = new Move(gen, info.name);
  const kind = ["Guillotine", "Horn Drill", "Fissure", "Sheer Cold"].includes(move.name)
    ? "OHKO"
    : move.category;
  return {
    name: moveName(move.name, rules.gen),
    type: moveType(move.name, rules.gen, rules.za) ?? String(move.type),
    power: move.bp,
    kind,
    ...moveDetails(name, rules.group),
  };
}

export const modernStats = ["HP", "Atk", "Def", "Spe", "SpA", "SpD"] as const;
const keys: StatID[] = ["hp", "atk", "def", "spe", "spa", "spd"];
type Input = { species: string; level: number; details?: Details };
function numeric(text: string | undefined, max: number) {
  if (!text || !/^\d+$/.test(text) || Number(text) > max) return;
  return Number(text);
}

// The calculator clones each participant before applying battle effects. Keep
// stats recorded in the editor authoritative on those private copies as well.
class RecordedPokemon extends Pokemon {
  override clone() {
    const copy = super.clone();
    Object.assign(copy.rawStats, this.rawStats);
    Object.assign(copy.stats, this.stats);
    copy.originalCurHP = this.rawStats.hp;
    copy.ability = this.ability;
    return copy;
  }
}
export function laterPokemon(input: Input, rules: Rules) {
  const d = input.details;
  const gen = Generations.get(rules.gen);
  const key = searchKey(input.species);
  // The calculator names regional forms after the place: Marowak-Alola, Tauros-Paldea-Combat.
  const region = d?.form
    ?.replace(/^(Alola|Hisuia|Paldea)n\b/, (_, place) => place.replace("Hisuia", "Hisui"))
    .replace(/^Galarian\b/, "Galar");
  const form =
    region &&
    (gen.species.get(toID(key + searchKey(region))) ??
      gen.species.get(toID(key + searchKey(region) + "combat")));
  const entry = form || gen.species.get(toID(key));
  const typing = [d?.type1 || entry?.types[0], d?.type2 || entry?.types[1]];
  const types = [...new Set(typing.filter((t): t is string => !!t && t !== "None"))];
  let model: RecordedPokemon | undefined;
  if (entry && types.every((t) => gen.types.get(toID(t))?.name === t)) {
    const ivs: Partial<StatsTable> = {},
      evs: Partial<StatsTable> = {};
    for (const [i, name] of modernStats.entries()) {
      const iv = numeric(d?.[(name + " IV") as keyof Details], 31);
      // Gen II uses DVs. Store them in the calculator's IV representation.
      ivs[keys[i]] = iv ?? (rules.gen === 2 ? (i === 1 ? 18 : 16) : 15);
      evs[keys[i]] = numeric(d?.[(name + " EV") as keyof Details], 252) ?? 0;
    }
    if (rules.gen === 2) {
      ivs.spd = ivs.spa;
      evs.spd = evs.spa;
    }
    const ability =
      rules.gen >= 3 && d?.ability ? gen.abilities.get(toID(d.ability))?.name : undefined;
    const item = d?.item ? gen.items.get(toID(d.item))?.name : undefined;
    const nature = rules.gen >= 3 && d?.nature ? gen.natures.get(toID(d.nature))?.name : undefined;
    model = new RecordedPokemon(gen, entry.name, {
      level: input.level,
      ivs,
      evs,
      ability,
      item,
      nature,
      overrides: { types: types as Pokemon["types"] },
    });
    // Do not guess a species' first ability when it hasn't been entered.
    model.ability = ability;
  }
  const stats = modernStats.map((name, i) => {
    const raw = d?.[(name + " Stat") as keyof Details];
    const key = keys[i];
    if (raw) {
      const n = numeric(raw, 999);
      if (!n) model = undefined;
      else if (model) model.stats[key] = model.rawStats[key] = n;
      return { value: raw, estimate: false };
    }
    return model
      ? { value: String(model.rawStats[key]), estimate: true }
      : { value: "—", estimate: false };
  });
  return { model, types, stats };
}

export function laterHit(
  attacker: Pokemon | undefined,
  defender: Pokemon | undefined,
  name: string,
) {
  if (!attacker || !defender || attacker.gen.num !== defender.gen.num) return;
  const gen = attacker.gen;
  const data = gen.moves.get(toID(moveID(name)));
  if (!data || data.basePower <= 1 || data.category === "Status" || data.isZ || data.isMax) return;
  const move = new Move(gen, data.name, {
    hits: 1,
    ability: attacker.ability,
    item: attacker.item,
    species: attacker.name,
  });
  const result = calculate(gen, attacker, defender, move);
  const [min, max] = result.range();
  if (!Number.isFinite(min) || !Number.isFinite(max)) return;
  return { name, hp: defender.rawStats.hp, min, max };
}
