import { bagsOf, decide, lasting, memo, replacement, type Board, type Choice, type Memo, type Mind } from "./ai.ts";
import { damageOdds, hitRange, moveInfo, moveReach, multiplier, type Combatant } from "../red/battle.ts";
import { moveID } from "../move-catalog.ts";
import { engineFor } from "./engine.ts";
import { laterRolls, laterTraits } from "./generations.ts";
import { holds, speed } from "./plan.ts";
import { across, drawnTo, supported, type Out, type Place, type Who } from "./turn.ts";
import { boostFactor, boostStats, facing, statuses, type BoostStat, type FieldState, type Side, type Status } from "./conditions.ts";
import { landed, signed, staged, stagesOf, type Stages } from "./stages.ts";
import type { Branch } from "./forks.ts";
import * as fx from "./effects.ts";

// A whole fight, played from a plan: what each Pokémon does in each turn, and how the dice fall.
// Every turn starts from where the one before it ended. It is all plain data. Party Pokémon go by
// member ID in a plan and opponents by their place in the team, from "0".
export type Luck = "worst" | "average" | "best";
// How one action turns out. "works" is the unlikely thing: a 10% burn, waking up, thawing, a
// second Protect in a row. Leave it out to follow the plan's luck.
export type Result = "low" | "average" | "high" | "crit" | "miss" | "works";
export type Act = {
  // Left out, its strongest attack. Null does nothing.
  move?: string | null;
  switch?: string;
  item?: string;
  target?: string;
  result?: Result;
  // Who comes in when the move brings someone out, for U-turn or Roar.
  to?: string;
};
export type TurnPlan = Partial<Record<Who, Record<string, Act>>> & {
  // Who replaces the fainted at the end of the turn, first to last.
  next?: Partial<Record<Who, string[]>>;
};
// Forks are other ways on from the last turn. Playing a plan ignores them: see forks.ts.
// With `ai`, opponents without an act of their own choose one the way their game’s trainers do.
export type FightPlan = { luck?: Luck; ai?: boolean; leads?: Partial<Record<Who, string[]>>; turns: TurnPlan[]; forks?: Branch[] };

// One Pokémon, as it stands.
export type Body = {
  hp: number;
  max: number;
  status?: Status;
  // Turns of sleep still to lose, or how far bad poison has come.
  clock?: number;
  boosts: Stages;
  // The held item is used up or gone.
  spent?: boolean;
  // Full turns since it came out.
  turns: number;
  // The only move a Choice item allows.
  lock?: string;
  charging?: { move: string; target?: number; hidden?: boolean };
  resting?: boolean;
  seeded?: boolean;
  // Health left in its Substitute.
  decoy?: number;
  // It protected itself last turn, so doing it again may fail.
  guarded?: boolean;
};
export type Scene = {
  field: FieldState;
  // Turns left of whatever runs out: "weather", "terrain", "party.reflect" and so on.
  clocks: Record<string, number>;
  // Team places, or null for an empty one.
  out: Record<Who, (number | null)[]>;
  party: Body[];
  opponents: Body[];
};
// Something that happened. Without a Pokémon, it's about the field.
export type Note = { side?: Who; mon?: number; text: string };
export type Strike = {
  side: Who;
  mon: number;
  min: number;
  max: number;
  dealt: number;
  // Health before and after, and at most.
  before: number;
  after: number;
  hp: number;
  // How likely this hit was to knock it out, from 0 to 1, if it lands.
  chance: number;
  crit: boolean;
};
export type Step = {
  side: Who;
  mon: number;
  kind: "move" | "switch" | "item" | "none";
  // The move, the item, or nothing.
  name: string | null;
  // The team place it aimed at.
  target: number | null;
  speed: number | null;
  // Percent, when it can miss.
  accuracy: number | null;
  // Its extra effect and how likely that is, in percent.
  extra: { text: string; chance: number } | null;
  strikes: Strike[];
  notes: Note[];
  // What the game’s AI might have done here, the likeliest first. The plan takes that one.
  options?: Option[];
};
export type Option = { act: Act; share: number };
export type Played = { turn: number; before: Scene; steps: Step[]; end: Note[]; after: Scene };
export type Winner = "party" | "opponents" | "nobody";
export type Fight = { start: Note[]; turns: Played[]; over: Winner | null };

const sides = ["party", "opponents"] as const;
const fraction = (n: number, by: number) => Math.max(1, Math.floor(n * by));
type Teams = Record<Who, Combatant[]>;
export const keyOf = (teams: Teams, side: Who, i: number) => (side === "party" ? ((teams.party[i] as Combatant & { id?: string }).id ?? String(i)) : String(i));
export const placeOf = (teams: Teams, side: Who, key: string | undefined) => (key === undefined ? -1 : teams[side].findIndex((_, i) => keyOf(teams, side, i) === key));

type Blow = { min: number; max: number; mean: number; once: boolean; odds: [damage: number, chance: number][] };
type Facts = ReturnType<typeof readFacts>;
function readFacts(name: string, rules: Combatant["rules"]) {
  const info = moveInfo(name, rules);
  return { id: moveID(name), info, effect: fx.effectOf(name), traits: laterTraits(name, rules), ...moveReach(name, rules), damaging: !!info && info.kind !== "Status" };
}
// A Pokémon with the health, status, stages and item it has at some point in a fight.
export function posed(mon: Combatant, b: Body): Combatant {
  const model = mon.model?.clone() as Combatant["model"];
  if (model) {
    model.originalCurHP = Math.max(1, b.hp);
    model.status = b.status ?? "";
    model.toxicCounter = b.status === "tox" ? (b.clock ?? 1) : 0;
    for (const stat of boostStats) model.boosts[stat.toLowerCase() as "atk"] = b.boosts[stat] ?? 0;
    if (b.spent) model.item = undefined;
  }
  return {
    ...mon,
    model,
    ...(b.spent && { details: { ...mon.details, item: undefined } }),
    standing: { hp: (Math.max(1, b.hp) * 100) / b.max, status: b.status, boosts: { ...b.boosts }, tera: mon.standing?.tera },
  } as Combatant;
}
// Work that doesn't change between plays of the same teams. Share one between plays.
export type Bench = { blows: Map<string, Blow | null>; looks: Map<string, Combatant>; facts: Map<string, Facts>; strikes: Map<string, number>; thoughts: Map<string, Choice & { options: Option[] }> };
export const bench = (): Bench => ({ blows: new Map(), looks: new Map(), facts: new Map(), strikes: new Map(), thoughts: new Map() });
// How often to ask a trainer the same thing, to find what it usually does.
const asks = 300;
// Abilities the games’ AI forgets about when it works out damage.
const overlooked = ["Volt Absorb", "Water Absorb", "Flash Fire", "Soundproof", "Lightning Rod"];
const unnoticed = { 3: [...overlooked, "Levitate", "Wonder Guard"], 4: [...overlooked, "Motor Drive", "Storm Drain", "Dry Skin"] } as Record<number, string[]>;

// What a Pokémon may do. A Choice item, a charging move or a recharge leaves one thing.
export function choices(teams: Teams, scene: Scene, side: Who, i: number) {
  const body = scene[side][i];
  const waiting = body.charging?.move;
  return {
    moves: body.resting ? [] : waiting ? [waiting] : body.lock && !body.spent ? [body.lock] : teams[side][i].moves,
    // It has to finish what it started.
    held: !!waiting || !!body.resting,
    switches: teams[side].flatMap((_, j) => (scene[side][j].hp > 0 && !scene.out[side].includes(j) ? [j] : [])),
  };
}

