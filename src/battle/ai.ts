import type { Game } from "../games.ts";
import { moveID as findMove } from "../move-catalog.ts";
import { searchKey as keyFor } from "../utils/pokemon.ts";
import type { Combatant } from "../red/battle.ts";
import { multiplier } from "../red/battle.ts";
import type { BoostStat, FieldState } from "./conditions.ts";
import type { Act, Body, Scene } from "./fight.ts";
import type { EarlyData } from "./early-ai.ts";
import * as fx from "./effects.ts";

// How a trainer in Gen III or IV decides what to do, played from the games' own scoring scripts.
// tools/trainer-ai.mjs compiles those. Each move starts at 100 points, the script adds and takes
// away, and the highest wins. Before that, the trainer looks at switching and at its bag. The
// games' bugs are kept, because they decide what really happens.
// The same few names come up thousands of times.
function remembered(find: (name: string) => string) {
  const found = new Map<string, string>();
  return (name: string) => {
    let id = found.get(name);
    if (id === undefined) found.set(name, (id = find(name)));
    return id;
  };
}
const moveID = remembered(findMove),
  searchKey = remembered(keyFor);

type Step = [code: string, ...rest: (string | number)[]];
// Gen I adds the name of a routine and how often it can act. Gen II adds flags for items and switching.
type Row = [flags: number, items: (string | null)[], first?: number, others?: string[] | null, habit?: string | number, uses?: number];
type Data = {
  // Where each flag's part starts.
  starts: number[];
  ops: Step[];
  tables: Record<string, (string | number)[]>;
  moves: Record<string, [effect: string, power: number, type: string, kind?: string]>;
  items: Record<string, [effect: string, fling?: number]>;
  abilities: Record<string, string[]>;
  trainers: Record<string, Record<string, Row | Record<string, Row>>>;
};
const scripts = {
  red: () => import("../../data/ai/red.json", { with: { type: "json" } }),
  yellow: () => import("../../data/ai/yellow.json", { with: { type: "json" } }),
  gold: () => import("../../data/ai/gold.json", { with: { type: "json" } }),
  crystal: () => import("../../data/ai/crystal.json", { with: { type: "json" } }),
  ruby: () => import("../../data/ai/ruby.json", { with: { type: "json" } }),
  emerald: () => import("../../data/ai/emerald.json", { with: { type: "json" } }),
  firered: () => import("../../data/ai/firered.json", { with: { type: "json" } }),
  platinum: () => import("../../data/ai/platinum.json", { with: { type: "json" } }),
};
type Script = keyof typeof scripts;
const scriptOf: Partial<Record<Game, Script>> = {
  red: "red", blue: "red", yellow: "yellow", gold: "gold", silver: "gold", crystal: "crystal",
  ruby: "ruby", sapphire: "ruby", emerald: "emerald", firered: "firered", leafgreen: "firered",
  diamond: "platinum", pearl: "platinum", platinum: "platinum", heartgold: "platinum", soulsilver: "platinum",
};
const loaded = new Map<Script, Data>();
// Whether this game's trainers can be played. It says nothing about any one of them.
export const hasMinds = (game: Game) => !!scriptOf[game];
export async function loadMinds(game: Game) {
  const name = scriptOf[game];
  if (name && !loaded.has(name)) loaded.set(name, (await scripts[name]()).default as unknown as Data);
}

// One fight's trainer. For two trainers, `first` is how many of the team are the first one's.
export type Mind = {
  script: Script;
  data: Data;
  flags: number;
  items: (string | null)[][];
  first?: number;
  // For Gens I and II, whose rules are in src/battle/early-ai.ts.
  gen?: 1 | 2;
  early?: EarlyData;
  habit?: string;
  habits?: number;
  uses?: number;
};
export function mindFor(game: Game, step: string, choice?: string): Mind | undefined {
  const script = scriptOf[game];
  const data = script && loaded.get(script);
  const fight = data?.trainers[game]?.[step];
  if (!script || !data || !fight) return;
  const row = Array.isArray(fight) ? fight : ((choice && fight[choice]) || Object.values(fight)[0]);
  const [flags, items, first, others, habit, uses] = row;
  if (["red", "yellow", "gold", "crystal"].includes(script)) {
    const gen = ["red", "yellow"].includes(script) ? 1 : 2;
    return { script, data, flags, items: [items], gen, early: data as unknown as EarlyData, ...(typeof habit === "string" && { habit, uses }), ...(typeof habit === "number" && { habits: habit }) };
  }
  return { script, data, flags, items: others ? [items, others] : [items], ...(first && { first }) };
}

