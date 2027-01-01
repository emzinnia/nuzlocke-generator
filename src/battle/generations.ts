import { localGeneration, localChart } from "./local-generation.ts";
import { moveID, moveName, moveType } from "../move-catalog.ts";
import { definitionDex } from "../definition-dex.ts";
import { games, hackOf, baseGame, type Game, type GameInput } from "../games.ts";
import { hackData } from "../hacks.ts";
import { Generations, toID as calcID, type Pokemon, type StatsTable, type StatID } from "@smogon/calc";
import { checkMultihitBoost } from "@smogon/calc/dist/mechanics/util.js";
import type { Chance, Side, Situation } from "./conditions.ts";
import { engineFor, type Calculator, type EngineName } from "./engine.ts";
import { searchKey } from "../utils/pokemon.ts";
import type { Details } from "../profile.ts";
import charts from "../../data/generated/matchups.json" with { type: "json" };
import data from "../../data/generated/learnsets.json" with { type: "json" };
import { catchMoves, levelUpMoves } from "../level-moves.ts";
import { versionGroups } from "../compatibility.ts";

// The calculator reads its tables as plain objects, so this one name finds a function in all of them.
const toID = (name: string) => {
  const id = calcID(name);
  return (id === "constructor" ? "" : id) as typeof id;
};