// `mind` is the trainer to play when the plan has `ai`.
export type PlayOptions = { random?: () => number; desk?: Bench; mind?: Mind };
// With `random`, rolls, misses, critical hits and chances are drawn from it, and `luck` is only
// used for ties. A result set in the plan always holds.
export function playFight(teams: Teams, field: FieldState, plan: FightPlan, { random, desk = bench(), mind: trainer }: PlayOptions = {}): Fight {
  const { rules } = teams.party[0] ?? teams.opponents[0];
  const { gen } = rules;
  const luck = plan.luck ?? "average";
  const size = field.double ? 2 : 1;
  const place = (side: Who, key?: string) => placeOf(teams, side, key);
  const scene: Scene = {
    field: structuredClone(field),
    clocks: {},
    out: { party: [], opponents: [] },
    party: teams.party.map(fresh),
    opponents: teams.opponents.map(fresh),
  };
  function fresh(mon: Combatant): Body {
    const max = Number(mon.stats[0].value) || 1;
    const { hp = 100, status, boosts } = mon.standing ?? {};
    return {
      hp: Math.max(1, Math.round((max * hp) / 100)),
      max,
      boosts: { ...boosts },
      turns: 0,
      ...(status && { status }),
      ...(status === "tox" && { clock: 1 }),
      ...(status === "slp" && { clock: 1 }),
    };
  }
  let notes: Note[] = [];
  function say(text: string, side?: Who, mon?: number) {
    notes.push({ ...(side && { side, mon }), text });
    if (!mind || !side) return;
    // Anything named out loud is known from then on.
    const memory = memos[side][mon!],
      item = teams[side][mon!].details?.item;
    if (abilityOf(side, mon!) && text.includes(abilityOf(side, mon!))) memory.ability = true;
    if (item && text.includes(item)) memory.item = item;
  }

  // What the opponents’ trainer has seen, and what’s left in its bag.
  const mind = plan.ai ? trainer : undefined;
  const memos: Record<Who, Memo[]> = { party: teams.party.map(memo), opponents: teams.opponents.map(memo) };
  const sideMarks = { party: new Map<string, number>(), opponents: new Map<string, number>() };
  // Who was last in each slot.
  const lately: Record<Who, number[]> = { party: [], opponents: [] };
  let now = 0;

  // How the dice fall. In a planned fight nothing unlikely happens by itself.
  const bad = (side: Who) => (luck === "worst") === (side === "party");
  const chance = (percent: number) => percent >= 100 || (!!random && random() * 100 < percent);
  const between = ([low, high]: [number, number], hurts: Who) =>
    random ? low + Math.floor(random() * (high - low + 1)) : luck === "average" ? Math.round((low + high) / 2) : bad(hurts) ? high : low;
  function amount(blow: Blow, hurts: Who, result?: Result) {
    if (result === "low") return blow.min;
    if (result === "high") return blow.max;
    if (result === "average") return blow.mean;
    if (!random) return luck === "average" ? blow.mean : bad(hurts) ? blow.max : blow.min;
    let left = random();
    for (const [damage, p] of blow.odds) if ((left -= p) < 0) return damage;
    return blow.max;
  }

  const body = (side: Who, i: number) => scene[side][i];
  // The Pokémon with its health, status, stages and item as they are now.
  const lookKey = (side: Who, i: number) => {
    const b = body(side, i);
    return [side, i, b.status ?? "", b.status === "tox" ? b.clock : "", b.spent ? 1 : 0, ...boostStats.map((s) => b.boosts[s] ?? 0)].join();
  };
  function look(side: Who, i: number): Combatant {
    const b = body(side, i);
    const key = lookKey(side, i) + "," + b.hp;
    let found = desk.looks.get(key);
    if (found) return found;
    found = posed(teams[side][i], b);
    desk.looks.set(key, found);
    return found;
  }
  const abilityOf = (side: Who, i: number) => (teams[side][i].model?.ability as string | undefined) ?? "";
  const itemOf = (side: Who, i: number) => (body(side, i).spent ? "" : ((teams[side][i].model?.item as string | undefined) ?? teams[side][i].details?.item ?? ""));
  const lineup = () =>
    Object.fromEntries(sides.map((side) => [side, scene.out[side].map((i) => (i === null ? undefined : look(side, i)))])) as unknown as Out;
  const slotOf = (side: Who, i: number) => scene.out[side].indexOf(i);
  const standingOut = (side: Who) => scene.out[side].filter((i): i is number => i !== null);
  const factsOf = (name: string) => {
    let found = desk.facts.get(name);
    if (!found) desk.facts.set(name, (found = readFacts(name, rules)));
    return found;
  };

  const byOwnHealth = ["eruption", "waterspout", "dragonenergy", "flail", "reversal", "endeavor", "finalgambit"];
  const byTheirHealth = ["wringout", "crushgrip", "hardpress", "superfang", "naturesmadness", "ruination", "guardianofalola", "endeavor"];
  function blowOf(from: Place, to: Place, name: string, { crit = false, alone = false } = {}): Blow | null {
    const i = scene.out[from.side][from.slot]!,
      j = scene.out[to.side][to.slot]!;
    const { id } = factsOf(name);
    const share = (b: Body, exact: boolean) => (exact ? b.hp : b.hp === b.max ? "f" : b.hp * 3 <= b.max ? "t" : b.hp * 2 <= b.max ? "h" : "");
    const mine = scene.field.party,
      theirs = scene.field.opponents;
    const f = scene.field;
    const key = [
      name, crit, alone, lookKey(from.side, i), share(body(from.side, i), byOwnHealth.includes(id)), lookKey(to.side, j), share(body(to.side, j), byTheirHealth.includes(id)),
      f.weather, f.terrain, f.gravity, f.crit, f.double, scene.out.party, scene.out.opponents,
      ...[mine, theirs].map((s) => [s?.reflect, s?.lightScreen, s?.auroraVeil, s?.tailwind, s?.helpingHand].join()),
    ].join("|");
    const known = desk.blows.get(key);
    if (known !== undefined) return known;
    const out = lineup();
    const at = supported(scene.field, out, from, to);
    // Spare the health a KO needs: hazards are paid on the way in, not here.
    const situation = { ...at, crit: at.crit || crit, double: at.double && !alone };
    const a = out[from.side][from.slot],
      b = out[to.side][to.slot];
    const hit = hitRange(a, b, name, situation);
    const roll = hit && damageOdds(a, b, name, situation);
    let blow: Blow | null = null;
    if (hit && roll) {
      const odds = [...roll.odds].sort((x, y) => x[0] - y[0]);
      blow = { min: hit.min, max: hit.max, mean: Math.round(odds.reduce((n, [d, p]) => n + d * p, 0)), once: roll.once, odds };
    }
    desk.blows.set(key, blow);
    return blow;
  }

  // The most one strike would do, as the games' AI works it out.
  function forecast(from: { side: Who; i: number }, to: { side: Who; i: number }, name: string): number {
    const { id } = factsOf(name);
    const f = scene.field;
    const part = (b: Body, exact: boolean) => (exact ? b.hp : b.hp * 3 <= b.max ? "t" : b.hp === b.max ? "f" : "");
    const key = [
      name, lookKey(from.side, from.i), part(body(from.side, from.i), byOwnHealth.includes(id)), lookKey(to.side, to.i), part(body(to.side, to.i), byTheirHealth.includes(id)),
      f.weather, f.gravity, f.double, ...sides.map((s) => [f[s]?.reflect, f[s]?.lightScreen, f[s]?.tailwind, f[s]?.helpingHand].join()),
    ].join("|");
    let found = desk.strikes.get(key);
    if (found !== undefined) return found;
    const at = { ...facing(f, from.side), crit: false };
    if (from.side === to.side) at.defender = at.attacker;
    let { model } = look(to.side, to.i);
    if (model && unnoticed[gen]?.includes(abilityOf(to.side, to.i))) {
      model = model.clone() as typeof model;
      model.ability = undefined;
    }
    found = Math.max(0, ...(laterRolls(look(from.side, from.i).model, model, name, rules, at)?.[0] ?? []));
    desk.strikes.set(key, found);
    return found;
  }
  const board = (random: () => number): Board => ({
    gen, turn: now, scene, field: scene.field, teams, sideMarks, abilityOf, itemOf, typesOf, random, bags,
    memoOf: (side, i) => ({ ...memos[side][i], guards: body(side, i).guarded ? memos[side][i].guards : 0 }),
    speedOf: (side, i) => speed(look(side, i), scene.field, scene.field[side]) ?? 0,
    damage: forecast,
    keyOf: (i) => keyOf(teams, "opponents", i),
  });
  const bags = mind ? bagsOf(mind) : [];
  // The likeliest answer to a question that has some chance in it, with all of them.
  function usually<T>(ask: (random: () => number) => T, key: (answer: T) => string) {
    const chances = seeded(now + 1);
    const found = new Map<string, { answer: T; n: number }>();
    for (let n = 0; n < asks; n++) {
      const answer = ask(chances),
        k = key(answer);
      const seen = found.get(k);
      if (seen) seen.n++;
      else found.set(k, { answer, n: 1 });
    }
    return [...found.values()].sort((a, b) => b.n - a.n);
  }
  function thinks(i: number, taken: number[]): (Choice & { options?: Option[] }) | undefined {
    const { held, moves } = choices(teams, scene, "opponents", i);
    if (!mind || held) return;
    if (random) return decide(mind, board(random), i, taken, moves);
    // The same position gets the same answer, so changing a late turn leaves the early ones alone.
    const key = JSON.stringify([i, now, taken, scene, bags, sides.map((side) => [[...sideMarks[side]], memos[side].map((m) => ({ ...m, marks: [...m.marks] }))])]);
    const known = desk.thoughts.get(key);
    if (known) return known;
    const all = usually((chances) => {
      const choice = decide(mind, board(chances), i, taken, moves);
      const { target, ...act } = choice.act;
      // Who it's aimed at only matters for a move that lands on one of them.
      return act.move && target !== undefined && (factsOf(act.move).reach !== "one" || fx.broad(act.move)) ? { ...choice, act } : choice;
    }, ({ act }) => JSON.stringify(act));
    const found = { ...all[0].answer, options: all.map(({ answer, n }) => ({ act: answer.act, share: n / asks })) };
    desk.thoughts.set(key, found);
    return found;
  }
  // Who a trainer sends into a slot. Undefined when its own Pokémon are all gone.
  function sends(slot: number, taken: number[] = []) {
    const last = lately.opponents[slot];
    const ask = (chances: () => number) => replacement(mind!, board(chances), last, taken, slot);
    return random ? ask(random) : usually(ask, String)[0].answer;
  }

  // Health, status and stages, with what they set off.
  function heal(side: Who, i: number, by: number, why: string) {
    const b = body(side, i);
    const gained = Math.min(b.max - b.hp, Math.floor(by));
    if (b.hp <= 0 || gained <= 0) return;
    b.hp += gained;
    say(`gets ${gained} HP back${why && " from " + why}`, side, i);
  }
  function lose(side: Who, i: number, by: number, why: string) {
    const b = body(side, i);
    if (b.hp <= 0) return;
    const lost = Math.min(b.hp, by);
    b.hp -= lost;
    say(`loses ${lost} HP to ${why}`, side, i);
    settle(side, i);
  }
  const unhurt = (side: Who, i: number) => abilityOf(side, i) === "Magic Guard";
  // After losing health: faint, or eat a berry.
  function settle(side: Who, i: number) {
    const b = body(side, i);
    if (b.hp <= 0) {
      b.hp = 0;
      const slot = slotOf(side, i);
      if (slot >= 0) scene.out[side][slot] = null;
      say("faints", side, i);
      return;
    }
    const item = itemOf(side, i);
    const [at, heals] = fx.snack(item, b.max, gen) ?? [0, 0];
    if (b.hp <= b.max * at) {
      b.spent = true;
      return heal(side, i, heals, item);
    }
    const stat = fx.pinches[item];
    if (stat && b.hp * 4 <= b.max) {
      b.spent = true;
      shift(side, i, { [stat]: 1 }, false, item);
    }
  }
  function shift(side: Who, i: number, stages: Stages, hostile: boolean, why = "") {
    const b = body(side, i);
    if (b.hp <= 0) return;
    const change = landed(stages, teams[side][i], hostile);
    if (!change) return say(`keeps its stats, with ${abilityOf(side, i)}`, side, i);
    const after = staged(b.boosts, change);
    const moved = boostStats.flatMap((s) => {
      const by = (after[s] ?? 0) - (b.boosts[s] ?? 0);
      return by ? [signed(by) + " " + (gen === 1 && s === "SpA" ? "Spc" : s)] : [];
    });
    b.boosts = after;
    if (moved.length) say("gets " + moved.join(", ") + (why && " from " + why), side, i);
    const lowered = Object.values(change).some((n) => n! < 0);
    if (hostile && lowered && moved.length) {
      if (abilityOf(side, i) === "Defiant") shift(side, i, { Atk: 2 }, false, "Defiant");
      if (abilityOf(side, i) === "Competitive") shift(side, i, { SpA: 2 }, false, "Competitive");
    }
    if (itemOf(side, i) === "White Herb" && Object.values(b.boosts).some((n) => n! < 0)) {
      b.spent = true;
      for (const s of boostStats) if ((b.boosts[s] ?? 0) < 0) delete b.boosts[s];
      say("undoes that with its White Herb", side, i);
    }
  }
  const airborne = (side: Who, i: number) =>
    !scene.field.gravity && itemOf(side, i) !== "Iron Ball" && (typesOf(side, i).includes("Flying") || abilityOf(side, i) === "Levitate" || itemOf(side, i) === "Air Balloon");
  const typesOf = (side: Who, i: number): readonly string[] => teams[side][i].types;
  function afflict(side: Who, i: number, status: Status, { why = "", rest = false } = {}): boolean {
    const b = body(side, i);
    const terrain = airborne(side, i) ? "" : scene.field.terrain;
    if (b.hp <= 0 || (!rest && b.status) || !fx.canCatch(status, rest ? [] : typesOf(side, i), abilityOf(side, i), gen)) return false;
    if (terrain === "Misty" || (terrain === "Electric" && status === "slp")) return false;
    b.status = status;
    if (status === "slp") {
      const turns = rest ? 2 : between(fx.naps(gen), side);
      b.clock = abilityOf(side, i) === "Early Bird" ? Math.floor(turns / 2) : turns;
    } else if (status === "tox") b.clock = 1;
    else delete b.clock;
    say((status === "slp" ? "falls asleep" : "is " + statuses[status].toLowerCase()) + (why && " by " + why), side, i);
    const item = itemOf(side, i);
    if (fx.cures[item]?.includes(status)) {
      b.spent = true;
      cure(side, i, item);
    }
    return true;
  }
  function cure(side: Who, i: number, why: string) {
    const b = body(side, i);
    if (!b.status) return;
    delete b.status;
    delete b.clock;
    say("is healthy again" + (why && ", with " + why), side, i);
  }

  // The field, and what's on each side of it.
  const sideOf = (side: Who): Side => (scene.field[side] ??= {});
  function setWeather(weather: string, item: string, byAbility = false) {
    if (scene.field.weather === weather) return false;
    scene.field.weather = weather;
    // Weather an ability brings stayed for good until Gen VI.
    if (byAbility && (gen < 6 || ["Harsh Sunshine", "Heavy Rain", "Strong Winds"].includes(weather))) delete scene.clocks.weather;
    else scene.clocks.weather = item === fx.weatherRocks[weather] ? 8 : 5;
    say(weather + " starts");
    return true;
  }
  function setTerrain(terrain: string, item: string) {
    if (scene.field.terrain === terrain) return false;
    scene.field.terrain = terrain;
    scene.clocks.terrain = item === "Terrain Extender" ? 8 : 5;
    say(terrain + " Terrain starts");
    return true;
  }
  const whose = (side: Who) => (side === "party" ? "your side" : "their side");
  function drop(side: Who, parts: (keyof Side)[]) {
    const now = sideOf(side);
    for (const part of parts) {
      if (!now[part]) continue;
      delete now[part];
      delete scene.clocks[side + "." + part];
      say(`${fx.names[part]} is gone from ${whose(side)}`);
    }
  }
  const hazards = ["stealthRock", "spikes", "toxicSpikes", "stickyWeb"] as const;
  const screens = ["reflect", "lightScreen", "auroraVeil"] as const;

  function arrive(side: Who, i: number) {
    const ability = abilityOf(side, i),
      item = itemOf(side, i);
    const weather = fx.weatherAbilities[ability];
    if (weather || fx.terrainAbilities[ability] || ["Intimidate", "Download"].includes(ability)) memos[side][i].ability = true;
    if (weather) setWeather(weather === "Hail" && gen > 8 ? "Snow" : weather, item, true);
    if (fx.terrainAbilities[ability]) setTerrain(fx.terrainAbilities[ability], item);
    if (ability === "Intimidate")
      for (const foe of standingOut(across(side))) {
        const theirs = abilityOf(across(side), foe);
        if (body(across(side), foe).decoy) continue;
        if (gen > 7 && ["Inner Focus", "Own Tempo", "Oblivious", "Scrappy"].includes(theirs)) say(`isn’t intimidated, with ${theirs}`, across(side), foe);
        else shift(across(side), foe, { Atk: theirs === "Guard Dog" ? 1 : -1 }, theirs !== "Guard Dog", "Intimidate");
      }
    if (ability === "Download") {
      const foes = standingOut(across(side)).map((j) => look(across(side), j));
      const sum = (at: number, stat: BoostStat) => foes.reduce((n, m) => n + (Number(m.stats[at]?.value) || 0) * boostFactor(m.standing?.boosts?.[stat]), 0);
      if (foes.length) shift(side, i, sum(2, "Def") < sum(5, "SpD") ? { Atk: 1 } : { SpA: 1 }, false, "Download");
    }
    if (ability === "Intrepid Sword") shift(side, i, { Atk: 1 }, false, ability);
    if (ability === "Dauntless Shield") shift(side, i, { Def: 1 }, false, ability);
  }
  function enter(side: Who, slot: number, i: number, how = "comes in") {
    scene.out[side][slot] = i;
    lately[side][slot] = i;
    memos[side][i] = memo();
    const b = body(side, i);
    b.turns = 0;
    say(how, side, i);
    const down = sideOf(side);
    if (itemOf(side, i) === "Heavy-Duty Boots") return arrive(side, i);
    if (down.stealthRock && !unhurt(side, i)) {
      const factor = multiplier("Rock", [...typesOf(side, i)], gen) ?? 1;
      if (factor) lose(side, i, fraction(b.max, factor / 8), "Stealth Rock");
    }
    if (!airborne(side, i) && b.hp > 0) {
      if (down.spikes && !unhurt(side, i)) lose(side, i, fraction(b.max, gen === 2 ? 1 / 8 : [1 / 8, 1 / 6, 1 / 4][down.spikes - 1]), "Spikes");
      if (down.toxicSpikes && b.hp > 0) {
        if (typesOf(side, i).includes("Poison")) drop(side, ["toxicSpikes"]);
        else afflict(side, i, down.toxicSpikes > 1 ? "tox" : "psn", { why: "Toxic Spikes" });
      }
      if (down.stickyWeb && b.hp > 0) shift(side, i, { Spe: -1 }, true, "Sticky Web");
    }
    if (b.hp > 0) arrive(side, i);
  }
  function leave(side: Who, i: number, keep = false) {
    const b = body(side, i);
    const slot = slotOf(side, i);
    if (slot >= 0) scene.out[side][slot] = null;
    if (!keep) b.boosts = {};
    for (const part of ["lock", "charging", "resting", "guarded"] as const) delete b[part];
    const passed = { seeded: b.seeded, decoy: b.decoy };
    delete b.seeded;
    delete b.decoy;
    if (b.status === "tox") {
      if (gen < 3) {
        b.status = "psn";
        delete b.clock;
      } else b.clock = 1;
    }
    if (b.hp <= 0) return passed;
    if (abilityOf(side, i) === "Natural Cure") cure(side, i, "Natural Cure");
    if (abilityOf(side, i) === "Regenerator") heal(side, i, b.max / 3, "Regenerator");
    return passed;
  }
  const waitingFor = (side: Who) => teams[side].flatMap((_, i) => (body(side, i).hp > 0 && !scene.out[side].includes(i) ? [i] : []));
  // The one asked for, if it can come in, or the next in the team.
  const pick = (side: Who, key?: string) => {
    const able = waitingFor(side);
    const asked = place(side, key);
    return able.includes(asked) ? asked : able[0];
  };
  const byPace = (list: { side: Who; mon: number }[]) =>
    list.sort((a, b) => (speed(look(b.side, b.mon), scene.field, scene.field[b.side]) ?? 0) - (speed(look(a.side, a.mon), scene.field, scene.field[a.side]) ?? 0));

  // One action after another.
  type Actor = { side: Who; mon: number; options?: Option[]; act: Act; phase: number; priority: number; pace: number; tie: number; move: string | null; aim: number; speed: number | null };
  function strongest(from: Place, slots: number[]) {
    let best: { name: string; aim: number; mean: number } | undefined;
    const me = scene.out[from.side][from.slot]!;
    for (const aim of slots)
      for (const name of choices(teams, scene, from.side, me).moves) {
        const { id, effect } = factsOf(name);
        if (fx.unplayable.includes(id) || fx.spent.includes(id) || (fx.opening.includes(id) && body(from.side, me).turns)) continue;
        const { mean = 0 } = blowOf(from, { side: across(from.side), slot: aim }, name) ?? {};
        // Half as good when it takes two turns.
        const worth = effect.charge || effect.recharge ? mean / 2 : mean;
        if (worth > (best?.mean ?? 0)) best = { name, aim, mean: worth };
      }
    return best;
  }
  // Priority an ability or the terrain gives.
  function quickness(side: Who, i: number, name: string | null) {
    if (!name) return 0;
    const { id, priority, damaging, type, traits, effect } = factsOf(name);
    const ability = abilityOf(side, i);
    if (ability === "Prankster" && !damaging) return priority + 1;
    if (ability === "Gale Wings" && type === "Flying" && (gen < 7 || body(side, i).hp === body(side, i).max)) return priority + 1;
    if (ability === "Triage" && (traits.drain || effect.heal)) return priority + 3;
    if (id === "grassyglide" && scene.field.terrain === "Grassy" && !airborne(side, i)) return priority + 1;
    return priority;
  }
  function actorFor(side: Who, i: number, turn: TurnPlan, taken: number[]): Actor {
    let asked = turn[side]?.[keyOf(teams, side, i)] ?? {};
    const own = side === "opponents" && asked.move === undefined && !asked.switch && !asked.item ? thinks(i, taken) : undefined;
    // A target or a result can still be set for whatever it picks.
    if (own) asked = { ...own.act, ...asked };
    if (mind && side === "opponents" && asked.item) {
      const bag = bags[mind.first && slotOf(side, i) === 1 ? 1 : 0];
      for (const at of own?.used ?? [bag.indexOf(asked.item)]) if (at >= 0) bag[at] = null;
    }
    const b = body(side, i);
    const { moves, held } = choices(teams, scene, side, i);
    const from = { side, slot: slotOf(side, i) };
    const foes = across(side);
    const slots = scene.out[foes].flatMap((j, slot) => (j === null ? [] : [slot]));
    const wanted = slotOf(foes, place(foes, asked.target));
    let aim = slots.includes(wanted) ? wanted : (slots[0] ?? 0);
    const act = held ? { result: asked.result, to: asked.to } : asked;
    const phase = act.switch !== undefined && waitingFor(side).includes(place(side, act.switch)) ? 0 : act.item && fx.bag(gen)[act.item] ? 1 : 2;
    let move: string | null = null;
    if (phase === 2 && !b.resting) {
      if (b.charging) {
        move = b.charging.move;
        aim = b.charging.target ?? aim;
      } else if (act.move === null) move = null;
      else if (act.move !== undefined && moves.some((m) => moveID(m) === moveID(act.move!))) move = act.move;
      // A plan can try a move it hasn't been given, unless something holds it to one.
      else if (act.move !== undefined && (!b.lock || b.spent)) move = act.move;
      else {
        const best = strongest(from, asked.target !== undefined && slots.includes(wanted) ? [wanted] : slots);
        move = best?.name ?? null;
        aim = best?.aim ?? aim;
      }
    }
    const pace = speed(look(side, i), scene.field, scene.field[side]);
    if (phase === 0) taken.push(place(side, act.switch));
    return { side, mon: i, act, phase, ...(own?.options && { options: own.options }), move, aim, priority: phase === 2 ? quickness(side, i, move) : 0, pace: pace ?? 0, speed: pace ?? null, tie: random ? random() : (luck === "worst") === (side === "opponents") ? 1 : 0 };
  }

  const chancy = (name: string, i: number, side: Who) => {
    const { info, id } = factsOf(name);
    let odds = info?.accuracy || 100;
    const { weather } = scene.field;
    if (["thunder", "hurricane"].includes(id)) odds = /Rain/.test(weather ?? "") ? 100 : /Sun/.test(weather ?? "") && gen > 4 ? 50 : odds;
    if (id === "blizzard" && ["Hail", "Snow"].includes(weather ?? "") && gen > 3) return 100;
    if (id === "toxic" && gen > 5 && typesOf(side, i).includes("Poison")) return 100;
    if (abilityOf(side, i) === "No Guard") return 100;
    if (abilityOf(side, i) === "Compound Eyes") odds *= 1.3;
    if (abilityOf(side, i) === "Hustle" && info?.kind === "Physical") odds *= 0.8;
    if (itemOf(side, i) === "Wide Lens") odds *= 1.1;
    if (scene.field.gravity) odds *= 5 / 3;
    return Math.min(100, Math.round(odds));
  };
  function critical(name: string, side: Who, i: number) {
    const { effect, id } = factsOf(name);
    if (gen === 1) {
      const base = Number(engineFor(rules.engine).Generations.get(1).species.get(moveID(teams[side][i].species) as never)?.baseStats.spe ?? 60);
      return Math.min(99.6, ((base * (effect.crit ? 8 : 1)) / 512) * 100);
    }
    const stage = (effect.crit ?? 0) + (["Scope Lens", "Razor Claw"].includes(itemOf(side, i)) ? 1 : 0) + (abilityOf(side, i) === "Super Luck" ? 1 : 0);
    if (["stormthrow", "frostbreath", "wickedblow", "surgingstrikes", "flowertrick"].includes(id)) return 100;
    return gen < 6 ? [6.25, 12.5, 25, 33.3][Math.min(3, stage)] : [gen === 6 ? 6.25 : 100 / 24, 12.5, 50, 100][Math.min(3, stage)];
  }

  // Marks that last for one turn.
  let guarding = new Map<string, string>(),
    lured: Partial<Record<Who, number>> = {},
    flinched = new Set<string>(),
    queue: Actor[] = [];
  const at = (side: Who, i: number) => side + i;

  function act(actor: Actor): Step | undefined {
    const { side, mon: i, act: asked } = actor;
    const b = body(side, i);
    const step: Step = { side, mon: i, kind: "none", name: null, target: null, speed: actor.speed, accuracy: null, extra: null, strikes: [], notes: (notes = []), ...(actor.options && { options: actor.options }) };
    if (b.hp <= 0) {
      say("faints before moving", side, i);
      return { ...step, kind: actor.phase === 2 && actor.move ? "move" : "none", name: actor.move };
    }
    // Forced out before its turn came.
    if (slotOf(side, i) < 0) return;
    if (actor.phase === 0) {
      const next = place(side, asked.switch),
        slot = slotOf(side, i);
      step.kind = "switch";
      step.target = next;
      say("goes back", side, i);
      leave(side, i);
      enter(side, slot, next);
      return step;
    }
    if (actor.phase === 1) {
      const { heals, cures, raises } = fx.bag(gen)[asked.item!];
      step.kind = "item";
      step.name = asked.item!;
      delete b.guarded;
      if (cures) cure(side, i, asked.item!);
      if (heals) heal(side, i, Math.min(heals, b.max), asked.item!);
      if (raises) shift(side, i, { [raises]: gen > 6 ? 2 : 1 }, false, asked.item!);
      if (!notes.length) say("doesn’t need it", side, i);
      return step;
    }
    if (b.resting) {
      delete b.resting;
      say("has to recharge", side, i);
      return step;
    }
    if (!actor.move) {
      // Sleep passes whether or not it would have done something.
      if (b.status === "slp" && (b.clock ?? 0) > 0) {
        b.clock!--;
        say("is asleep", side, i);
      }
      return step;
    }
    return { ...use(step, actor), notes: step.notes };
  }

  function use(step: Step, actor: Actor): Step {
    const { side, mon: i, act: asked } = actor;
    const name = actor.move!;
    const b = body(side, i);
    const foes = across(side);
    const from = { side, slot: slotOf(side, i) };
    const { id, info, effect, reach, damaging, traits, type } = factsOf(name);
    const { result } = asked;
    const works = result === "works";
    const memory = memos[side][i];
    delete memory.last;
    step.kind = "move";
    step.name = name;
    const stop = (text: string) => {
      say(text, side, i);
      delete b.guarded;
      return step;
    };

    // What can keep it from moving.
    if (b.status === "slp") {
      if (!works && (b.clock ?? 0) > 0) {
        b.clock!--;
        return stop("is asleep");
      }
      cure(side, i, "");
    } else if (b.status === "frz") {
      if (!works && !effect.thaws && !chance(gen === 1 ? 0 : gen === 2 ? 10 : 20)) return stop("is frozen solid");
      cure(side, i, "");
    }
    if (flinched.has(at(side, i))) return stop("flinches");
    if (b.status === "par" && random && !result && chance(25)) return stop("can’t move, paralyzed");
    if (!info) return stop(`can’t use ${name} in this generation`);
    if (!b.lock && (fx.locking.includes(itemOf(side, i)) || abilityOf(side, i) === "Gorilla Tactics")) b.lock = name;
    memory.last = name;
    if (!memory.used.includes(id)) memory.used.push(id);
    const [on, mark, lasts] = lasting[id] ?? [];
    if (mark && on !== "foe") (on === "self" ? memory.marks : sideMarks[on === "side" ? side : foes]).set(mark, now + lasts! - 1);
    if (id === "stockpile") memory.stock = Math.min(3, memory.stock + 1);
    if (["spitup", "swallow"].includes(id)) memory.stock = 0;
    if (fx.unplayable.includes(id)) return stop(`uses ${name}, which the planner doesn’t play out`);

    // Two-turn moves.
    const ready = !!b.charging;
    if (effect.charge && !ready) {
      const now = scene.field.weather ?? "";
      const instant = (["solarbeam", "solarblade"].includes(id) && /Sun/.test(now)) || (id === "electroshot" && /Rain/.test(now));
      if (id === "skullbash") shift(side, i, { Def: 1 }, false, name);
      if (["meteorbeam", "electroshot"].includes(id)) shift(side, i, { SpA: 1 }, false, name);
      if (!instant && itemOf(side, i) !== "Power Herb") {
        b.charging = { move: name, target: actor.aim, hidden: fx.hidden.includes(id) };
        return stop(fx.hidden.includes(id) ? "gets out of reach" : "is charging");
      }
      if (!instant) b.spent = true;
    }
    delete b.charging;
    if (fx.opening.includes(id) && b.turns > 0) return stop("can only do that on its first turn out");

    // Shields for this turn.
    if (fx.guards.includes(id) || id === "endure") {
      if (b.guarded && !works && !chance(gen < 6 ? 50 : 33.3)) return stop("fails, twice in a row");
      memory.guards = (b.guarded ? memory.guards : 0) + 1;
      b.guarded = true;
      guarding.set(at(side, i), id);
      say(id === "endure" ? "braces itself" : "protects itself", side, i);
      return step;
    }
    delete b.guarded;

    if (!damaging && effectless(id, actor, step)) return step;

    const cost = fx.prices[id];
    if (cost) {
      const pay = Math.floor(b.max * cost);
      if (b.hp <= pay || (id === "substitute" && b.decoy)) return stop("fails");
      lose(side, i, pay, name);
      if (id === "substitute") {
        b.decoy = pay;
        say("puts up a Substitute", side, i);
        return step;
      }
    }

    // Who it lands on. Curse and Howl name a target, but only change their own side.
    const own = stagesOf(name, { ...teams[side][i], model: undefined }).self;
    const inward = effect.at === "self" || (!damaging && !!own && !effect.status);
    const all = damaging ? reach : effect.at === "foes" ? "foes" : "one";
    let places: Place[];
    if (inward) places = [];
    else if (all !== "one")
      places = [
        ...scene.out[foes].flatMap((j, slot) => (j === null ? [] : [{ side: foes, slot }])),
        ...(all === "all" ? scene.out[side].flatMap((j, slot) => (j === null || j === i ? [] : [{ side, slot }])) : []),
      ];
    else {
      let aim = actor.aim;
      if (lured[foes] !== undefined && scene.out[foes][lured[foes]!] !== null) aim = lured[foes]!;
      // Its target is gone, so it turns on the other one.
      if (scene.out[foes][aim] == null) aim = scene.out[foes].findIndex((j) => j !== null);
      if (aim < 0) return stop("has nobody to hit");
      const asked = { side: foes, slot: aim };
      const to = damaging ? drawnTo(lineup(), from, asked, type) : asked;
      if (to !== asked) say(`draws the move in, with ${abilityOf(to.side, scene.out[to.side][to.slot]!)}`, to.side, scene.out[to.side][to.slot]!);
      places = [to];
      step.target = to.side === foes ? scene.out[foes][to.slot] : null;
    }
    if (["suckerpunch", "thunderclap"].includes(id)) {
      const j = scene.out[places[0].side][places[0].slot]!;
      const theirs = queue.find((q) => q.side === places[0].side && q.mon === j);
      if (!theirs?.move || !factsOf(theirs.move).damaging) return stop("fails, as the target isn’t about to attack");
    }
    if (!inward) {
      const odds = chancy(name, i, side);
      if (odds < 100 && info.kind !== "OHKO") step.accuracy = odds;
      if (info.kind === "OHKO") step.accuracy = 30;
    }
    const { status, flinch } = effect;
    const extra: [number, string] | undefined =
      status && damaging && status[1] < 100 ? [status[1], status[0]] : flinch && flinch < 100 ? [flinch, "flinch"] : effect.foe ? [effect.foe[0], "foe"] : effect.self ? [effect.self[0], "self"] : undefined;
    const words = (stages: Stages) => Object.entries(stages).map(([s, n]) => signed(n) + " " + s).join(", ");
    if (extra && damaging)
      step.extra = { chance: extra[0], text: extra[1] === "flinch" ? "Flinches" : extra[1] === "foe" ? words(effect.foe![1]) + " to foe" : extra[1] === "self" ? words(effect.self![1]) : statuses[extra[1] as Status] };
    const lucky = !!extra && (works || (!!random && chance(extra[0] * (abilityOf(side, i) === "Serene Grace" ? 2 : 1))));

    let landedAny = false,
      dealtAll = 0;
    if (damaging && fx.breakers.includes(id) && places[0].side === foes) drop(foes, [...screens]);
    for (const to of places) {
      const j = scene.out[to.side][to.slot];
      if (j === null) continue;
      const target = body(to.side, j);
      const theirs = memos[to.side][j];
      // A miss clears it, and so does having no effect.
      delete theirs.struck;
      const landed = () => void (to.side === foes && (theirs.struck = { move: name, by: from.slot }));
      const guard = guarding.get(at(to.side, j));
      if (guard && guard !== "endure" && (damaging || effect.protect)) {
        if (["feint", "shadowforce", "phantomforce", "hyperspacefury"].includes(id)) guarding.delete(at(to.side, j));
        else {
          say("is protected", to.side, j);
          continue;
        }
      }
      if (target.charging?.hidden && abilityOf(side, i) !== "No Guard") {
        say("is out of reach", to.side, j);
        continue;
      }
      if (result === "miss" || (info.kind === "OHKO" && !works && !chance(30)) || (random && !result && !chance(chancy(name, i, side)))) {
        say("isn’t hit", to.side, j);
        continue;
      }
      if (!damaging) {
        if (target.decoy && !effect.piercing) say("is behind its Substitute", to.side, j);
        else {
          trouble(name, side, i, to.side, j);
          if (mark && on === "foe" && !sideMarks[to.side].has("SAFEGUARD")) theirs.marks.set(mark, now + lasts! - 1);
        }
        landed();
        landedAny = true;
        continue;
      }
      if (info.kind === "OHKO") {
        const safe = multiplier(info.type, [...typesOf(to.side, j)], gen) === 0 || (gen > 4 && abilityOf(to.side, j) === "Sturdy") || teams[to.side][j].level > teams[side][i].level;
        if (safe) say("isn’t affected", to.side, j);
        else {
          const before = target.hp;
          target.hp = 0;
          landedAny = true;
          step.strikes.push({ side: to.side, mon: j, min: before, max: before, dealt: before, before, after: 0, hp: target.max, chance: 1, crit: false });
          settle(to.side, j);
        }
        continue;
      }
      const alone = all !== "one" && places.length === 1;
      const crit = result === "crit" || (!!random && !result && chance(critical(name, side, i)));
      const blow = blowOf(from, to, name, { crit, alone });
      if (!blow) {
        say("takes damage that can’t be worked out", to.side, j);
        continue;
      }
      const before = target.hp;
      const seen = look(to.side, j);
      const pierces = (traits.sound && gen > 5) || (abilityOf(side, i) === "Infiltrator" && gen > 5);
      let dealt = amount(blow, to.side, result);
      if (!blow.max) {
        if (abilityOf(to.side, j) in fx.absorbers || abilityOf(to.side, j) === "Levitate") theirs.ability = multiplier(info.type, [...typesOf(to.side, j)], gen) !== 0 || theirs.ability;
        const [kind, gain, since = 0] = fx.absorbers[abilityOf(to.side, j)] ?? [];
        if (kind === info.type && gen >= since) {
          if (gain === true) heal(to.side, j, target.max / 4, abilityOf(to.side, j));
          else shift(to.side, j, gain!, false, abilityOf(to.side, j));
        }
        step.strikes.push({ side: to.side, mon: j, min: 0, max: 0, dealt: 0, before, after: before, hp: target.max, chance: 0, crit: false });
        continue;
      }
      landedAny = true;
      landed();
      if (target.decoy && !pierces) {
        target.decoy -= dealt;
        if (target.decoy <= 0) {
          delete target.decoy;
          say("loses its Substitute", to.side, j);
        } else say("is behind its Substitute", to.side, j);
        dealtAll += dealt;
        continue;
      }
      const stays = fx.spares.includes(id) || guard === "endure";
      const firm = holds(seen) && blow.once;
      const ko = stays || firm ? 0 : blow.odds.reduce((n, [d, p]) => n + (d >= before ? p : 0), 0);
      if (dealt >= before && (stays || firm)) {
        dealt = before - 1;
        if (firm && !stays) {
          const sash = itemOf(to.side, j) === "Focus Sash" && !(gen > 4 && abilityOf(to.side, j) === "Sturdy");
          if (sash) target.spent = true;
          say(`hangs on with ${sash ? "its Focus Sash" : "Sturdy"}`, to.side, j);
        }
      }
      dealt = Math.min(before, dealt);
      target.hp = before - dealt;
      dealtAll += dealt;
      step.strikes.push({ side: to.side, mon: j, min: blow.min, max: blow.max, dealt, before, after: target.hp, hp: target.max, chance: ko > 1 - 1e-9 ? 1 : ko, crit });
      const held = itemOf(to.side, j);
      const factor = multiplier(info.type, [...typesOf(to.side, j)], gen) ?? 1;
      if (fx.shields[held] === info.type && (factor > 1 || info.type === "Normal")) target.spent = true;
      else if (held === "Air Balloon") {
        target.spent = true;
        say("loses its Air Balloon", to.side, j);
      } else if (id === "knockoff" && held && (held === "Eviolite" || !/ite( [XY])?$|^(Blue|Red|Griseous) Orb$/.test(held))) {
        target.spent = true;
        say("loses its " + held, to.side, j);
      }
      if (target.status === "frz" && info.type === "Fire") cure(to.side, j, "");
      const fainted = target.hp <= 0;
      settle(to.side, j);
      // Touching it can hurt.
      if (traits.contact && b.hp > 0 && !unhurt(side, i) && itemOf(side, i) !== "Protective Pads" && abilityOf(side, i) !== "Long Reach") {
        if (["Rough Skin", "Iron Barbs"].includes(abilityOf(to.side, j))) lose(side, i, fraction(b.max, gen === 3 ? 1 / 16 : 1 / 8), abilityOf(to.side, j));
        if (held === "Rocky Helmet") lose(side, i, fraction(b.max, 1 / 6), held);
      }
      if (fainted) {
        const stat = fx.trophies[abilityOf(side, i)];
        if (stat && b.hp > 0) shift(side, i, { [stat]: 1 }, false, abilityOf(side, i));
        if (abilityOf(side, i) === "Beast Boost" && b.hp > 0) {
          const list = teams[side][i].stats.slice(1).map((s, n) => [Number(s.value), (["Atk", "Def", "Spe", "SpA", "SpD"] as const)[n]] as const);
          shift(side, i, { [list.reduce((a, c) => (c[0] > a[0] ? c : a))[1]]: 1 }, false, "Beast Boost");
        }
        continue;
      }
      const reaction = fx.reactions[abilityOf(to.side, j)]?.(info.type, info.kind, gen);
      if (reaction) shift(to.side, j, reaction, false, abilityOf(to.side, j));
      trouble(name, side, i, to.side, j, lucky);
    }
    if (!landedAny && places.length) {
      if (traitsCrash(id) && !guarding.size && b.hp > 0 && !unhurt(side, i)) lose(side, i, fraction(b.max, 1 / 2), "the crash");
      if (["explosion", "selfdestruct", "mistyexplosion"].includes(id) && b.hp > 0) lose(side, i, b.hp, name);
      return step;
    }

    // What it does to the one using it.
    if (damaging && b.hp > 0) {
      if (traits.drain && dealtAll) {
        const drained = Math.max(1, Math.floor(dealtAll * traits.drain * (itemOf(side, i) === "Big Root" ? 1.3 : 1)));
        const last = step.strikes[0];
        if (last && abilityOf(last.side, last.mon) === "Liquid Ooze") lose(side, i, drained, "Liquid Ooze");
        else heal(side, i, drained, name);
      }
      if (traits.recoil && dealtAll && !unhurt(side, i) && abilityOf(side, i) !== "Rock Head") lose(side, i, fraction(dealtAll, traits.recoil), "recoil");
      if (traits.cost && !(unhurt(side, i) && id !== "struggle")) lose(side, i, fraction(b.max, traits.cost), name);
      const item = itemOf(side, i);
      if (item === info.type + " Gem") b.spent = true;
      if (item === "Life Orb" && dealtAll && !unhurt(side, i) && !(abilityOf(side, i) === "Sheer Force" && traits.secondary)) lose(side, i, fraction(b.max, 1 / 10), "Life Orb");
      if (item === "Shell Bell" && dealtAll) heal(side, i, Math.max(1, dealtAll / 8), "Shell Bell");
    }
    if (own && b.hp > 0) shift(side, i, own, false);
    if (lucky && extra?.[1] === "self" && b.hp > 0) shift(side, i, effect.self![1], false);
    if (effect.recharge && b.hp > 0 && !(gen === 1 && step.strikes.some((s) => !s.after))) b.resting = true;
    if (damaging) lay(id, side);
    if (fx.spinners.includes(id) && b.hp > 0) {
      drop(side, [...hazards]);
      delete b.seeded;
    }
    if (fx.spent.includes(id) && b.hp > 0) lose(side, i, b.hp, name);
    // Someone changes places.
    if (fx.pivots.includes(id) && (id !== "teleport" || gen > 7) && b.hp > 0) {
      const next = mind && side === "opponents" && asked.to === undefined ? sends(slotOf(side, i)) : pick(side, asked.to);
      if (next !== undefined) {
        const slot = slotOf(side, i);
        const boosts = { ...b.boosts };
        const passed = leave(side, i, false);
        if (id === "batonpass") Object.assign(body(side, next), { boosts }, passed.seeded && { seeded: true }, passed.decoy && { decoy: passed.decoy });
        enter(side, slot, next);
      }
    }
    if (fx.pushes.includes(id) && places[0]) {
      const slot = places[0].slot,
        j = scene.out[foes][slot];
      const next = pick(foes, asked.to);
      if (j !== null && next !== undefined && !guarding.has(at(foes, j)) && !(damaging && body(foes, j).decoy)) {
        leave(foes, j);
        enter(foes, slot, next, "is dragged out");
      }
    }
    return step;
  }
  const traitsCrash = (id: string) => gen > 4 && ["highjumpkick", "jumpkick", "axekick", "supercellslam"].includes(id);

  // Status and stat changes a move puts on what it hits.
  function trouble(name: string, side: Who, i: number, on: Who, j: number, lucky = false) {
    const { effect, damaging, info, id, traits } = factsOf(name);
    if (body(on, j).hp <= 0) return;
    const shielded = damaging && (abilityOf(on, j) === "Shield Dust" || itemOf(on, j) === "Covert Cloak" || (abilityOf(side, i) === "Sheer Force" && traits.secondary));
    let did = false;
    if (effect.status && !shielded) {
      const [status, percent] = effect.status;
      if (!damaging || percent >= 100 || lucky) {
        const powdered = effect.powder && ((gen > 5 && (typesOf(on, j).includes("Grass") || itemOf(on, j) === "Safety Goggles")) || abilityOf(on, j) === "Overcoat");
        const grounded = id === "thunderwave" && multiplier(info!.type, [...typesOf(on, j)], gen) === 0;
        if (status === "seed") {
          did = !typesOf(on, j).includes("Grass") && !body(on, j).seeded;
          if (did) {
            body(on, j).seeded = true;
            say("is seeded", on, j);
          }
        } else did = !powdered && !grounded && afflict(on, j, status);
        if (!did && !damaging) say("isn’t affected", on, j);
        did = true;
      }
    }
    if (effect.flinch && !shielded && (effect.flinch >= 100 || lucky) && queue.some((q) => q.side === on && q.mon === j) && abilityOf(on, j) !== "Inner Focus") {
      flinched.add(at(on, j));
      did = true;
    }
    // Against the target as it is, so its own ability is counted once, in shift.
    const foe = id === "stickyweb" ? undefined : stagesOf(name, teams[side][i], { ...teams[on][j], model: undefined }).foe;
    if (foe && !shielded) {
      if (id === "strengthsap") heal(side, i, Math.floor(Number(teams[on][j].stats[1].value) * boostFactor(body(on, j).boosts.Atk)), name);
      shift(on, j, foe, true);
      did = true;
    }
    if (lucky && effect.foe && !shielded) shift(on, j, effect.foe[1], true);
    if (["haze", "clearsmog"].includes(id)) {
      body(on, j).boosts = {};
      did = true;
      say("loses its stat stages", on, j);
    }
    if (!damaging && !did && !fx.pushes.includes(id)) say(`uses ${name}, which the planner doesn’t play out`, side, i);
  }
  function lay(id: string, side: Who) {
    const [hazard, most] = fx.hazardMoves[id] ?? [];
    if (!hazard) return false;
    const there = sideOf(across(side));
    const now = Number(there[hazard] ?? 0);
    if (now >= (hazard === "spikes" && gen === 2 ? 1 : most!)) return false;
    Object.assign(there, { [hazard]: hazard === "spikes" || hazard === "toxicSpikes" ? now + 1 : true });
    say(`${fx.names[hazard]} ${now ? "piles up" : "lands"} on ${whose(across(side))}`);
    return true;
  }
  // Moves that act on the field or their own side. True once one has been handled.
  function effectless(id: string, { side, mon: i }: Actor, step: Step): boolean {
    const b = body(side, i);
    const item = itemOf(side, i);
    const { effect } = factsOf(step.name!);
    const { clocks } = scene;
    const or = (did: boolean) => {
      if (!did) say("fails", side, i);
      return true;
    };
    if (fx.weatherMoves[id]) {
      or(setWeather(fx.weatherMoves[id], item));
      return id !== "chillyreception";
    }
    if (fx.terrainMoves[id]) return or(setTerrain(fx.terrainMoves[id], item));
    const screen = fx.screenMoves[id];
    if (screen) {
      if (sideOf(side)[screen] || (screen === "auroraVeil" && !["Hail", "Snow"].includes(scene.field.weather ?? ""))) return or(false);
      sideOf(side)[screen] = true;
      if (gen > 1) clocks[side + "." + screen] = item === "Light Clay" ? 8 : 5;
      say(`${fx.names[screen]} goes up on ${whose(side)}`);
      return true;
    }
    if (fx.hazardMoves[id]) return or(lay(id, side));
    if (id === "tailwind") {
      if (sideOf(side).tailwind) return or(false);
      sideOf(side).tailwind = true;
      clocks[side + ".tailwind"] = gen === 4 ? 3 : 4;
      say("Tailwind blows on " + whose(side));
      return true;
    }
    if (id === "trickroom" || id === "gravity") {
      const key = id === "gravity" ? "gravity" : "trickRoom";
      if (scene.field[key]) {
        if (key === "gravity") return or(false);
        delete scene.field[key];
        delete clocks[key];
        say("Trick Room ends");
      } else {
        scene.field[key] = true;
        clocks[key] = 5;
        say(fx.names[key] + " starts");
      }
      return true;
    }
    if (id === "haze") {
      for (const who of sides) for (const j of standingOut(who)) body(who, j).boosts = {};
      say("Everyone’s stat stages are gone");
      return true;
    }
    if (id === "defog") {
      drop(across(side), [...screens, ...hazards]);
      if (gen > 5) drop(side, [...hazards]);
      return true;
    }
    if (id === "rest") {
      if (b.hp === b.max) return or(false);
      const was = b.status;
      delete b.status;
      if (!afflict(side, i, "slp", { rest: true })) {
        if (was) b.status = was;
        return or(false);
      }
      heal(side, i, b.max, "Rest");
      return true;
    }
    if (["aromatherapy", "healbell"].includes(id)) {
      teams[side].forEach((_, j) => cure(side, j, step.name!));
      return true;
    }
    if (["followme", "ragepowder"].includes(id)) {
      lured[side] = slotOf(side, i);
      say("draws every attack", side, i);
      return true;
    }
    if (id === "helpinghand") {
      if (!standingOut(side).some((j) => j !== i)) return or(false);
      sideOf(side).helpingHand = true;
      helped.push(side);
      say("helps its partner", side, i);
      return true;
    }
    if (effect.heal) {
      const friend = effect.at === "self" ? i : standingOut(side).find((j) => j !== i);
      if (friend === undefined) return or(false);
      const weather = scene.field.weather ?? "";
      let share = effect.heal / 100;
      if (fx.sunny.includes(id) && gen > 2) share = /Sun/.test(weather) ? 2 / 3 : weather && weather !== "Strong Winds" ? 1 / 4 : 1 / 2;
      if (id === "shoreup" && weather === "Sand") share = 2 / 3;
      if (body(side, friend).hp === body(side, friend).max) return or(false);
      heal(side, friend, Math.ceil(body(side, friend).max * share), "");
      return true;
    }
    if (fx.pivots.includes(id) || fx.prices[id] || fx.spent.includes(id)) return false;
    if (effect.at === "self" && !stagesOf(step.name!, teams[side][i]).self) {
      say(`uses ${step.name}, which the planner doesn’t play out`, side, i);
      return true;
    }
    return false;
  }
  let helped: Who[] = [];

  function endTurn(turn: TurnPlan) {
    const everyone = () => byPace(sides.flatMap((side) => standingOut(side).map((mon) => ({ side, mon }))));
    for (const marks of [...Object.values(sideMarks), ...sides.flatMap((side) => memos[side].map((m) => m.marks))]) for (const [mark, until] of marks) if (until <= now) marks.delete(mark);
    for (const side of helped) delete sideOf(side).helpingHand;
    // What runs out does so before it can hurt again.
    for (const key of Object.keys(scene.clocks)) {
      if (--scene.clocks[key] > 0) continue;
      delete scene.clocks[key];
      const [side, part] = key.split(".") as [Who, keyof Side];
      if (part) {
        delete sideOf(side)[part];
        say(`${fx.names[part]} wears off on ${whose(side)}`);
      } else {
        say((key === "weather" ? scene.field.weather : key === "terrain" ? scene.field.terrain + " Terrain" : fx.names[key]) + " ends");
        delete scene.field[key as "weather"];
      }
    }
    const alive = (side: Who, i: number) => body(side, i).hp > 0;
    const { weather = "" } = scene.field;
    for (const { side, mon: i } of everyone()) {
      const ability = abilityOf(side, i),
        { max } = body(side, i),
        types = typesOf(side, i),
        dry = unhurt(side, i);
      const sheltered = dry || ability === "Overcoat" || itemOf(side, i) === "Safety Goggles";
      if (weather === "Sand" && !sheltered && !types.some((t) => ["Rock", "Ground", "Steel"].includes(t)) && !["Sand Veil", "Sand Rush", "Sand Force"].includes(ability))
        lose(side, i, fraction(max, gen === 2 ? 1 / 8 : 1 / 16), "the sandstorm");
      if (weather === "Hail" && !sheltered && !types.includes("Ice") && !["Ice Body", "Snow Cloak", "Slush Rush"].includes(ability)) lose(side, i, fraction(max, 1 / 16), "the hail");
      if (/Rain/.test(weather) && ["Rain Dish", "Dry Skin"].includes(ability)) heal(side, i, fraction(max, ability === "Dry Skin" ? 1 / 8 : 1 / 16), ability);
      if (["Hail", "Snow"].includes(weather) && ability === "Ice Body") heal(side, i, fraction(max, 1 / 16), ability);
      if (/Sun/.test(weather) && ["Dry Skin", "Solar Power"].includes(ability)) lose(side, i, fraction(max, 1 / 8), ability);
    }
    for (const { side, mon: i } of everyone()) {
      const b = body(side, i);
      if (scene.field.terrain === "Grassy" && !airborne(side, i)) heal(side, i, fraction(b.max, 1 / 16), "Grassy Terrain");
      const item = itemOf(side, i);
      if (item === "Leftovers" || (item === "Black Sludge" && typesOf(side, i).includes("Poison"))) heal(side, i, fraction(b.max, 1 / 16), item);
      else if (item === "Black Sludge" && !unhurt(side, i)) lose(side, i, fraction(b.max, 1 / 8), item);
    }
    for (const { side, mon: i } of everyone()) {
      const b = body(side, i);
      if (!b.seeded || unhurt(side, i)) continue;
      const taken = Math.min(b.hp, fraction(b.max, gen === 1 ? 1 / 16 : 1 / 8));
      lose(side, i, taken, "Leech Seed");
      const [foe] = standingOut(across(side));
      if (foe !== undefined) heal(across(side), foe, taken, "Leech Seed");
    }
    for (const { side, mon: i } of everyone()) {
      const b = body(side, i);
      const ability = abilityOf(side, i);
      if (!alive(side, i)) continue;
      if (b.status === "psn" || b.status === "tox") {
        if (ability === "Poison Heal") heal(side, i, fraction(b.max, 1 / 8), ability);
        else if (!unhurt(side, i)) lose(side, i, b.status === "tox" ? Math.max(1, Math.floor(b.max / 16)) * (b.clock ?? 1) : fraction(b.max, gen === 1 ? 1 / 16 : 1 / 8), "poison");
        if (b.status === "tox") b.clock = Math.min(15, (b.clock ?? 1) + 1);
      } else if (b.status === "brn" && !unhurt(side, i)) lose(side, i, fraction(b.max, gen === 1 || gen > 6 ? 1 / 16 : 1 / 8), "its burn");
      if (!alive(side, i)) continue;
      const item = itemOf(side, i);
      if (item === "Flame Orb") afflict(side, i, "brn", { why: item });
      if (item === "Toxic Orb") afflict(side, i, "tox", { why: item });
      if (ability === "Speed Boost" && !arrived.has(at(side, i))) shift(side, i, { Spe: 1 }, false, ability);
    }
    for (const side of sides) for (const i of standingOut(side)) if (!arrived.has(at(side, i))) body(side, i).turns++;
    // The fallen are replaced, and those who come in can faint to what's on the ground.
    for (let round = 0; round < 6; round++) {
      const came: { side: Who; mon: number; slot: number }[] = [];
      for (const side of sides)
        scene.out[side].forEach((i, slot) => {
          if (i !== null) return;
          const wanted = (turn.next?.[side] ?? []).find((key) => waitingFor(side).includes(place(side, key)) && !came.some((c) => c.side === side && c.mon === place(side, key)));
          const next =
            wanted !== undefined ? place(side, wanted)
            : mind && side === "opponents" ? sends(slot, came.flatMap((c) => (c.side === side ? [c.mon] : [])))
            : waitingFor(side).find((j) => !came.some((c) => c.side === side && c.mon === j));
          if (next !== undefined) came.push({ side, mon: next, slot });
        });
      if (!came.length) break;
      // Everyone's in place before anything about it takes effect.
      for (const { side, slot, mon } of came) scene.out[side][slot] = mon;
      for (const { side, slot, mon } of byPace(came) as typeof came) enter(side, slot, mon);
    }
  }
  let arrived = new Set<string>();

  for (const side of sides) {
    const wanted = (plan.leads?.[side] ?? []).map((key) => place(side, key)).filter((i, at, all) => i >= 0 && all.indexOf(i) === at);
    // Two trainers each send out their own first.
    const usual = mind?.first && side === "opponents" ? [0, mind.first] : [];
    const all = [...new Set([...wanted, ...usual, ...teams[side].keys()])];
    scene.out[side] = all.slice(0, size);
    lately[side] = all.slice(0, size);
  }
  for (const { side, mon } of byPace(sides.flatMap((side) => standingOut(side).map((mon) => ({ side, mon }))))) arrive(side, mon);
  const fight: Fight = { start: notes, turns: [], over: null };
  const winner = (): Winner | null => {
    const [mine, theirs] = sides.map((side) => scene[side].some((b) => b.hp > 0));
    return mine && theirs ? null : mine ? "party" : theirs ? "opponents" : "nobody";
  };
  // Copies are only for looking at, and take longer than the turn itself.
  const copy = () => (random ? scene : structuredClone(scene));
  fight.over = winner();
  for (const [n, turn] of plan.turns.entries()) {
    if (fight.over) break;
    now = n;
    const before = copy();
    guarding = new Map();
    lured = {};
    flinched = new Set();
    helped = [];
    const present = new Set(sides.flatMap((side) => standingOut(side).map((i) => at(side, i))));
    queue = sides.flatMap((side) => {
      const taken: number[] = [];
      return standingOut(side).map((i) => actorFor(side, i, turn, taken));
    });
    const steps: Step[] = [];
    while (queue.length) {
      // Since Gen VIII, a change of Speed counts at once.
      if (gen > 7) for (const q of queue) if (body(q.side, q.mon).hp > 0) q.pace = speed(look(q.side, q.mon), scene.field, scene.field[q.side]) ?? 0;
      const turned = scene.field.trickRoom ? -1 : 1;
      queue.sort((a, b) => a.phase - b.phase || b.priority - a.priority || (a.phase === 2 ? turned : 1) * (b.pace - a.pace) || b.tie - a.tie);
      const step = act(queue.shift()!);
      if (step) steps.push(step);
      // Nobody's left to act on.
      if (winner()) queue = [];
    }
    arrived = new Set(sides.flatMap((side) => standingOut(side).map((i) => at(side, i)).filter((k) => !present.has(k))));
    notes = [];
    const end = notes;
    if (!winner()) endTurn(turn);
    fight.turns.push({ turn: n + 1, before, steps, end, after: copy() });
    fight.over = winner();
  }
  return fight;
}