// What a Pokémon has shown and been through since it came out.
export type Memo = {
  used: string[];
  last?: string;
  // The last move that hit it, and the slot it came from.
  struck?: { move: string; by: number };
  ability?: boolean;
  item?: string;
  guards: number;
  stock: number;
  // Moves it got off, and how many times running it used the last one.
  took: number;
  run?: number;
  // The last move it used since either side last changed.
  seen?: string;
  // How many times its trainer has stepped in for it.
  items?: number;
};
export const memo = (): Memo => ({ used: [], guards: 0, stock: 0, took: 0 });
type Who = "party" | "opponents";
type Spot = { side: Who; i: number };
// What the fight tells a trainer.
export type Board = {
  gen: number;
  turn: number;
  scene: Scene;
  field: FieldState;
  teams: Record<Who, Combatant[]>;
  memoOf(side: Who, i: number): Memo;
  abilityOf(side: Who, i: number): string;
  itemOf(side: Who, i: number): string;
  typesOf(side: Who, i: number): readonly string[];
  speedOf(side: Who, i: number): number;
  // One strike's highest roll, not critical. It leaves out abilities that only take in a type.
  damage(from: Spot, to: Spot, move: string): number;
  // What's left in each trainer's bag. A used item leaves a gap, as it does in the games.
  bags: (string | null)[][];
  // How many times an opponent has acted since the last one fell.
  acted: number;
  keyOf(i: number): string;
  random(): number;
};
export type Choice = { act: Act; used?: number[] };

// Stages above normal, added up. Accuracy and evasion count as well.
const raised = ({ boosts, sight }: Body) => [...Object.values(boosts), sight?.acc, sight?.eva].reduce((n: number, x) => n + Math.max(0, x ?? 0), 0);

const third = ["EXPLOSION", "DREAM_EATER", "RAZOR_WIND", "SKY_ATTACK", "RECHARGE", "SKULL_BASH", "SOLAR_BEAM", "SPIT_UP", "FOCUS_PUNCH", "SUPERPOWER", "ERUPTION", "OVERHEAT"];
const fourth = [
  "FAINT_SELF_HALVE_TARGET_DEFENSE", "RECOVER_DAMAGE_SLEEP", "CHARGE_TURN_HIGH_CRIT", "CHARGE_TURN_HIGH_CRIT_FLINCH", "RECHARGE_AFTER", "CHARGE_TURN_DEF_UP", "SKIP_CHARGE_TURN_IN_SUN",
  "SPIT_UP", "HIT_LAST_FAIL_IF_HIT", "LOWER_OWN_ATK_AND_DEF", "DECREASE_POWER_WITH_LESS_USER_HP", "HIT_FIRST_IF_TARGET_ATTACKING", "RECOIL_HALF",
];
const worked = [
  "RANDOM_POWER_BASED_ON_IVS", "POWER_BASED_ON_LOW_SPEED", "NATURAL_GIFT", "JUDGMENT", "40_DAMAGE_FLAT", "LEVEL_DAMAGE_FLAT", "RANDOM_DAMAGE_1_TO_150_LEVEL", "POWER_BASED_ON_FRIENDSHIP",
  "POWER_BASED_ON_LOW_FRIENDSHIP", "20_DAMAGE_FLAT", "INCREASE_POWER_WITH_WEIGHT",
];
const trapping = ["shadowtag", "magnetpull", "arenatrap"];
const hiddenTypes = ["Fighting", "Flying", "Poison", "Ground", "Rock", "Bug", "Ghost", "Steel", "Fire", "Water", "Grass", "Electric", "Psychic", "Ice", "Dragon", "Dark"];
const cap = (type: string) => type[0].toUpperCase() + type.slice(1);