export type Gen = (typeof games)[Game]["gen"];
// Use standard generation mechanics for spin-offs. Z-A estimates come from Scarlet and Violet.
const groups: Record<Game, number> = { ...versionGroups, "legends-za": 25 };
const defaults = [0, 1, 3, 5, 8, 11, 15, 17, 20, 25];
export function battleRules(input: GameInput, gen: Gen = games[baseGame(input)].gen) {
  const game = baseGame(input);
  const own = games[game].gen === gen && definitionDex(input);
  const hack = own ? own.choice : games[game].gen === gen && hackOf(game) ? game : undefined;
  return {
    gen,
    za: game === "legends-za" && gen === 9,
    group: games[game].gen === gen ? groups[game] : defaults[gen],
    // Kept to a name, so rules stay plain data.
    engine: (games[game].gen === gen ? (hackOf(game)?.engine ?? "standard") : "standard") as EngineName,
    ...(hack && { hack }),
  };
}
export type Rules = ReturnType<typeof battleRules>;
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
export function levelMoves(name: string, level: number, rules: Rules, form?: string) {
  if (rules.hack) return catchMoves(typeof rules.hack === "string" ? { game: rules.hack } : rules.hack, name, level, form);
  return levelUpMoves(name, level, rules.gen, rules.group, defaults[rules.gen]);
}
export function typeList(gen: Gen, game?: GameInput) {
  const chart = localChart(game);
  if (chart) return Object.keys(chart).sort();
  return Array.from(Generations.get(gen).types, (t) => String(t.name))
    .filter((t) => t !== "???" && t !== "Stellar")
    .sort();
}
export function typeFactor(gen: Gen, attack: string, defense: string[], game?: GameInput) {
  const local = localChart(game);
  if (local) {
    if (!Object.hasOwn(local, attack) || !defense.length) return;
    const row = local[attack];
    return defense.every((t) => Object.hasOwn(row, t)) ? defense.reduce((n, t) => n * row[t], 1) : undefined;
  }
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
// The whole chart: what each type, down the side, does to each type along the top.
export function typeChart(gen: Gen, game?: GameInput) {
  const types = typeList(gen, game);
  return { gen, types, factors: types.map((attack) => types.map((type) => typeFactor(gen, attack, [type], game) ?? 1)) };
}
export function laterMove(name: string, rules: Rules) {
  const { Move } = engineFor(rules.engine);
  const gen = generation(rules);
  const info = calcMove(rules, moveID(name));
  const own = typeof rules.hack === "string" && hackData(rules.hack)?.move(name);
  const custom = definitionDex(rules.hack)?.moves.get(moveID(name));
  if (!info) return;
  const move = new Move(gen, info.name, { overrides: info });
  const kind = ["Guillotine", "Horn Drill", "Fissure", "Sheer Cold"].includes(move.name)
    ? "OHKO"
    : move.category;
  return {
    name: custom?.name ?? moveName(move.name, rules.gen),
    type: custom?.type ?? (own ? undefined : moveType(move.name, rules.gen, rules.za)) ?? String(move.type),
    power: move.bp,
    kind,
    ...(custom ? { pp: custom.pp, accuracy: custom.accuracy } : own ? { pp: own[1], accuracy: own[2] } : moveDetails(name, rules.group)),
  };
}

export const modernStats = ["HP", "Atk", "Def", "Spe", "SpA", "SpD"] as const;
const keys: StatID[] = ["hp", "atk", "def", "spe", "spa", "spd"];
type Input = { species: string; level: number; statLevel?: number; details?: Details; forme?: string };
function numeric(text: string | undefined, max: number) {
  if (!text || !/^\d+$/.test(text) || Number(text) > max) return;
  return Number(text);
}

// The calculator clones each participant before applying battle effects. Keep
// stats recorded in the editor authoritative on those private copies as well.
function recorder({ Pokemon }: Calculator) {
  return class RecordedPokemon extends Pokemon {
    override clone() {
      // The calculator's own clone is a plain Pokémon, which would forget all this when cloned again.
      const copy = Object.setPrototypeOf(super.clone(), RecordedPokemon.prototype) as RecordedPokemon;
      Object.assign(copy.rawStats, this.rawStats);
      Object.assign(copy.stats, this.stats);
      copy.originalCurHP = this.originalCurHP;
      copy.ability = this.ability;
      return copy;
    }
  };
}
const recorders = new Map<EngineName, ReturnType<typeof recorder>>();
function recorderFor(name: EngineName) {
  let found = recorders.get(name);
  if (!found) recorders.set(name, (found = recorder(engineFor(name))));
  return found;
}
// Legends: Arceus came out after the calculator's Gen VIII tables, so its own Pokémon and moves
// are only listed under Gen IX.
const generation = ({ engine, gen, hack }: Rules) => localGeneration(engineFor(engine).Generations.get(gen), hack);
const calcSpecies = (rules: Rules, id: string) =>
  generation(rules).species.get(toID(id)) ??
  (rules.gen === 8 && !rules.hack ? Generations.get(9).species.get(toID(id)) : undefined);
const calcMove = (rules: Rules, id: string) =>
  generation(rules).moves.get(toID(id)) ??
  (rules.gen === 8 && !rules.hack ? Generations.get(9).moves.get(toID(id)) : undefined);

// Some moves roll a count (Rock Blast), others check accuracy on each strike
// (Triple Axel). A plain numeric multihit, such as Double Kick, is fixed.
export function hitLimits(name: string, rules: Rules, user?: Pokemon) {
  const id = moveID(name);
  const data = calcMove(rules, id);
  const multiple = data?.multihit;
  if (!multiple) return;
  const max = typeof multiple === "number" ? multiple : multiple[1];
  let min = typeof multiple === "number" ? (data.multiaccuracy ? 1 : multiple) : multiple[0];
  if (id === "watershuriken" && rules.gen === 7 && user?.name === "Greninja-Ash" && user.ability === "Battle Bond")
    return { min: 3, max: 3, usual: 3 };
  if (user?.ability === "Skill Link" && !(rules.gen === 4 && id === "triplekick")) min = max;
  else if (user?.item === "Loaded Dice") min = Math.min(max, Math.max(4, min));
  const usual = typeof multiple === "number" ? max : Math.max(min, multiple[0] + 1);
  return { min, max, usual };
}
export function validHits(count: unknown, limits: ReturnType<typeof hitLimits>): count is number {
  return !!limits && typeof count === "number" && Number.isInteger(count) && count >= limits.min && count <= limits.max;
}

// A single count roll, unlike the separate accuracy checks of moves such as Triple Axel.
export function canRollHits({ min, max }: NonNullable<ReturnType<typeof hitLimits>>) {
  return max === 5 && (min === 2 || min === 4);
}
export function rollHits(gen: number, min: number, roll: number) {
  if (min === 4) return roll < 0.5 ? 4 : 5; // Loaded Dice
  const [two, three, four] = gen < 5 ? [3 / 8, 6 / 8, 7 / 8] : [0.35, 0.7, 0.85];
  return roll < two ? 2 : roll < three ? 3 : roll < four ? 4 : 5;
}

// The Mega Evolution a held stone brings about, if any.
export function megaForme(species: string, item: string | undefined, rules: Rules): string | undefined {
  const stone = item && Generations.get(rules.gen).items.get(toID(item))?.megaStone;
  return stone ? Object.entries(stone).find(([base]) => toID(base) === toID(species))?.[1] : undefined;
}
// Use the highest possible IV for trainer sets without known values.
export const unlistedIV = 31;
export function laterPokemon(input: Input, rules: Rules, trainer = false) {
  const d = input.details;
  const gen = generation(rules);
  const key = searchKey(input.species);
  // The calculator names regional forms after the place: Marowak-Alola, Tauros-Paldea-Combat.
  const region = d?.form
    ?.replace(/^(Alola|Hisuia|Paldea)n\b/, (_, place) => place.replace("Hisuia", "Hisui"))
    .replace(/^Galarian\b/, "Galar")
    .replace(/^Female$/, "F");
  const exactForm = d?.form && definitionDex(rules.hack)?.row(input.species, d.form)?.form;
  const form =
    region &&
    ((exactForm ? calcSpecies(rules, key + searchKey(exactForm)) : undefined) ??
      calcSpecies(rules, key + searchKey(region)) ??
      calcSpecies(rules, key + searchKey(region) + "combat"));
  const forme = input.forme ? calcSpecies(rules, input.forme) : undefined;
  // Aegislash is only listed by stance. "Both" attacks as Blade and defends as Shield.
  const entry = forme || form || calcSpecies(rules, key) || calcSpecies(rules, key + "both");
  const typing = [d?.type1 || entry?.types[0], d?.type2 || entry?.types[1]];
  const types = [...new Set(typing.filter((t): t is string => !!t && t !== "None"))];
  let model: Pokemon | undefined;
  // These trainer tables supply the in-game IVs and nature and use zero EVs.
  let exact = trainer && [groups.heartgold, groups.black, groups["black-2"]].includes(rules.group);
  if (entry && types.every((t) => gen.types.get(toID(t))?.name === t)) {
    const ivs: Partial<StatsTable> = {},
      evs: Partial<StatsTable> = {};
    for (const [i, name] of modernStats.entries()) {
      const iv = numeric(d?.[(name + " IV") as keyof Details], 31);
      if (iv === undefined) exact = false;
      // Gen II uses DVs. Store them in the calculator's IV representation.
      ivs[keys[i]] = iv ?? (rules.gen === 2 ? (i === 1 ? 18 : 16) : trainer ? unlistedIV : 15);
      evs[keys[i]] = numeric(d?.[(name + " EV") as keyof Details], 252) ?? 0;
    }
    if (rules.gen === 2) {
      ivs.spd = ivs.spa;
      evs.spd = evs.spa;
    }
    // Mega Evolution and Ultra Burst have their own abilities.
    const named = (rules.gen > 5 && forme && forme.abilities?.[0]) || d?.ability;
    const ability = rules.gen >= 3 && named ? gen.abilities.get(toID(named))?.name : undefined;
    const item = d?.item ? gen.items.get(toID(d.item))?.name : undefined;
    const nature = rules.gen >= 3 && d?.nature ? gen.natures.get(toID(d.nature))?.name : undefined;
    if (!nature) exact = false;
    model = new (recorderFor(rules.engine))(gen, entry.name, {
      level: input.statLevel ?? input.level,
      ivs,
      evs,
      ability,
      item,
      nature,
      overrides: { ...entry, types: types as Pokemon["types"] },
    });
    // Black 2 and White 2 apply the Challenge Mode boost after calculating
    // stats. Moves and damage formulas still use the higher battle level.
    if (input.statLevel !== undefined) model.level = input.level;
    // Do not guess a species' first ability when it hasn't been entered.
    model.ability = ability;
  }
  const stats = modernStats.map((name, i) => {
    const raw = d?.[(name + " Stat") as keyof Details];
    const key = keys[i];
    if (raw) {
      const n = numeric(raw, 999);
      if (!n) model = undefined;
      else if (model) {
        model.stats[key] = model.rawStats[key] = n;
        if (key === "hp") model.originalCurHP = n;
      }
      return { value: raw, estimate: false };
    }
    return model
      ? { value: String(model.rawStats[key]), estimate: !exact }
      : { value: "—", estimate: false };
  });
  return { model, types, stats };
}

type Weather = NonNullable<ConstructorParameters<Calculator["Field"]>[0]>["weather"];
type Terrain = NonNullable<ConstructorParameters<Calculator["Field"]>[0]>["terrain"];
const sideFor = (side: Side = {}, partner?: string) => ({
  isFriendGuard: partner === "Friend Guard",
  isBattery: partner === "Battery",
  isPowerSpot: partner === "Power Spot",
  isSteelySpirit: partner === "Steely Spirit",
  isFlowerGift: partner === "Flower Gift",
  isSR: side.stealthRock,
  spikes: side.spikes,
  isReflect: side.reflect,
  isLightScreen: side.lightScreen,
  isAuroraVeil: side.auroraVeil,
  isTailwind: side.tailwind,
  isHelpingHand: side.helpingHand,
  isForesight: side.foresight,
});

// Moves whose power is random are rated at their usual one.
const usualPower: Record<string, number> = { Magnitude: 70, Present: 40 };
function laterResult(
  attacker: Pokemon | undefined,
  defender: Pokemon | undefined,
  name: string,
  rules: Rules,
  { weather, terrain, gravity, crit, double, attacker: mine, defender: theirs, abilities, power = 1, hits }: Situation,
) {
  if (!attacker || !defender || attacker.gen.num !== defender.gen.num || (rules.hack && localChart(rules.hack) && attacker.gen.types !== defender.gen.types)) return;
  const { Move, Field, calculate } = engineFor(rules.engine);
  const gen = attacker.gen;
  const data = calcMove(rules, moveID(name));
  if (!data || data.category === "Status" || data.isZ || data.isMax) return;
  const options = {
    ability: attacker.ability,
    item: attacker.item,
    species: attacker.name,
    isCrit: crit,
    hits,
  };
  const move = new Move(gen, data.name, {
    ...options,
    overrides: usualPower[data.name] ? { basePower: usualPower[data.name] } : power > 1 ? { ...data, basePower: data.basePower * power } : data,
  });
  const field = new Field({
    gameType: double ? "Doubles" : "Singles",
    weather: weather as Weather,
    terrain: terrain as Terrain,
    isGravity: gravity,
    isAuraBreak: abilities?.field.includes("Aura Break"),
    isFairyAura: abilities?.field.includes("Fairy Aura"),
    isDarkAura: abilities?.field.includes("Dark Aura"),
    isBeadsOfRuin: abilities?.field.includes("Beads of Ruin"),
    isSwordOfRuin: abilities?.field.includes("Sword of Ruin"),
    isTabletsOfRuin: abilities?.field.includes("Tablets of Ruin"),
    isVesselOfRuin: abilities?.field.includes("Vessel of Ruin"),
    attackerSide: sideFor(mine, abilities?.attacker),
    defenderSide: sideFor(theirs, abilities?.defender),
  });
  const result = calculate(gen, attacker, defender, move, field);
  // calc 0.12 skips the critical multiplier after the first hit in Gen V–VI.
  // Recalculate those hits individually, carrying forward effects such as Weak Armor.
  const critical = rules.engine === "standard" && (rules.gen === 5 || rules.gen === 6) && result.rawDesc.isCritical;
  // In Gens III–VI the calculator also repeats the first kick's 10 BP.
  const kicks = data.name === "Triple Kick" && rules.gen >= 3 && rules.gen <= 6;
  if ((critical || kicks) && move.hits > 1 && Array.isArray(result.damage) && Array.isArray(result.damage[0])) {
    const { name: _, ...kick } = data;
    const a = attacker.clone(), b = defender.clone();
    let used: boolean[] = [];
    for (let i = 1; i < move.hits; i++) {
      const next = kicks ? new Move(gen, "Triple Kick " + (i + 1), { ...options, overrides: { ...kick, basePower: 10 * (i + 1) } }) : move;
      if (critical) {
        used = checkMultihitBoost(gen, a, b, next, field, result.rawDesc, used[0], used[1]);
        if (b.hasAbility("Multiscale") && b.curHP() === b.maxHP()) b.originalCurHP--;
        const berry = result.rawDesc.defenderItem === b.item && b.item?.endsWith(" Berry");
        if (used[1] || berry) b.item = undefined;
      }
      const { damage } = calculate(gen, a, b, next, field);
      const rolls = Array.isArray(damage) && damage[critical ? 0 : i];
      if (Array.isArray(rolls)) result.damage[i] = rolls;
    }
  }
  const [min, max] = result.range();
  if (!Number.isFinite(min) || !Number.isFinite(max)) return;
  // Zero is only a real answer for a move with a set power, such as an immunity.
  if (!max && data.basePower <= 1) return;
  return { result, hit: { name, hp: defender.rawStats.hp, min, max, ...(data.multihit && { hits: move.hits }) } };
}
type Mon = Pokemon | undefined;
export const laterHit = (attacker: Mon, defender: Mon, name: string, rules: Rules, at: Situation = {}) =>
  laterResult(attacker, defender, name, rules, at)?.hit;
// The rolls of each strike. One list for most moves, or several for a move that strikes repeatedly.
export function laterRolls(attacker: Mon, defender: Mon, name: string, rules: Rules, at: Situation = {}): number[][] | undefined {
  const damage = laterResult(attacker, defender, name, rules, at)?.result.damage;
  if (damage === undefined) return;
  if (typeof damage === "number") return [[damage]];
  if (Array.isArray(damage[0])) return damage as number[][];
  // A pair is two strikes of set damage.
  return damage.length === 2 ? (damage as number[]).map((n) => [n]) : [damage as number[]];
}
// The calculator leaves out moves that go late.
const late: Record<string, number> = {
  vitalthrow: -1, focuspunch: -3, beakblast: -3, shelltrap: -3, revenge: -4, avalanche: -4, counter: -5, mirrorcoat: -5, roar: -6, whirlwind: -6, dragontail: -6, circlethrow: -6, teleport: -6, trickroom: -7,
};
export function priorityOf(name: string, known: number, gen: number) {
  const id = moveID(name);
  if (gen === 1) return id === "quickattack" ? 1 : id === "counter" ? -1 : 0;
  if (id === "endure" && (gen === 3 || gen === 4)) return 3;
  const slow = id === "teleport" && gen < 8 ? 0 : (late[id] ?? 0);
  // Gen II has a single step below the usual.
  return known || (gen === 2 && slow ? -1 : slow);
}
// What a move hits in a double battle, and its place in the order.
export function laterReach(name: string, rules: Rules) {
  const move = calcMove(rules, moveID(name));
  return {
    reach: move?.target === "allAdjacent" ? ("all" as const) : move?.target === "allAdjacentFoes" ? ("foes" as const) : ("one" as const),
    priority: priorityOf(name, move?.priority ?? 0, rules.gen),
    type: String(move?.type ?? ""),
  };
}
// What a move does to its own user, and what its touch sets off.
export function laterTraits(name: string, rules: Rules) {
  const move = calcMove(rules, moveID(name));
  const part = (list?: readonly [number, number]) => (list ? list[0] / list[1] : 0);
  return {
    drain: part(move?.drain),
    recoil: part(move?.recoil),
    // These cost a share of the user's own health, whatever they deal.
    cost: move?.struggleRecoil ? 1 / 4 : move?.mindBlownRecoil ? 1 / 2 : 0,
    contact: !!move?.flags.contact,
    multihit: !!move?.multihit,
    sound: !!move?.flags.sound,
    secondary: !!move?.secondaries,
    willCrit: !!move?.willCrit,
  };
}
// How many hits it takes and how likely that is, with hazards, items and weather counted in.
export function laterChance(attacker: Mon, defender: Mon, name: string, rules: Rules, at: Situation = {}): Chance | undefined {
  const found = laterResult(attacker, defender, name, rules, at);
  if (!found?.hit.max) return;
  const { chance, n, text } = found.result.kochance(false);
  return n ? { n, ...(chance !== undefined && { chance }), text } : undefined;
}