// A small, fast, repeatable source of chance, so the same plan always gives the same odds.
export function seeded(seed = 1) {
  let n = seed >>> 0;
  return () => {
    n = (n + 0x6d2b79f5) >>> 0;
    let t = n;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// How the plan goes over many tries. Shares run from 0 to 1.
export type Odds = {
  tries: number;
  // Every opponent has fainted by the plan's last turn, and someone in the party hasn't.
  won: number;
  // The whole party has.
  lost: number;
  // Nobody in the party faints.
  unhurt: number;
  // How often each one has fainted by then.
  party: number[];
  opponents: number[];
};
// Counts in batches, so a page can draw between them.
export function* tally(teams: Teams, field: FieldState, plan: FightPlan, tries: number, batch = 25, mind?: Mind): Generator<Odds> {
  const random = seeded(),
    desk = bench();
  const count = { won: 0, lost: 0, unhurt: 0, party: teams.party.map(() => 0), opponents: teams.opponents.map(() => 0) };
  for (let n = 1; n <= tries; n++) {
    const { over, turns } = playFight(teams, field, plan, { random, desk, mind });
    const last = turns.at(-1)?.after;
    if (over === "party") count.won++;
    if (over === "opponents" || over === "nobody") count.lost++;
    if (last) for (const side of sides) last[side].forEach((b, i) => void (b.hp <= 0 && count[side][i]++));
    if (!last?.party.some((b) => b.hp <= 0)) count.unhurt++;
    if (n % batch && n !== tries) continue;
    const share = (x: number) => x / n;
    yield { tries: n, won: share(count.won), lost: share(count.lost), unhurt: share(count.unhurt), party: count.party.map(share), opponents: count.opponents.map(share) };
  }
}
export function oddsOf(teams: Teams, field: FieldState, plan: FightPlan, tries = 200, mind?: Mind): Odds {
  let last!: Odds;
  for (const odds of tally(teams, field, plan, tries, tries, mind)) last = odds;
  return last;
}