export function decide(mind: Mind, board: Board, i: number, taken: number[] = [], able?: string[]): Choice {
  const { data, script, first } = mind;
  const { gen, scene, field, teams, random, abilityOf, typesOf, memoOf } = board;
  const { starts, ops, tables } = data;
  const old = gen === 3;
  const side = "opponents" as const,
    other = "party" as const;
  const roll = (n: number) => Math.floor(random() * n);
  const mine: Spot = { side, i };
  const me = scene[side][i];
  const slot = scene.out[side].indexOf(i);
  const double = scene.out[side].length > 1;
  const own = teams[side][i];
  const moves = (able ?? own.moves).slice(0, 4);
  const ability = (s: Spot) => searchKey(abilityOf(s.side, s.i));
  const factsOf = (name: string) => data.moves[moveID(name)] ?? ["HIT", 0, "normal", "status"];

  // The one straight across, then its partner.
  const facing = [slot, 1 - slot].flatMap((at) => (scene.out[other][at] == null ? [] : [{ side: other, i: scene.out[other][at]! }]));

  // How effective a move is, by type and the few abilities the games check here.
  function typeOf(name: string, from?: Spot): string {
    const [, , type] = factsOf(name);
    if (old || !from) return cap(type);
    const id = moveID(name);
    if (id === "hiddenpower") {
      const ivs = teams[from.side][from.i].model?.ivs;
      if (!ivs) return "Normal";
      const n = [ivs.hp, ivs.atk, ivs.def, ivs.spe, ivs.spa, ivs.spd].reduce((sum, iv, at) => sum + ((iv & 1) << at), 0);
      return hiddenTypes[Math.floor((n * 15) / 63)];
    }
    if (id === "weatherball") return { Sun: "Fire", Rain: "Water", Sand: "Rock", Hail: "Ice" }[field.weather ?? ""] ?? "Normal";
    return cap(type);
  }
  function factors(type: string, to: Spot) {
    return [...new Set(typesOf(to.side, to.i))].map((t) => multiplier(type, [t], gen as 3) ?? 1);
  }
  type Worth = "immune" | "super" | "resisted" | "";
  function worth(name: string, from: Spot, to: Spot, anyPower = false): Worth {
    const type = typeOf(name, from),
      power = factsOf(name)[1];
    const firm = !old && ability(from) === "moldbreaker";
    if (type === "Ground" && !firm && ability(to) === "levitate" && (old || (!field.gravity && board.itemOf(to.side, to.i) !== "Iron Ball"))) return "immune";
    const total = factors(type, to).reduce((n, f) => n * f, 1);
    const found = !total ? "immune" : !power && !anyPower ? "" : total > 1 ? "super" : total < 1 ? "resisted" : "";
    return ability(to) === "wonderguard" && !firm && power && found !== "super" ? "immune" : found;
  }
  // The same thing as a number out of 40, the way the scripts ask for it.
  function points(name: string, to: Spot) {
    const type = typeOf(name, mine);
    const same = typesOf(side, i).includes(type);
    let n = 40;
    if (same) n = !old && ability(mine) === "adaptability" ? 80 : 60;
    const kind = worth(name, mine, to);
    const lifted = type === "Ground" && ability(to) === "levitate";
    if (!old && kind === "immune") return 0;
    if (!lifted || (!old && kind !== "immune")) for (const f of factors(type, to)) n = Math.floor(n * f);
    if (!old && factsOf(name)[1]) {
      if (kind === "super" && ["filter", "solidrock"].includes(ability(to)) && ability(mine) !== "moldbreaker") n = Math.floor((n * 3) / 4);
      if (kind === "super" && board.itemOf(side, i) === "Expert Belt") n = Math.floor(n * 1.2);
      if (kind === "resisted" && ability(mine) === "tintedlens") n *= 2;
    }
    return ({ 120: 80, 240: 160, 30: 20, 15: 10 } as Record<number, number>)[n] ?? n;
  }

  // Every move's damage, with one roll set for each move this turn.
  const rolls = moves.map(() => 100 - roll(16));
  const countable = (name: string) => {
    const [effect, power] = factsOf(name);
    return old ? power > 1 && !third.includes(effect) : worked.includes(effect) || (power > 1 && !fourth.includes(effect));
  };
  function harm(name: string, from: Spot, to: Spot, percent: number) {
    let n = factsOf(name)[0] === "RANDOM_DAMAGE_1_TO_150_LEVEL" && !old ? (worth(name, from, to, true) === "immune" ? 0 : Math.floor((teams[from.side][from.i].level * (roll(11) + 5)) / 10)) : board.damage(from, to, name);
    n = Math.floor((n * percent) / 100);
    return old ? Math.max(1, n) : n;
  }
  const harms = (list: string[], from: Spot, to: Spot, vary: boolean) => list.map((name, at) => (countable(name) ? harm(name, from, to, vary ? (rolls[at] ?? 100) : 100) : 0));

  // Whoever could come in. Two trainers don't share a team.
  const belongs = (j: number) => !first || j < first === (slot >= 0 ? slot === 0 : i < first);
  const bench = teams[side].flatMap((_, j) => (scene[side][j].hp > 0 && !scene.out[side].includes(j) && !taken.includes(j) && belongs(j) ? [j] : []));
  const effectiveAgainst = (list: Spot[], sure: boolean) => list.some((to) => moves.some((m) => worth(m, mine, to) === "super" && (sure || roll(10) !== 0)));
  const struck = () => {
    const hit = memoOf(side, i).struck;
    // Whoever stands there now is taken for the attacker.
    const by = hit && scene.out[other][hit.by];
    return hit && by != null && factsOf(hit.move)[1] ? { move: hit.move, by } : undefined;
  };
  // Someone who takes the last hit well and can hit back hard. The chance is one in `odds` for each such move.
  function answer(kind: Worth, odds: number) {
    const hit = struck();
    if (!hit) return;
    const from = { side: other, i: hit.by };
    return bench.find((j) => worth(hit.move, from, { side, i: j }, !old) === kind && teams[side][j].moves.some((m) => worth(m, { side, i: j }, from, !old) === "super" && roll(odds) === 0));
  }
  function change(): number | undefined {
    const marks = me.marks ?? {};
    const foes = facing.map(ability);
    if (["BIND", "MEAN_LOOK", "INGRAIN"].some((m) => marks[m]) || foes.includes("shadowtag") || foes.includes("arenatrap")) return;
    if (typesOf(side, i).includes("Steel") && [...facing, ...scene.out[side].flatMap((j) => (j === null || j === i ? [] : [{ side, i: j }]))].some((s) => ability(s) === "magnetpull")) return;
    if (!bench.length) return;
    const best = () => replacement(mind, board, i, taken) ?? bench[0];
    // It would fall to Perish Song at the end of this turn.
    if (marks.PERISH_SONG?.left === 1) return best();
    const [foe] = facing;
    if (foe && !double && ability(foe) === "wonderguard" && !effectiveAgainst([foe], true)) {
      const found = bench.find((j) => teams[side][j].moves.some((m) => worth(m, { side, i: j }, foe, !old) === "super" && roll(3) < 2));
      if (found !== undefined) return found;
    }
    // Nothing it knows does anything.
    const attacks = moves.filter((m) => factsOf(m)[1]);
    if (!old && attacks.length > 1 && facing.length && attacks.every((m) => facing.every((to) => factors(typeOf(m, mine), to).includes(0)))) {
      const tries = (kind: Worth, lucky: () => boolean) => bench.find((j) => teams[side][j].moves.some((m) => factsOf(m)[1] && facing.some((to) => worth(m, { side, i: j }, to, true) === kind && lucky())));
      const found = tries("super", () => roll(3) < 2) ?? tries("", () => roll(2) === 0);
      if (found !== undefined) return found;
    }
    // Someone who takes in the last hit.
    const hit = struck();
    const skip = effectiveAgainst(facing, true) && roll(3) !== 0;
    const absorbs = hit && { fire: "flashfire", water: "waterabsorb", electric: "voltabsorb" }[factsOf(hit.move)[2]];
    if (!skip && absorbs && ability(mine) !== absorbs) {
      const found = bench.find((j) => ability({ side, i: j }) === absorbs && roll(2));
      if (found !== undefined) return found;
    }
    if (me.status === "slp" && ability(mine) === "naturalcure" && me.hp >= Math.floor(me.max / 2)) {
      if (!hit && roll(2)) return best();
      const found = answer("immune", 1) ?? answer("resisted", 1);
      if (found !== undefined) return found;
      if (roll(2)) return best();
    }
    if (effectiveAgainst(facing, false)) return;
    if (raised(me) > 3) return;
    return answer("immune", 2) ?? answer("resisted", 3);
  }
  function treat(): Choice | undefined {
    // Embargo only came in with Gen IV, which minds it.
    if (me.marks?.EMBARGO) return;
    const bag = board.bags[first && slot === 1 ? 1 : 0] ?? [];
    const alive = teams[side].filter((_, j) => scene[side][j].hp > 0 && belongs(j)).length;
    const kinds = fx.bag(gen);
    let found: string | undefined;
    const used: number[] = [];
    for (const [at, item] of bag.entries()) {
      if (at && alive > bag.length - at + 1) continue;
      const kind = item && kinds[item];
      if (!kind) continue;
      const low = me.hp < Math.floor(me.max / 4);
      if (item === "Full Restore") found = low ? item : found;
      else if (kind.heals) found = low || me.max - me.hp > Math.min(255, kind.heals) ? item : found;
      // In Gen IV a Full Heal is only thought of for sleep.
      else if (kind.cures) found = me.status && (old || me.status === "slp") ? item : found;
      else if (kind.raises) found = !me.turns ? item : found;
      if (!found) continue;
      used.push(at);
      if (old) break;
      // Gen IV never stops looking, so it takes every later item its rule allows out of the bag too.
    }
    return found ? { act: { item: found }, used } : undefined;
  }

  // The script for one move against one target.
  function score(at: number, to: Spot, flags: number, begin: number) {
    const name = moves[at],
      id = moveID(name),
      [effect, , moveType] = factsOf(name);
    const friendly = to.side === side;
    let points_ = begin;
    let result: string | number | string[] = 0;
    const partner = (s: Spot | undefined, whose: number): Spot | undefined => {
      if (!s) return;
      const j = scene.out[s.side][1 - whose];
      return j == null ? undefined : { side: s.side, i: j };
    };
    const spots: Record<string, Spot | undefined> = { me: mine, foe: to, ally: partner(mine, slot), other: partner(to, scene.out[to.side].indexOf(to.i)) };
    const percent = (s: Spot) => Math.floor((scene[s.side][s.i].hp * 100) / scene[s.side][s.i].max);
    const stages = (s: Spot | undefined, stat: string) => 6 + (s ? ((stat === "acc" || stat === "eva" ? scene[s.side][s.i].sight?.[stat] : scene[s.side][s.i].boosts[stat as BoostStat]) ?? 0) : 0);
    const kin = (s: Spot) => s.side === side && s.i === i;
    const pair = (s: Spot) => data.abilities[searchKey(teams[s.side][s.i].species)] ?? [ability(s)];
    // An ability it hasn't seen is a guess, unless it keeps others from leaving.
    const known = (s: Spot) => (memoOf(s.side, s.i).ability || trapping.includes(ability(s)) ? ability(s) : undefined);
    const heldBy = (s: Spot) => searchKey(kin(s) ? board.itemOf(s.side, s.i) : (memoOf(s.side, s.i).item ?? ""));
    const marked = (s: Spot | undefined, name: string) =>
      !!s && (name === "SUBSTITUTE" ? !!scene[s.side][s.i].decoy : name === "LEECH_SEED" ? !!scene[s.side][s.i].seeded : name === "ABILITY_SUPPRESSED" ? scene[s.side][s.i].ability === "" : !!scene[s.side][s.i].marks?.[name]);
    const knows = (s: Spot | undefined, whose: string) => (!s ? [] : whose === "me" ? moves.map(moveID) : whose === "ally" ? teams[s.side][s.i].moves.map(moveID) : memoOf(s.side, s.i).used);
    const quicker = (a: Spot, b: Spot) => {
      const gap = board.speedOf(a.side, a.i) - board.speedOf(b.side, b.i);
      return !gap ? (roll(2) ? 2 : 0) : gap > 0 === !field.trickRoom ? 0 : 1;
    };
    const reserves = (s: Spot) => (s.side === side ? teams[side].filter((_, j) => scene[side][j].hp > 0 && !scene.out[side].includes(j) && belongs(j)).length : teams[other].filter((_, j) => scene[other][j].hp > 0 && !scene.out[other].includes(j)).length);
    const strength = (vary: boolean, two = false) => {
      if (!countable(name)) return 0;
      const all = harms(moves, mine, to, vary);
      const { ally } = spots;
      const rest = two && ally ? harms(teams[ally.side][ally.i].moves.slice(0, 4), ally, to, vary) : [];
      return [...all, ...rest].some((n) => n > all[at]) ? 1 : 2;
    };
    function load(what: string, a: string | number, b: string | number): string | number | string[] {
      const s = spots[a as string];
      const memory = s && memoOf(s.side, s.i);
      switch (what) {
        case "turn": return board.turn;
        case "type": {
          if (a === "move") return moveType;
          const whose = spots[String(a).slice(0, -1)];
          const types = whose ? typesOf(whose.side, whose.i) : [];
          return (types[Number(String(a).at(-1)) - 1] ?? types[0] ?? "normal").toLowerCase();
        }
        case "isType": return s && typesOf(s.side, s.i).includes(cap(b as string)) ? 1 : 0;
        case "strength": return strength(!!a);
        case "strengthOfTwo": return strength(!!a, true);
        case "lastMove": return memory?.last ?? 0;
        case "reserves": return s ? reserves(s) : 0;
        case "effect": return effect;
        case "ability": {
          if (!s) return "none";
          if (kin(s) || (!old && a === "ally")) return ability(s);
          const list = pair(s);
          return known(s) ?? list[list.length > 1 ? roll(2) : 0];
        }
        case "trueAbility": return s ? ability(s) : "none";
        case "hasAbility": {
          if (!s) return 0;
          if (a === "me" || a === "ally") return ability(s) === b ? 1 : 0;
          const sure = known(s);
          if (sure) return sure === b ? 1 : 0;
          const list = pair(s);
          return !list.includes(b as string) ? 0 : list.length > 1 ? 2 : 1;
        }
        case "weather": {
          const now = { Sun: "Sun", Rain: "Rain", Sand: "Sand", Hail: "Hail" }[field.weather ?? ""];
          // With clear skies, Gen III reads whatever it looked up before.
          return now ?? (old ? (result as string) : "Clear");
        }
        case "gender": return s ? (teams[s.side][s.i].details?.gender?.toLowerCase() ?? "unknown") : "unknown";
        case "fresh": return s && !scene[s.side][s.i].turns ? 1 : 0;
        case "turnsOut": return s ? scene[s.side][s.i].turns : 0;
        case "stockpile": return memory?.stock ?? 0;
        case "double": return double ? 1 : 0;
        case "battle": return double ? ["DOUBLES"] : [];
        case "holds": return (s && data.items[heldBy(s)]?.[0]) ?? "NONE";
        case "item": return s ? searchKey(board.itemOf(s.side, s.i)) || 0 : 0;
        case "spentItem": return s && scene[s.side][s.i].spent ? searchKey(teams[s.side][s.i].details?.item ?? "") || 0 : 0;
        case "fling": return (s && data.items[searchKey(board.itemOf(s.side, s.i))]?.[1]) ?? 0;
        case "guards": return memory?.guards ?? 0;
        case "typeOf": return factsOf(String(result))[2];
        case "powerOf": return factsOf(String(result))[1];
        case "effectOf": return factsOf(String(result))[0];
        case "lastClass": return (memoOf(to.side, to.i).last && factsOf(memoOf(to.side, to.i).last!)[3]) ?? "physical";
        case "layers": {
          const down = s && field[s.side];
          return Number((b === "SPIKES" ? down?.spikes : down?.toxicSpikes) ?? 0);
        }
        case "stageGap": return stages(s, b as string) - stages(mine, b as string);
        case "raised": return s ? raised(scene[s.side][s.i]) : 0;
        case "speedRank": return s ? [...facing, mine, ...(spots.ally ? [spots.ally] : [])].filter((x) => !(x.side === s.side && x.i === s.i) && quicker(x, s) === 0 && board.speedOf(x.side, x.i) !== board.speedOf(s.side, s.i)).length : 0;
        // It's never known to be running out.
        case "pp": return 10;
        default: throw new Error("The trainer script asks for " + what + ".");
      }
    }
    const has = (list: string | number, status?: string) => !!status && String(list).split(",").includes(status);
    const team = (s: Spot) => teams[s.side].flatMap((_, j) => (scene.out[s.side].includes(j) || scene[s.side][j].hp <= 0 ? [] : [j]));
    // Whether a jump is taken.
    function test(code: string, [a, b, c]: (string | number)[]): boolean {
      if (code[0] === "!" && code !== "!=") return !test(code.slice(1), [a, b, c]);
      const s = spots[a as string];
      const against = (n: number, sign: string, m: number) => (sign === "<" ? n < m : sign === ">" ? n > m : sign === "=" ? n === m : n !== m);
      if (code.startsWith("hp")) return !!s && against(percent(s), code.slice(2), b as number);
      if (code.startsWith("stage")) return !!s && against(stages(s, b as string), code.slice(5), c as number);
      switch (code) {
        case "random<": return roll(256) < (a as number);
        case "<": return Number(result) < (a as number);
        case ">": return Number(result) > (a as number);
        case "=": return result === a;
        case "!=": return result !== a;
        case "mask": return (result as string[]).includes(String(a));
        case "in": return tables[a].includes(result as string);
        case "status": return !!s && has(b, scene[s.side][s.i].status);
        case "mark": return marked(s, b as string);
        case "side": {
          if (!s) return false;
          const there = field[s.side];
          const laid = { REFLECT: there?.reflect, LIGHT_SCREEN: there?.lightScreen, SPIKES: there?.spikes, STEALTH_ROCK: there?.stealthRock, TOXIC_SPIKES: there?.toxicSpikes, TAILWIND: there?.tailwind, SAFEGUARD: there?.safeguard, MIST: there?.mist, LUCKY_CHANT: there?.luckyChant, FUTURE_SIGHT: scene.coming.some((c) => !c.heals && c.side === s.side) } as Record<string, unknown>;
          return !!laid[b];
        }
        case "field": return !!(a === "TRICK_ROOM" ? field.trickRoom : a === "GRAVITY" && field.gravity);
        case "move": return id === a;
        case "effect": return effect === a;
        case "effective": return points(name, to) === a;
        case "speed=": return quicker(mine, to) === a;
        case "kills":
          if (old ? factsOf(name)[1] < 2 : !countable(name)) return false;
          return harm(name, mine, to, a ? rolls[at] : 100) >= scene[to.side][to.i].hp;
        case "knows": return (old || a !== "other") && knows(s, a as string).includes(b as string);
        case "knowsEffect": return knows(s, a as string).some((m) => factsOf(m)[0] === b);
        // Gen III wants an exact match, which a list of several can't be.
        case "teamStatus": return !!s && (!old || !String(b).includes(",")) && team(s).some((j) => has(b, scene[s.side][j].status));
        case "teamHurt": return !!s && scene[s.side].some((x, j) => j !== s.i && x.hp !== x.max);
        // PP isn't counted.
        case "teamTired": return false;
        case "level": {
          const gap = own.level - teams[to.side][to.i].level;
          return a === 0 ? gap > 0 : a === 1 ? gap < 0 : !gap;
        }
        case "ally": return friendly;
        case "item": return !!s && (old ? false : (s.side === side ? searchKey(board.itemOf(s.side, s.i)) : heldBy(s)) === b);
        case "harmless": return !moves.some((m) => factsOf(m)[1]);
        case "lastResort": return !!s && s.i === i && moves.length > 1 && memoOf(side, i).used.length >= moves.length - 1;
        case "superEffective": return effectiveAgainst(facing, true);
        case "down": return !s;
        case "teamHitsHarder": {
          const most = Math.max(0, ...harms(moves, mine, to, !!a));
          // The games keep using the stats of the one that's out.
          return teams[side].some((m, j) => j !== i && scene[side][j].hp > 0 && Math.max(0, ...harms(m.moves.slice(0, 4), mine, to, !!a)) > most);
        }
        case "hitsHarder": {
          const last = s && memoOf(s.side, s.i).last;
          return !!last && !!factsOf(last)[1] && harm(last, s!, to, b ? rolls[at] : 100) > Math.max(0, ...harms(moves, mine, to, !!b));
        }
        default: throw new Error("The trainer script asks whether " + code + ".");
      }
    }
    for (let bit = 0; bit < starts.length && flags >> bit; bit++) {
      if (!((flags >> bit) & 1)) continue;
      const back: number[] = [];
      for (let pc = starts[bit], steps = 0; steps < 5000; steps++) {
        const [code, ...rest] = ops[pc];
        pc++;
        if (code === "score") points_ = Math.max(0, points_ + (rest[0] as number));
        else if (code === "load") result = load(rest[0] as string, rest[1], rest[2]);
        else if (code === "goto") pc = rest[0] as number;
        else if (code === "call") {
          back.push(pc);
          pc = rest[0] as number;
        } else if (code === "end") {
          if (!back.length) break;
          pc = back.pop()!;
        } else if (test(code, rest)) pc = rest.at(-1) as number;
      }
    }
    return points_;
  }
  function choose(to: Spot, flags: number) {
    const scores = moves.map((_, at) => score(at, to, flags, 100));
    const most = Math.max(...scores);
    const best = scores.flatMap((n, at) => (n === most ? [at] : []));
    // Ruby and FireRed count a new best move twice, so it wins ties more often.
    if (script !== "emerald" && old && best[0]) best.splice(1, 0, best[0]);
    return { move: moves[best[roll(best.length)]], most };
  }

  const next = change();
  if (next !== undefined) return { act: { switch: board.keyOf(next) } };
  const item = treat();
  if (item) return item;
  if (!moves.length || !facing.length) return { act: {} };
  const target = (to: Spot) => ({ target: (teams.party[to.i] as Combatant & { id?: string }).id ?? String(to.i) });
  if (!double) return { act: { move: choose(facing[0], mind.flags).move } };
  if (old && script !== "emerald") {
    const to = facing[facing.length > 1 ? roll(2) : 0];
    return { act: { move: choose(to, mind.flags).move, ...target(to) } };
  }
  const flags = mind.flags | (1 << 7);
  const ally = scene.out[side][1 - slot];
  const all = [...(scene.out[other] as (number | null)[]).flatMap((j) => (j === null ? [] : [{ side: other as Who, i: j }])), ...(ally == null ? [] : [{ side: side as Who, i: ally }])].flatMap((to) => {
    const found = choose(to, flags);
    // Of the moves worth aiming at a partner, the planner only plays Helping Hand.
    return to.side === side && (found.most < 100 || moveID(found.move) !== "helpinghand") ? [] : [{ to, ...found }];
  });
  const most = Math.max(...all.map((x) => x.most));
  const best = all.filter((x) => x.most === most);
  const pick = best[roll(best.length)];
  return { act: { move: pick.move, ...(pick.to.side === other && target(pick.to)) } };
}

// Who a trainer sends out next: first by typing, then by damage, then in order. Nobody, if a
// partner's Pokémon are all that's left.
export function replacement(mind: Mind, board: Board, i: number, taken: number[] = [], slot = board.scene.out.opponents.indexOf(i)): number | undefined {
  const { data, first } = mind;
  const { gen, scene, teams, random, typesOf, abilityOf, field } = board;
  const old = gen === 3;
  const belongs = (j: number) => !first || j < first === (slot >= 0 ? slot === 0 : i < first);
  const bench = teams.opponents.flatMap((_, j) => (scene.opponents[j].hp > 0 && !scene.out.opponents.includes(j) && !taken.includes(j) && belongs(j) ? [j] : []));
  if (bench.length < 2) return bench[0];
  const foes = scene.out.party.filter((j): j is number => j !== null);
  // Both sides can fall at once. Then there's nobody to compare with.
  if (!foes.length) return bench[0];
  const foe = foes[foes.length > 1 ? Math.floor(random() * 2) : 0];
  const factsOf = (name: string) => data.moves[moveID(name)] ?? ["HIT", 0, "normal"];
  const factor = (type: string, types: readonly string[]) => [...new Set(types)].reduce((n, t) => n * (multiplier(type, [t], gen as 3) ?? 1), 1);
  const two = (types: readonly string[]) => [types[0], types[1] ?? types[0]];
  const strong = (j: number) =>
    teams.opponents[j].moves.some((m) => {
      const [, power, type] = factsOf(m);
      if (old && !power) return false;
      if (type === "ground" && abilityOf("party", foe) === "Levitate" && !field.gravity) return false;
      return factor(cap(type), typesOf("party", foe)) > 1;
    });
  // Gen III means to find who resists best, but picks who's hurt most. Gen IV looks at what hits hardest.
  const rating = (j: number) =>
    old ? two(typesOf("party", foe)).reduce((n, t) => Math.floor(n * factor(t, typesOf("opponents", j))), 10) : two(typesOf("opponents", j)).reduce((n, t) => n + Math.floor(40 * factor(t, typesOf("party", foe))), 0) & 255;
  const ranked = bench.map((j) => ({ j, n: rating(j) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n || a.j - b.j);
  const typed = ranked.find((x) => strong(x.j));
  if (typed) return typed.j;
  // Their moves, but with the stats of the one that just left. Totals over 255 wrap around.
  let most = 0,
    found: number | undefined;
  for (const j of bench)
    for (const name of teams.opponents[j].moves) {
      const power = factsOf(name)[1];
      const damage = power === 1 ? 0 : power ? board.damage({ side: "opponents", i }, { side: "party", i: foe }, name) : 2;
      const n = old ? damage : damage & 255;
      if (most < n) {
        most = n & 255;
        found = j;
      }
    }
  return found ?? bench[0];
}
// Which bags to start with.
export const bagsOf = (mind: Mind) => mind.items.map((list) => [...list] as (string | null)[]);
