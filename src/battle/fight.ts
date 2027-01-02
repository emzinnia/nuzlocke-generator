import { calling, copyable, drawable, natural } from "./calls.ts";
import { handed, lasting, lastsFor, markLeft, markNames, markWords, sightFactor, sightNames, sightOf, trappedBy, type Mark, type Marks, type Sight } from "./marks.ts";
import { earlyHabit, earlyMove, earlyReplacement, type EarlyMind } from "./early-ai.ts";
import { bagsOf, decide, memo, replacement, type Board, type Choice, type Memo, type Mind } from "./ai.ts";
import { damageOdds, hitRange, moveHits, moveInfo, moveReach, multiplier, type Combatant } from "../red/battle.ts";
import { moveID } from "../move-catalog.ts";
import { engineFor } from "./engine.ts";
import { canRollHits, laterRolls, laterTraits, rollHits } from "./generations.ts";
import { holds, speed } from "./plan.ts";
import { across, drawnTo, supported, type Out, type Place, type Who } from "./turn.ts";
import { boostFactor, boostStats, facing, statuses, type BoostStat, type FieldState, type Side, type Status } from "./conditions.ts";
import { inSun, landed, signed, staged, stagesOf, type Stages } from "./stages.ts";
import type { Branch } from "./forks.ts";
import { isRoll, isTriStatus, resultsOf, triStatuses, type Result, type TriStatus } from "./results.ts";
import * as fx from "./effects.ts";

// A whole fight, played from a plan: what each Pokémon does in each turn, and how the dice fall.
// Every turn starts from where the one before it ended. It is all plain data. Party Pokémon go by
// member ID in a plan and opponents by their place in the team, from "0".
export type { Result } from "./results.ts";
export type Luck = "worst" | "average" | "best";
export type Act = {
  // Left out, its strongest attack. Null does nothing.
  move?: string | null;
  switch?: string;
  item?: string;
  target?: string;
  // "works" forces an extra effect, waking up, thawing or a repeat Protect.
  // Tri Attack can name which effect instead: "par", "frz" or "brn".
  // "stopped" means paralysis, confusion or infatuation. Omit to follow the plan's luck.
  result?: Result | Result[];
  // A number overrides the matchup count. "roll" varies it only during trials.
  hits?: number | "roll";
  // Who comes in when the move brings someone out, for U-turn or Roar.
  to?: string;
  // Which move Metronome, Assist or Sleep Talk comes up with.
  calls?: string;
};
export type TurnPlan = Partial<Record<Who, Record<string, Act>>> & {
  // Who replaces the fainted at the end of the turn, first to last.
  next?: Partial<Record<Who, string[]>>;
};
// Forks are other ways on from the last turn. Playing a plan ignores them: see forks.ts.
// With `ai`, opponents without an act of their own choose one the way their game’s trainers do.
export type FightPlan = {
  luck?: Luck;
  ai?: boolean;
  leads?: Partial<Record<Who, string[]>>;
  // Already played turns follow the preview exactly, even in random trials.
  observed?: number;
  // A strategy can finish a longer-than-expected battle with automatic
  // attacks. Only trials need the fallback, never the displayed preview.
  finishBy?: number;
  turns: TurnPlan[];
  forks?: Branch[];
};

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
  // A move that goes on by itself, and how many more turns it has. Gen I's Rage never ends.
  // `times` counts hits so far, and `dealt` is what Wrap repeats or Bide has taken in.
  going?: { move: string; left?: number; target?: number; times?: number; dealt?: number };
  // It used Rage last turn, and has been hit this many times since it started. Only Gen II counts.
  rage?: number;
  seeded?: boolean;
  // Health left in its Substitute.
  decoy?: number;
  // It protected itself last turn, so doing it again may fail.
  guarded?: boolean;
  // Lasting effects such as confusion, by name.
  marks?: Marks;
  // Accuracy and evasion stages.
  sight?: Sight;
  // The last move it used since it came out.
  last?: string;
  // The last move a foe aimed at it.
  met?: string;
  // An ability or moves it has for now, from Skill Swap or Mimic. Without an ability, it's empty.
  ability?: string;
  moves?: string[];
};
// Something on its way: an attack such as Future Sight, or a Wish.
export type Coming = { name: string; side: Who; slot: number; by: number; left: number; blow?: { min: number; max: number; mean: number; odds: [number, number][] }; heals?: number };
export type Scene = {
  field: FieldState;
  // Turns left of whatever runs out: "weather", "terrain", "party.reflect" and so on.
  clocks: Record<string, number>;
  // Team places, or null for an empty one.
  out: Record<Who, (number | null)[]>;
  party: Body[];
  opponents: Body[];
  coming: Coming[];
  faintedLastTurn?: Partial<Record<Who, true>>;
};
export const retaliates = (scene: Scene, side: Who, id: string) => id === "retaliate" && !!scene.faintedLastTurn?.[side];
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
  // The move that one used, for Mirror Move and the like.
  calls?: string;
  hits?: number;
  // The team place it aimed at.
  target: number | null;
  speed: number | null;
  // Percent, when it can miss.
  accuracy: number | null;
  // Its extra effect and how likely that is, in percent.
  extra: { text: string; chance: number; choices?: { result: TriStatus; chance: number }[] } | null;
  strikes: Strike[];
  notes: Note[];
  // A pivot can send in a Pokémon that faints before the turn ends.
  pivot?: { incoming: number; completed: boolean };
  // Team places at the instant a forced switch succeeds, before entry hazards.
  forcedSwitch?: { side: Who; eligible: number[]; incoming: number; mode: "random" | "chosen" | "only" };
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
  return { id: moveID(name), info, effect: fx.effectOf(name, rules.gen), traits: laterTraits(name, rules), ...moveReach(name, rules), damaging: !!info && info.kind !== "Status" };
}
const percent = (n: number) => Math.round(n * 10) / 10;
const stageName = (stat: string, gen: number) => gen === 1 && stat === "SpA" ? "Spc" : stat;
// The choice to offer for a damaging move. Guaranteed effects happen without a choice.
function extraOf(id: string, effect: fx.MoveEffect, gen: number): Step["extra"] {
  const mark = markLeft(id, gen);
  if (mark && mark[1] < 100) return { chance: mark[1], text: markNames[mark[0]] };
  const sight = sightOf(id, gen);
  if (sight && sight.chance < 100) return { chance: sight.chance, text: "−1 accuracy to foe" };
  if (effect.status && effect.status[0] !== "seed" && effect.status[1] < 100)
    return { chance: effect.status[1], text: statuses[effect.status[0]] };
  if (effect.flinch && effect.flinch < 100) return { chance: effect.flinch, text: "Flinches" };
  const change = effect.foe ?? effect.self;
  if (!change) return null;
  const words = Object.entries(change[1]).map(([s, n]) => signed(n) + " " + stageName(s, gen)).join(", ");
  return { chance: change[0], text: words + (effect.foe ? " to foe" : "") };
}
// A Pokémon with the health, status, stages and item it has at some point in a fight.
export function posed(mon: Combatant, b: Body): Combatant {
  const model = mon.model?.clone() as Combatant["model"];
  if (model) {
    model.originalCurHP = Math.max(1, b.hp);
    model.status = b.status ?? "";
    model.toxicCounter = b.status === "tox" ? (b.clock ?? 1) : 0;
    for (const stat of boostStats) model.boosts[stat.toLowerCase() as "atk"] = b.boosts[stat] ?? 0;
    if (b.spent || b.marks?.EMBARGO) model.item = undefined;
    if (b.ability !== undefined) model.ability = (b.ability || undefined) as typeof model.ability;
  }
  return {
    ...mon,
    model,
    ...((b.spent || b.marks?.EMBARGO) && { details: { ...mon.details, item: undefined } }),
    // A Matchups comparison never forces the outcome of a simulated turn.
    standing: { ...mon.standing, crits: undefined, hp: (Math.max(1, b.hp) * 100) / b.max, status: b.status, boosts: { ...b.boosts } },
  } as Combatant;
}
// Work that doesn't change between plays of the same teams. Share one between plays.
export type Bench = {
  blows: Map<string, Blow | null>;
  looks: Map<string, Combatant>;
  facts: Map<string, Facts>;
  strikes: Map<string, number>;
  thoughts: Map<string, Choice & { options: Option[] }>;
  replacements: Map<string, number | undefined>;
};
export const bench = (): Bench => ({
  blows: new Map(), looks: new Map(), facts: new Map(), strikes: new Map(), thoughts: new Map(), replacements: new Map(),
});
// How often to ask a trainer the same thing, to find what it usually does.
const asks = 300;
// Abilities the games’ AI forgets about when it works out damage.
const overlooked = ["Volt Absorb", "Water Absorb", "Flash Fire", "Soundproof", "Lightning Rod"];
const unnoticed = { 3: [...overlooked, "Levitate", "Wonder Guard"], 4: [...overlooked, "Motor Drive", "Storm Drain", "Dry Skin"] } as Record<number, string[]>;

// The move holding a Pokémon still, which only happens in Gen I.
function caughtIn(teams: Teams, scene: Scene, side: Who, i: number) {
  if (teams[side][i].rules.gen > 1) return;
  const foes = across(side);
  return scene.out[foes].flatMap((j) => (j === null ? [] : [scene[foes][j].going?.move])).find((m) => m && fx.binding.includes(moveID(m)));
}
// What a Pokémon may do. A Choice item, a charging move or a recharge leaves one thing. Taunt,
// Disable and Torment take some away.
export function choices(teams: Teams, scene: Scene, side: Who, i: number) {
  const body = scene[side][i];
  const waiting = body.charging?.move;
  const { rules } = teams[side][i];
  const { ENCORE, DISABLE, TAUNT, TORMENT } = body.marks ?? {};
  const own = body.moves ?? teams[side][i].moves;
  const only = body.lock && !body.spent ? body.lock : ENCORE?.move;
  const open = (only ? [only] : own).filter(
    (m) => !(DISABLE && moveID(m) === moveID(DISABLE.move!)) && !(TAUNT && moveInfo(m, rules)?.kind === "Status") && !(TORMENT && body.last && moveID(m) === moveID(body.last)),
  );
  const trapped = trappedBy(teams, scene, side, i);
  const caught = caughtIn(teams, scene, side, i);
  const going = body.going?.move;
  // The oldest games let you switch or use an item partway through some of them.
  const loose = !!going && (rules.gen === 1 ? ["bide", ...fx.binding].includes(moveID(going)) : rules.gen === 2 && side === "party" && moveID(going) === "bide");
  const bench = teams[side].flatMap((_, j) => (scene[side][j].hp > 0 && !scene.out[side].includes(j) ? [j] : []));
  return {
    moves: body.resting || caught ? [] : waiting ? [waiting] : going ? [going] : open.length || !own.length ? open : ["Struggle"],
    // It has to finish what it started.
    held: !!waiting || !!body.resting || (!!going && !loose),
    going,
    caught,
    // Held to one move, though it could still switch.
    only: !!only || !!going || !!caught,
    switches: trapped ? [] : bench,
    // Everyone who could take its place, and what stops that.
    bench,
    trapped,
  };
}

// `mind` is the trainer to play when the plan has `ai`.
export type PlayOptions = {
  random?: () => number;
  desk?: Bench;
  mind?: Mind;
  // Like a random trial, a search node only inspects the final scene.
  // Skip the per-turn snapshot copies when earlier states won't be read.
  finalOnly?: boolean;
};
// With `random`, rolls, misses, critical hits and chances are drawn from it, and `luck` is only
// used for ties. A result set in the plan always holds.
export function playFight(teams: Teams, field: FieldState, plan: FightPlan, { random, desk = bench(), mind: trainer, finalOnly }: PlayOptions = {}): Fight {
  const trial = random;
  if (plan.observed) random = undefined;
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
    coming: [],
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
  // Who was last in each slot.
  const lately: Record<Who, number[]> = { party: [], opponents: [] };
  // A second faint this turn mustn't erase last turn's boost in doubles.
  let faints: Scene["faintedLastTurn"];
  let now = 0;
  let acted = 0;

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
    return [side, i, b.status ?? "", b.status === "tox" ? b.clock : "", b.spent || b.marks?.EMBARGO ? 1 : 0, b.ability ?? "own", ...boostStats.map((s) => b.boosts[s] ?? 0)].join();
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
  const abilityOf = (side: Who, i: number) => body(side, i).ability ?? (teams[side][i].model?.ability as string | undefined) ?? "";
  const itemOf = (side: Who, i: number) => (body(side, i).spent || body(side, i).marks?.EMBARGO ? "" : ((teams[side][i].model?.item as string | undefined) ?? teams[side][i].details?.item ?? ""));
  const lineup = () =>
    Object.fromEntries(sides.map((side) => [side, scene.out[side].map((i) => (i === null ? undefined : look(side, i)))])) as unknown as Out;
  const slotOf = (side: Who, i: number) => scene.out[side].indexOf(i);
  const standingOut = (side: Who) => scene.out[side].filter((i): i is number => i !== null);
  const sunnyFor = (side: Who, i: number) => inSun(scene.field.weather, itemOf(side, i), sides.flatMap((s) => standingOut(s).map((j) => abilityOf(s, j))));
  const factsOf = (name: string) => {
    let found = desk.facts.get(name);
    if (!found) desk.facts.set(name, (found = readFacts(name, rules)));
    if (found.id === "secretpower" && scene.field.terrain) return { ...found, effect: fx.effectOf(name, gen, scene.field.terrain) };
    return found;
  };

  const byOwnHealth = ["eruption", "waterspout", "dragonenergy", "flail", "reversal", "endeavor", "finalgambit"];
  const byTheirHealth = ["wringout", "crushgrip", "hardpress", "superfang", "naturesmadness", "ruination", "guardianofalola", "endeavor"];
  function blowOf(from: Place, to: Place, name: string, options: { crit?: boolean; criticals?: boolean[]; alone?: boolean; power?: number; hits?: number } = {}): Blow | null {
    const { crit = false, criticals, alone = false, hits } = options;
    const i = scene.out[from.side][from.slot]!,
      j = scene.out[to.side][to.slot]!;
    const { id } = factsOf(name);
    const power = retaliates(scene, from.side, id) ? 2 : (options.power ?? 1);
    const share = (b: Body, exact: boolean) => (exact ? b.hp : b.hp === b.max ? "f" : b.hp * 3 <= b.max ? "t" : b.hp * 2 <= b.max ? "h" : "");
    const mine = scene.field.party,
      theirs = scene.field.opponents;
    const f = scene.field;
    const key = [
      name, criticals ?? crit, alone, power, hits, lookKey(from.side, i), share(body(from.side, i), byOwnHealth.includes(id)), lookKey(to.side, j), share(body(to.side, j), byTheirHealth.includes(id)),
      !!body(to.side, j).marks?.FORESIGHT, rushed === at(from.side, i),
      f.weather, f.terrain, f.gravity, f.crit, f.double, scene.out.party, scene.out.opponents,
      ...[mine, theirs].map((s) => [s?.reflect, s?.lightScreen, s?.auroraVeil, s?.tailwind, s?.helpingHand].join()),
    ].join("|");
    const known = desk.blows.get(key);
    if (known !== undefined) return known;
    const out = lineup();
    const around = supported(scene.field, out, from, to);
    const seen = body(to.side, j).marks?.FORESIGHT ? { ...around, defender: { ...around.defender, foresight: true } } : around;
    // Spare the health a KO needs: hazards are paid on the way in, not here.
    // Until Gen III the damage builds up, not the power.
    const situation = { ...seen, hits, crit: seen.crit || crit, double: seen.double && !alone, ...(gen > 2 && power > 1 && { power }) };
    const a = out[from.side][from.slot],
      b = out[to.side][to.slot];
    const hit = hitRange(a, b, name, situation);
    const roll = hit && damageOdds(a, b, name, situation, criticals);
    let blow: Blow | null = null;
    if (hit && roll) {
      const odds = [...roll.odds].sort((x, y) => x[0] - y[0]);
      const min = criticals ? odds[0][0] : hit.min, max = criticals ? odds[odds.length - 1][0] : hit.max;
      blow = { min, max, mean: Math.round(odds.reduce((n, [d, p]) => n + d * p, 0)), once: roll.once, odds };
      if (gen === 2 && power > 1 && blow.max) {
        const rolls = Array.from({ length: 39 }, (_, n) => Math.floor((Math.min(65535, blow!.max * power) * (217 + n)) / 255));
        blow = { min: rolls[0], max: rolls[38], mean: Math.round(rolls.reduce((n, d) => n + d, 0) / 39), once: true, odds: rolls.map((d) => [d, 1 / 39]) };
      }
      // Me First hits half again as hard.
      const more = (n: number) => Math.floor(n * 1.5);
      if (rushed === at(from.side, i)) blow = { ...blow, min: more(blow.min), max: more(blow.max), mean: more(blow.mean), odds: blow.odds.map(([d, p]) => [more(d), p]) };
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
    gen, turn: now, scene, field: scene.field, teams, abilityOf, itemOf, typesOf, random, bags, acted,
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
    const { held, moves, caught } = choices(teams, scene, "opponents", i);
    if (!mind || held || caught) return;
    const ask = (chances: () => number) => (mind.gen ? earlyMove(mind as EarlyMind, board(chances), i, moves) : decide(mind, board(chances), i, taken, moves));
    if (random) return ask(random);
    // The same position gets the same answer, so changing a late turn leaves the early ones alone.
    const key = JSON.stringify([i, now, acted, taken, scene, bags, memos]);
    const known = desk.thoughts.get(key);
    if (known) return known;
    const all = usually((chances) => {
      const choice = ask(chances);
      const { target, ...act } = choice.act;
      // Who it's aimed at only matters for a move that lands on one of them.
      return act.move && target !== undefined && (factsOf(act.move).reach !== "one" || fx.broad(act.move)) ? { ...choice, act } : choice;
    }, ({ act }) => JSON.stringify(act));
    const found = { ...all[0].answer, options: all.map(({ answer, n }) => ({ act: answer.act, share: n / asks })) };
    desk.thoughts.set(key, found);
    return found;
  }
  // In Gens I and II a trainer picks a move first, then may switch or use an item instead.
  function reconsider(actor: Actor) {
    const { mon: i, free } = actor;
    const b = body("opponents", i);
    if (!mind?.gen || (random && !free)) return;
    // Red and Blue step in even halfway through a move.
    if (((b.charging || (b.going && !fx.binding.includes(moveID(b.going.move)))) && mind.script !== "red") || (b.resting && mind.gen === 2)) return;
    const early = mind as EarlyMind;
    let found: Choice | undefined;
    if (random) found = earlyHabit(early, board(random), i, actor.move);
    else {
      const options = actor.options ?? [{ act: { move: actor.move }, share: 1 }];
      const key = JSON.stringify(["instead", i, now, options, scene, bags, memos]);
      let known = desk.thoughts.get(key);
      if (!known) {
        // How often it does something else, for each move it might have had in mind.
        const all = new Map<string, Choice & { share: number }>();
        const kept = options.map(({ act, share }) => {
          const answers = usually((chances) => earlyHabit(early, board(chances), i, act.move ?? null), (c) => JSON.stringify(c?.act ?? null));
          let left = share;
          for (const { answer, n } of answers) {
            if (!answer) continue;
            const part = (share * n) / asks,
              name = JSON.stringify(answer.act);
            left -= part;
            all.set(name, { ...answer, share: (all.get(name)?.share ?? 0) + part });
          }
          return { act, share: left } as Choice & { share: number };
        });
        const sorted = [...kept, ...all.values()].filter((o) => o.share > 1e-9).sort((x, y) => y.share - x.share);
        known = { ...sorted[0], options: all.size ? sorted.map(({ act, share }) => ({ act, share })) : options };
        desk.thoughts.set(key, known);
      }
      if (actor.options || known.options.length > 1 || !known.act.move) actor.options = known.options;
      if (!free) return;
      found = known;
    }
    if (!found) return;
    const { switch: to, item, move } = found.act;
    if (to === undefined && !item) {
      if (move) actor.move = move;
      return;
    }
    for (const at of found.used ?? []) bags[0][at] = null;
    Object.assign(actor, { act: found.act, phase: item ? 1 : 0, move: null, priority: 0 });
  }
  // Who a trainer sends into a slot. Undefined when its own Pokémon are all gone.
  function sends(slot: number, taken: number[] = []) {
    const last = lately.opponents[slot];
    const ask = (chances: () => number) => (mind!.gen ? earlyReplacement(mind as EarlyMind, board(chances), last!) : replacement(mind!, board(chances), last, taken, slot));
    if (random) return ask(random);
    // A strategy search replays the same KO for many follow-ups. As with
    // trainer moves, reuse only deterministic previews of the same position.
    const key = JSON.stringify([slot, last, now, acted, taken, scene, bags, memos]);
    if (!desk.replacements.has(key)) desk.replacements.set(key, usually(ask, String)[0].answer);
    return desk.replacements.get(key);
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
      if (gen >= 5) (faints ??= {})[side] = true;
      b.hp = 0;
      const slot = slotOf(side, i);
      if (slot >= 0) scene.out[side][slot] = null;
      if (gen < 3) delete scene.field[side]?.mist;
      release(side, i);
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
    const change = landed(stages, look(side, i), hostile);
    if (!change) return say(`keeps its stats, with ${abilityOf(side, i)}`, side, i);
    if (hostile && scene.field[side]?.mist)
      for (const s of boostStats) if ((change[s] ?? 0) < 0) delete change[s];
    if (!Object.keys(change).length) return say("is protected by Mist", side, i);
    const after = staged(b.boosts, change);
    const moved = boostStats.flatMap((s) => {
      const by = (after[s] ?? 0) - (b.boosts[s] ?? 0);
      return by ? [signed(by) + " " + stageName(s, gen)] : [];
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
    !scene.field.gravity && itemOf(side, i) !== "Iron Ball" && !body(side, i).marks?.INGRAIN && (!!body(side, i).marks?.MAGNET_RISE || typesOf(side, i).includes("Flying") || abilityOf(side, i) === "Levitate" || itemOf(side, i) === "Air Balloon");
  const typesOf = (side: Who, i: number): readonly string[] => teams[side][i].types;
  // Nobody sleeps through an Uproar.
  const loud = (side: Who, i: number) => (gen > 4 || abilityOf(side, i) !== "Soundproof") && sides.some((s) => standingOut(s).some((j) => body(s, j).going?.move === "Uproar"));
  function canAfflict(side: Who, i: number, status: Status, move: string, rest = false) {
    const b = body(side, i);
    const terrain = airborne(side, i) ? "" : scene.field.terrain;
    if (b.hp <= 0 || (!rest && b.status) || !fx.canCatch(status, rest ? [] : typesOf(side, i), abilityOf(side, i), gen, move)) return false;
    if (status === "slp" && loud(side, i)) return false;
    if (status === "frz" && sunnyFor(side, i)) return false;
    if (terrain === "Misty" || (terrain === "Electric" && status === "slp")) return false;
    return true;
  }
  function afflict(side: Who, i: number, status: Status, { why = "", rest = false, move = "" } = {}): boolean {
    if (!canAfflict(side, i, status, move, rest)) return false;
    const b = body(side, i);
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

  // Tri Attack rolls one of three statuses. An immunity wastes that outcome. In Gen II
  // the burn branch thaws an already frozen target even if the 20% check failed.
  function triAttack(to: Place): Step["extra"] {
    const { side, slot } = to;
    const i = scene.out[side][slot];
    if (gen === 1 || i === null) return null;
    if (gen === 2 && body(side, i).status === "frz") return { text: "Thaws foe", chance: 100 / 3 };
    if (scene.field[side]?.safeguard) return null;
    const choices = triStatuses.filter((s) => canAfflict(side, i, s, "triattack"));
    if (!choices.length) return null;
    const chance = 20 / 3;
    return { text: choices.map((s) => statuses[s]).join(" / "), chance: chance * choices.length, choices: choices.map((result) => ({ result, chance })) };
  }
  function shieldedFromEffects(side: Who, i: number) {
    return abilityOf(side, i) === "Shield Dust" || itemOf(side, i) === "Covert Cloak";
  }
  // Reject impossible choices before offering them, even when an old plan requests "works".
  function takesExtra({ side, slot }: Place, id: string, type: string, effect: fx.MoveEffect) {
    const i = scene.out[side][slot];
    if (i === null || shieldedFromEffects(side, i)) return false;
    if (id === "triattack" && multiplier(type, [...typesOf(side, i)], gen, rules.hack) === 0) return false;
    const status = effect.status?.[0];
    if (!status || status === "seed" || effect.flinch) return true;
    if (gen === 1 && status === "par" && typesOf(side, i).includes(type)) return false;
    return !scene.field[side]?.safeguard && canAfflict(side, i, status, id);
  }

  // Lasting effects. False when it can't take hold.
  function put(side: Who, i: number, name: string, { by, move, hostile = true }: { by?: number; move?: string; hostile?: boolean } = {}): boolean {
    const b = body(side, i);
    const ability = abilityOf(side, i);
    if (b.hp <= 0 || b.marks?.[name]) return false;
    if (hostile && scene.field[side]?.safeguard && ["CONFUSION", "YAWN"].includes(name)) {
      say("is protected by Safeguard", side, i);
      return true;
    }
    if (name === "CONFUSION" && (ability === "Own Tempo" || (gen > 6 && scene.field.terrain === "Misty" && !airborne(side, i)))) return false;
    if (["ATTRACT", "TAUNT"].includes(name) && ability === "Oblivious" && (name === "ATTRACT" || gen > 5)) return false;
    if (["ATTRACT", "TAUNT", "ENCORE", "DISABLE", "TORMENT"].includes(name) && ability === "Aroma Veil") return false;
    if (name === "YAWN" && (b.status || !fx.canCatch("slp", typesOf(side, i), ability, gen))) return false;
    if (name === "NIGHTMARE" && b.status !== "slp") return false;
    if (["MEAN_LOOK", "BIND"].includes(name) && gen > 5 && typesOf(side, i).includes("Ghost")) return false;
    if (["ENCORE", "DISABLE"].includes(name)) {
      if (!b.last || b.last === "Struggle" || (name === "ENCORE" && ["encore", "mimic", "transform", "mirrormove", "sketch"].includes(moveID(b.last)))) return false;
      move = b.last;
    }
    const span = lastsFor(name, gen);
    const mark: Mark = { ...(span && { left: between(span, side) }), ...(by !== undefined && { by }), ...(move && { move }) };
    (b.marks ??= {})[name] = mark;
    if (!markNames[name]) return true;
    if (name === "FOCUS_ENERGY" && gen === 1) say("gets pumped, but lands fewer critical hits in Gen I", side, i);
    else say(name === "ENCORE" ? `has to keep using ${move}` : name === "DISABLE" ? `can’t use ${move} for now` : name === "BIND" ? `is trapped by ${move}` : markWords[name], side, i);
    const item = itemOf(side, i);
    if ((name === "CONFUSION" && ["Persim Berry", "Lum Berry", "Bitter Berry", "Miracle Berry"].includes(item)) || (item === "Mental Herb" && (name === "ATTRACT" || (gen > 4 && ["TAUNT", "ENCORE", "TORMENT", "DISABLE"].includes(name))))) {
      b.spent = true;
      wipe(side, i, name);
      say(`shakes that off with its ${item}`, side, i);
    }
    // One that hasn't moved yet this turn repeats itself at once.
    const waiting = queue.find((q) => q.side === side && q.mon === i);
    if (name === "ENCORE" && b.marks[name] && waiting?.phase === 2 && waiting.move) waiting.move = move!;
    return true;
  }
  function wipe(side: Who, i: number, name: string) {
    const b = body(side, i);
    if (b.marks) delete b.marks[name];
    if (b.marks && !Object.keys(b.marks).length) delete b.marks;
  }
  // What ends when the one who did it leaves.
  function release(side: Who, i: number) {
    for (const part of ["marks", "going", "rage"] as const) delete body(side, i)[part];
    scene[across(side)].forEach((b, j) => {
      for (const [name, { by }] of Object.entries(b.marks ?? {})) if (by === i) wipe(across(side), j, name);
    });
  }
  function dim(side: Who, i: number, change: Sight, hostile: boolean) {
    const b = body(side, i);
    if (b.hp <= 0) return;
    const ability = abilityOf(side, i);
    const said: string[] = [];
    for (const key of ["acc", "eva"] as const) {
      const by = change[key];
      if (!by) continue;
      const before = b.sight?.[key] ?? 0;
      if (hostile && by < 0) {
        if (scene.field[side]?.mist) return say("is protected by Mist", side, i);
        if (["Clear Body", "White Smoke", "Full Metal Body"].includes(ability) || (key === "acc" && ability === "Keen Eye")) return say(`keeps its ${sightNames[key]}, with ${ability}`, side, i);
      }
      const after = Math.max(-6, Math.min(6, before + by));
      if (after === before) continue;
      b.sight = { ...b.sight, [key]: after };
      said.push(signed(after - before) + " " + sightNames[key]);
    }
    say(said.length ? "gets " + said.join(", ") : "can’t go any further", side, i);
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
    for (const s of sides) for (const j of standingOut(s)) delete memos[s][j].seen;
    // Whatever was holding the last one still lets go.
    if (gen === 1) for (const j of standingOut(across(side))) if (fx.binding.includes(moveID(body(across(side), j).going?.move ?? ""))) delete body(across(side), j).going;
    const b = body(side, i);
    b.turns = 0;
    say(how, side, i);
    const down = sideOf(side);
    if (itemOf(side, i) === "Heavy-Duty Boots") return arrive(side, i);
    if (down.stealthRock && !unhurt(side, i)) {
      const factor = multiplier("Rock", [...typesOf(side, i)], gen, rules.hack) ?? 1;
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
    const marks = Object.fromEntries(Object.entries(b.marks ?? {}).filter(([name]) => handed.includes(name)));
    const passed = { seeded: b.seeded, decoy: b.decoy, sight: b.sight, marks: Object.keys(marks).length ? marks : undefined };
    release(side, i);
    // Until Gen III, Mist was only for whoever used it.
    if (gen < 3) delete scene.field[side]?.mist;
    for (const part of ["lock", "charging", "resting", "guarded", "sight", "last", "met", "ability", "moves"] as const) delete b[part];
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
  function forceSwitch(step: Step, id: string, slot: number, to?: string) {
    const side = across(step.side);
    const target = scene.out[side][slot];
    if (target == null || !body(step.side, step.mon).hp) return;
    if (gen === 1) return say("fails in a Trainer battle", step.side, step.mon);
    const ability = abilityOf(side, target);
    const ignores = ["Mold Breaker", "Teravolt", "Turboblaze"].includes(abilityOf(step.side, step.mon)) && itemOf(side, target) !== "Ability Shield";
    const resists = ability === "Suction Cups" || ability === "Guard Dog" || (id === "roar" && ability === "Soundproof");
    if (!ignores && resists) return say("stays in thanks to " + ability, side, target);
    if (body(side, target).marks?.INGRAIN) return say("stays in thanks to Ingrain", side, target);

    // Switches earlier in this turn can change both the target and its bench.
    const eligible = waitingFor(side);
    if (!eligible.length) return say("has no teammate to switch to", side, target);
    const wanted = place(side, to);
    const mode = eligible.includes(wanted) ? "chosen" : eligible.length === 1 ? "only" : "random";
    // Show one stable line in the plan. Each simulation draws its own replacement.
    const incoming = mode === "chosen" ? wanted
      : mode === "random" && random ? eligible[Math.floor(random() * eligible.length)]
      : eligible[0];
    step.forcedSwitch = { side, eligible, incoming, mode };
    leave(side, target);
    enter(side, slot, incoming, "is dragged out");
  }
  const byPace = (list: { side: Who; mon: number }[]) =>
    list.sort((a, b) => (speed(look(b.side, b.mon), scene.field, scene.field[b.side]) ?? 0) - (speed(look(a.side, a.mon), scene.field, scene.field[a.side]) ?? 0));

  // Until Gen III you switch or use an item before anything else happens. In Gen I a trainer does it
  // when its turn comes by Speed.
  const rank = ({ side, phase }: Actor) => (gen < 3 && side === "party" && phase < 2 ? -1 : gen === 1 && side === "opponents" ? 2 : phase);
  // One action after another.
  type Actor = { called?: boolean; caught?: string; free: boolean; side: Who; mon: number; options?: Option[]; act: Act; phase: number; priority: number; pace: number; tie: number; stuck?: string; move: string | null; aim: number; speed: number | null };
  function strongest(from: Place, slots: number[]) {
    let best: { name: string; aim: number; mean: number } | undefined;
    const me = scene.out[from.side][from.slot]!;
    for (const aim of slots)
      for (const name of choices(teams, scene, from.side, me).moves) {
        const { id, effect } = factsOf(name);
        if (fx.unsure.includes(id) || fx.spent.includes(id) || (fx.opening.includes(id) && body(from.side, me).turns)) continue;
        const { mean = 0 } = blowOf(from, { side: across(from.side), slot: aim }, name) ?? {};
        // Half as good when it takes two turns.
        const worth = effect.charge || effect.recharge ? mean / 2 : mean;
        if (worth > (best?.mean ?? 0)) best = { name, aim, mean: worth };
      }
    return best;
  }
  // The strongest of some moves it could be made to use.
  function likely(from: Place, pool: string[]) {
    let best: { name: string; mean: number } | undefined;
    for (const name of pool)
      for (const [slot, j] of scene.out[across(from.side)].entries()) {
        if (j === null || !factsOf(name).damaging) continue;
        const mean = blowOf(from, { side: across(from.side), slot }, name)?.mean ?? 0;
        if (mean > (best?.mean ?? 0)) best = { name, mean };
      }
    return best?.name;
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
    // What the game's AI thinks is still worth showing beside something else you chose.
    const free = asked.move === undefined && !asked.switch && !asked.item;
    const thought = side === "opponents" && (free || !random) ? thinks(i, taken) : undefined;
    const own = free ? thought : undefined;
    // A target or a result can still be set for whatever it picks.
    if (own) asked = { ...own.act, ...asked };
    if (mind && side === "opponents" && asked.item) {
      const bag = bags[mind.first && slotOf(side, i) === 1 ? 1 : 0];
      for (const at of own?.used ?? [bag.indexOf(asked.item)]) if (at >= 0) bag[at] = null;
    }
    const b = body(side, i);
    const { moves, held, only, trapped, caught } = choices(teams, scene, side, i);
    const from = { side, slot: slotOf(side, i) };
    const foes = across(side);
    const slots = scene.out[foes].flatMap((j, slot) => (j === null ? [] : [slot]));
    const wanted = slotOf(foes, place(foes, asked.target));
    let aim = slots.includes(wanted) ? wanted : (slots[0] ?? 0);
    const act = held ? { result: asked.result, to: asked.to } : asked;
    const leaving = act.switch !== undefined && waitingFor(side).includes(place(side, act.switch));
    const phase = leaving && !trapped ? 0 : act.item && fx.bag(gen)[act.item] ? 1 : 2;
    let move: string | null = null;
    if (phase === 2 && !b.resting && !leaving && !caught) {
      if (b.charging) {
        move = b.charging.move;
        aim = b.charging.target ?? aim;
      } else if (b.going) {
        move = b.going.move;
        aim = b.going.target ?? aim;
      } else if (act.move === null) move = null;
      else if (act.move !== undefined && moves.some((m) => moveID(m) === moveID(act.move!))) move = act.move;
      // A plan can try a move it hasn't been given, unless something holds it to one.
      else if (act.move !== undefined && !only) move = act.move;
      else {
        const best = strongest(from, asked.target !== undefined && slots.includes(wanted) ? [wanted] : slots);
        move = best?.name ?? null;
        aim = best?.aim ?? aim;
      }
    }
    const pace = speed(look(side, i), scene.field, scene.field[side]);
    if (phase === 0) taken.push(place(side, act.switch));
    return { side, mon: i, free, act, phase, caught, ...(thought?.options && { options: thought.options }), ...(leaving && trapped && { stuck: trapped }), move, aim, priority: phase === 2 ? quickness(side, i, move) : 0, pace: pace ?? 0, speed: pace ?? null, tie: random ? random() : (luck === "worst") === (side === "opponents") ? 1 : 0 };
  }

  const chancy = (name: string, i: number, side: Who, on: Who, j: number | null) => {
    const { info, id } = factsOf(name);
    if (!info?.accuracy) return 100;
    let odds = info.accuracy;
    const { weather } = scene.field;
    if (["thunder", "hurricane"].includes(id)) odds = /Rain/.test(weather ?? "") ? 100 : /Sun/.test(weather ?? "") && gen > 4 ? 50 : odds;
    if (id === "blizzard" && ["Hail", "Snow"].includes(weather ?? "") && gen > 3) return 100;
    if (id === "toxic" && gen > 5 && typesOf(side, i).includes("Poison")) return 100;
    if (abilityOf(side, i) === "No Guard") return 100;
    if (abilityOf(side, i) === "Compound Eyes") odds *= 1.3;
    if (abilityOf(side, i) === "Hustle" && info?.kind === "Physical") odds *= 0.8;
    if (itemOf(side, i) === "Wide Lens") odds *= 1.1;
    if (body(side, i).marks?.X_ACCURACY) return 100;
    if (scene.field.gravity) odds *= 5 / 3;
    if (j !== null) {
      const target = body(on, j);
      if (abilityOf(on, j) === "No Guard") return 100;
      if (info.kind !== "OHKO") odds *= sightFactor(body(side, i).sight, abilityOf(side, i) === "Keen Eye" && gen > 5 ? {} : target.marks?.FORESIGHT ? { ...target.sight, eva: Math.min(0, target.sight?.eva ?? 0) } : target.sight, gen);
      if (["Bright Powder", "BrightPowder", "Lax Incense"].includes(itemOf(on, j))) odds *= 0.9;
      if ((weather === "Sand" && abilityOf(on, j) === "Sand Veil") || (["Hail", "Snow"].includes(weather ?? "") && abilityOf(on, j) === "Snow Cloak")) odds *= 0.8;
    }
    return Math.min(100, Math.round(odds));
  };
  function critical(name: string, side: Who, i: number) {
    const { effect } = factsOf(name);
    if (scene.field[across(side)]?.luckyChant) return 0;
    const focused = body(side, i).marks?.FOCUS_ENERGY;
    if (gen === 1) {
      const base = Number(engineFor(rules.engine).Generations.get(1).species.get(moveID(teams[side][i].species) as never)?.baseStats.spe ?? 60);
      // The handheld games halve this value instead of doubling it under Focus Energy.
      const half = Math.floor(base / 2);
      const rate = focused ? Math.floor(half / 2) : half * 2;
      return Math.min(255, effect.crit ? rate * 4 : Math.floor(rate / 2)) * 100 / 256;
    }
    const move = (effect.crit ?? 0) * (gen === 2 ? 2 : 1);
    const item = ["Scope Lens", "Razor Claw"].includes(itemOf(side, i)) ? 1 : 0;
    const stage = move + item + (abilityOf(side, i) === "Super Luck" ? 1 : 0) + (focused ? (gen === 2 ? 1 : 2) : 0);
    if (gen === 2) return [17, 32, 64, 85, 128][Math.min(4, stage)] * 100 / 256;
    if (gen < 6) return 100 / [16, 8, 4, 3, 2][Math.min(4, stage)];
    return 100 / [gen === 6 ? 16 : 24, 8, 2, 1][Math.min(3, stage)];
  }

  // Marks that last for one turn.
  let guarding = new Map<string, string>(),
    lured: Partial<Record<Who, number>> = {},
    flinched = new Set<string>(),
    queue: Actor[] = [],
    // Whoever is using Me First, and the last move anyone used.
    rushed = "",
    latest: string | undefined,
    // The last damage each one took from an attack.
    wounds = new Map<string, { side: Who; mon: number; kind: string; dealt: number }>();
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
    if (actor.stuck) {
      say(`can’t switch out, because of ${actor.stuck}`, side, i);
      delete b.guarded;
      return step;
    }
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
      const { heals, cures, raises, gives } = fx.bag(gen)[asked.item!];
      step.kind = "item";
      step.name = asked.item!;
      delete b.guarded;
      if (cures) cure(side, i, asked.item!);
      if (heals) heal(side, i, Math.min(heals, b.max), asked.item!);
      if (raises) shift(side, i, { [raises]: gen > 6 ? 2 : 1 }, false, asked.item!);
      if (gives === "mist" && !scene.field[side]?.mist) {
        sideOf(side).mist = true;
        say(`${fx.names.mist} covers ${whose(side)}`);
      } else if (gives && gives !== "mist") put(side, i, gives, { hostile: false });
      if (!notes.length) say("doesn’t need it", side, i);
      memos[side][i].items = (memos[side][i].items ?? 0) + 1;
      memos[side][i].run = 0;
      if (gen === 2) delete b.going;
      // Your own item uses up one of Wrap's turns.
      if (gen === 1 && side === "party" && b.going?.dealt !== undefined && moveID(b.going.move) !== "bide" && --b.going.left! <= 0) delete b.going;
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
      } else if (actor.caught) say(`can’t move, caught in ${actor.caught}`, side, i);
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
    const fixed = resultsOf(result);
    const works = fixed.includes("works");
    const roll = fixed.find(isRoll);
    const memory = memos[side][i];
    delete memory.last;
    step.kind = "move";
    step.name = name;
    const stop = (text: string) => {
      say(text, side, i);
      delete b.guarded;
      return step;
    };

    // Losing its turn ends a move that goes on. In Gen I only some reasons do, and never for Rage.
    const halt = (text: string, firm = gen > 1) => {
      if (firm && (gen > 1 || id !== "rage")) delete b.going;
      if (firm) memory.run = 0;
      return stop(text);
    };
    // What can keep it from moving. A move another one calls has been through this already.
    if (!actor.called) {
      if (b.status === "slp") {
        if (!works && (b.clock ?? 0) > 0) {
          b.clock!--;
          if (!["sleeptalk", "snore"].includes(id)) return halt("is asleep");
        } else cure(side, i, "");
      } else if (b.status === "frz") {
        if (!works && !effect.thaws && !chance(gen === 1 ? 0 : gen === 2 ? 10 : 20)) return halt("is frozen solid");
        cure(side, i, "");
      }
      const caught = caughtIn(teams, scene, side, i);
      if (caught) return stop(`can’t move, caught in ${caught}`);
      if (flinched.has(at(side, i))) return halt("flinches");
      wipe(side, i, "DESTINY_BOND");
      const { CONFUSION, DISABLE, TAUNT, TORMENT, ATTRACT } = b.marks ?? {};
      if (DISABLE && moveID(DISABLE.move!) === id) return halt(`can’t use ${name}, which is disabled`);
      if (TAUNT && info?.kind === "Status") return halt(`can’t use ${name} after the taunt`);
      if (TORMENT && !b.going && b.last && moveID(b.last) === id && id !== "struggle") return stop(`can’t use ${name} twice in a row`);
      // In a plan these only happen when it asks for them.
      const halted = (percent: number) => fixed.includes("stopped") || (!!random && !result && chance(percent));
      if (CONFUSION && --CONFUSION.left! <= 0) {
        wipe(side, i, "CONFUSION");
        say("snaps out of its confusion", side, i);
      } else if (CONFUSION && halted(gen > 6 ? 33.3 : 50)) {
        halt("hurts itself in its confusion", true);
        const { stats, level } = teams[side][i];
        const value = (at: number, stat: BoostStat) => Math.max(1, Math.floor(Number(stats[at].value) * boostFactor(b.boosts[stat])));
        const most = Math.floor(Math.floor(((Math.floor((2 * level) / 5) + 2) * 40 * value(1, "Atk")) / value(2, "Def")) / 50 / (b.status === "brn" ? 2 : 1)) + 2;
        const roll = random ? 85 + Math.floor(random() * 16) : luck === "average" ? 92 : bad(side) ? 100 : 85;
        lose(side, i, Math.max(1, Math.floor((most * roll) / 100)), "its confusion");
        return step;
      }
      if (b.status === "par" && halted(25)) return halt("can’t move, paralyzed", true);
      if (ATTRACT && halted(50)) return halt("is too in love to move");
      if (!b.lock && (fx.locking.includes(itemOf(side, i)) || abilityOf(side, i) === "Gorilla Tactics")) b.lock = name;
      memory.last = name;
      if (!b.charging) memory.took++;
      if (!memory.used.includes(id)) memory.used.push(id);
      b.last = name;
      if (["sleeptalk", "snore"].includes(id) && b.status !== "slp") return stop("fails, being awake");
    }
    if (!info) return stop(`can’t use ${name} in this generation`);
    if (calling.includes(id)) {
      const pool = drawable(name, teams, scene, side, i);
      const foe = scene.out[foes][actor.aim] ?? standingOut(foes)[0];
      const coming = queue.find((q) => q.side === foes && q.mon === foe)?.move;
      const next =
        id === "mirrormove" ? (foe === undefined ? undefined : gen < 3 ? body(foes, foe).last : b.met)
        : id === "copycat" ? latest
        : id === "mefirst" ? (coming && factsOf(coming).damaging ? coming : undefined)
        : id === "naturepower" ? natural(gen, scene.field.terrain)
        : (pool.find((m) => asked.calls && moveID(m) === moveID(asked.calls)) ??
          (random ? pool[Math.floor(random() * pool.length)] : id === "metronome" ? undefined : (likely(from, pool) ?? pool[0])));
      if (id === "metronome" && !next) return stop("could use anything. Pick a move to play it out");
      if (!next || !copyable(next) || !factsOf(next).info) return stop("fails, with no move to use");
      if (id === "mefirst") rushed = at(side, i);
      const done = use(step, { ...actor, move: next, called: true });
      rushed = "";
      return Object.assign(done, { name, calls: next });
    }
    latest = name;
    memory.seen = name;
    if (gen < 3 && !memory.used.includes(id)) memory.used.push(id);
    const sight = sightOf(id, gen);
    if (id === "stockpile") memory.stock = Math.min(3, memory.stock + 1);
    if (["spitup", "swallow"].includes(id)) memory.stock = 0;
    const back = fx.returns[id];
    if (fx.unplayable.includes(id) || (back && gen === 1)) return stop(`uses ${name}, which the planner doesn’t play out`);
    const wound = wounds.get(at(side, i));
    if (id === "focuspunch" && wound) return stop("loses its focus after being hit");
    // What it sends back, and to whom.
    const answer = back && wound && (!back[1] || back[1] === wound.kind) && slotOf(wound.side, wound.mon) >= 0 ? wound : undefined;
    if (back && !answer) return stop("fails, with nothing to send back");
    if (fx.delayed.includes(id)) {
      const slot = scene.out[foes][actor.aim] == null ? scene.out[foes].findIndex((j) => j !== null) : actor.aim;
      if (slot < 0 || scene.coming.some((c) => !c.heals && c.side === foes && c.slot === slot)) return stop("fails");
      // Until Gen V the damage was settled when the move was used.
      const blow = gen < 5 ? blowOf(from, { side: foes, slot }, name) : undefined;
      scene.coming.push({ name, side: foes, slot, by: i, left: 3, ...(blow && { blow: { min: blow.min, max: blow.max, mean: blow.mean, odds: blow.odds } }) });
      delete b.guarded;
      say(id === "doomdesire" ? "calls down Doom Desire" : "foresees an attack", side, i);
      return step;
    }

    // Two-turn moves.
    const ready = !!b.charging;
    if (effect.charge && !ready) {
      const now = scene.field.weather ?? "";
      const instant = (["solarbeam", "solarblade"].includes(id) && /Sun/.test(now)) || (id === "electroshot" && /Rain/.test(now));
      if (id === "skullbash" && gen > 1) shift(side, i, { Def: 1 }, false, name);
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

    // Moves that go on by themselves: this is either the first turn or a later one.
    const ongoing = b.going && moveID(b.going.move) === id ? b.going : undefined;
    const lasts = ([low, high]: [number, number]) => between([low, high], foes);
    const awake = b.status !== "slp";
    const binds = gen === 1 && fx.binding.includes(id);
    if (id !== "furycutter") memory.run = 0;
    if (binds) for (const j of standingOut(foes)) delete body(foes, j).resting;
    // Damage that's already settled: Wrap repeats itself, and Bide sends back double.
    let settled: number | undefined;
    if (binds && ongoing) {
      ongoing.left!--;
      settled = ongoing.dealt;
    }
    if (id === "bide") {
      if (!ongoing) {
        b.going = { move: name, left: lasts([2, gen < 3 ? 3 : 2]), dealt: 0, target: actor.aim };
        say("starts storing energy", side, i);
        return step;
      }
      if (--ongoing.left! > 0) {
        say("is storing energy", side, i);
        return step;
      }
      delete b.going;
      if (!ongoing.dealt) return stop("unleashes its energy, but had taken no damage");
      say("unleashes its energy", side, i);
      settled = ongoing.dealt * 2;
    }
    if (fx.rampages.includes(id) && gen < 3 && awake) {
      if (!ongoing) b.going = { move: name, left: lasts(gen === 1 ? [2, 3] : [1, 2]), target: actor.aim };
      else if (--ongoing.left! <= 0) {
        // Its last attack still lands.
        delete b.going;
        if (!(gen === 2 && scene.field[side]?.safeguard)) put(side, i, "CONFUSION", { hostile: false });
      }
    }
    if (id === "rage" && gen === 1) {
      b.going = { move: name };
      b.rage ??= 0;
    }
    if (retaliates(scene, side, id)) say("gets double power because a teammate fainted last turn", side, i);
    const doubled = fx.rolling.includes(id) ? (ongoing?.times ?? 0) + (b.marks?.DEFENSE_CURL ? 1 : 0) : id === "furycutter" ? Math.min(4, memory.run ?? 0) : 0;
    const power = id === "rage" && gen === 2 ? (b.rage ?? 0) + 1 : id === "furycutter" && gen > 4 ? Math.min(2 ** doubled, 160 / info.power) : 2 ** doubled;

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
    const sunny = id === "growth" && sunnyFor(side, i);
    const own = stagesOf(name, { ...teams[side][i], model: undefined }, undefined, sunny).self;
    const inward = effect.at === "self" || (!damaging && !!own && !effect.status);
    const all = damaging ? reach : effect.at === "foes" ? "foes" : "one";
    let places: Place[];
    if (inward) places = [];
    else if (answer) {
      places = [{ side: answer.side, slot: slotOf(answer.side, answer.mon) }];
      step.target = answer.mon;
    }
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
      const odds = settled !== undefined ? 100 : chancy(name, i, side, places[0]?.side ?? foes, places[0] ? scene.out[places[0].side][places[0].slot] : null);
      if (odds < 100 && info.kind !== "OHKO") step.accuracy = odds;
      if (info.kind === "OHKO") step.accuracy = 30;
    }
    const recordedCry = id === "chatter" && gen < 6;
    const extra = id === "triattack" ? triAttack(places[0])
      : !damaging || (recordedCry && teams[side][i].species !== "Chatot") ? null : extraOf(id, effect, gen);
    const perTarget = id === "diamondstorm" && gen === 6;
    let odds = 0;
    if (extra && !(abilityOf(side, i) === "Sheer Force" && traits.secondary) &&
        (effect.self || places.some((to) => takesExtra(to, id, info.type, effect)))) {
      const grace = abilityOf(side, i) === "Serene Grace" && !(recordedCry && gen === 4) ? 2 : 1;
      odds = Math.min(100, extra.chance * grace);
      // In a regular handheld battle, enemy stat drops have an extra one-in-four failure check.
      if (gen <= 2 && side === "opponents" && effect.foe) odds *= 0.75;
      // From Gen IV either of Twineedle's two strikes can poison.
      if (id === "twineedle" && gen >= 4) odds += (100 - odds) * odds / 100;
      step.extra = { chance: percent(odds), text: extra.text + (perTarget && size > 1 ? " per target hit" : "") };
      if (extra.choices) step.extra.choices = extra.choices.map(({ result, chance }) => ({ result, chance: percent(chance * grace) }));
    }
    const lucky = (): boolean | TriStatus => {
      if (!odds) return false;
      const chosen = fixed.find(isTriStatus);
      if (chosen) return extra?.choices?.some((c) => c.result === chosen) ? chosen : false;
      if (!works && !chance(odds)) return false;
      if (!extra?.choices) return true;
      return extra.choices[random ? Math.floor(random() * extra.choices.length) : 0].result;
    };

    let landedCount = 0,
      blocked = false,
      touched = false,
      dealtAll = 0;
    if (damaging && fx.breakers.includes(id) && places[0].side === foes) drop(foes, [...screens]);
    for (const to of places) {
      const j = scene.out[to.side][to.slot];
      if (j === null) continue;
      const target = body(to.side, j);
      const theirs = memos[to.side][j];
      if (to.side === foes) target.met = name;
      // A miss clears it, and so does having no effect.
      delete theirs.struck;
      const landed = () => void (to.side === foes && (theirs.struck = { move: name, by: from.slot }));
      const guard = guarding.get(at(to.side, j));
      if (guard && guard !== "endure" && (damaging || effect.protect || (gen < 6 && fx.pushes.includes(id)))) {
        if (["feint", "shadowforce", "phantomforce", "hyperspacefury"].includes(id)) guarding.delete(at(to.side, j));
        else {
          say("is protected", to.side, j);
          blocked = true;
          continue;
        }
      }
      if (target.charging?.hidden && abilityOf(side, i) !== "No Guard") {
        say("is out of reach", to.side, j);
        continue;
      }
      if (settled !== undefined) {
        // Nothing about it is left to chance.
      } else if (fixed.includes("miss") || (info.kind === "OHKO" && !works && !chance(30)) || (random && !result && !chance(chancy(name, i, side, to.side, j)))) {
        say("isn’t hit", to.side, j);
        continue;
      }
      if (!damaging && settled === undefined) {
        if (target.decoy && !effect.piercing) say("is behind its Substitute", to.side, j);
        else {
          trouble(name, side, i, to.side, j);
        }
        landed();
        landedCount++;
        continue;
      }
      if (info.type === "Ground" && target.marks?.MAGNET_RISE && airborne(to.side, j)) {
        say("isn’t affected, thanks to Magnet Rise", to.side, j);
        continue;
      }
      if (info.kind === "OHKO") {
        const safe = multiplier(info.type, [...typesOf(to.side, j)], gen, rules.hack) === 0 || (gen > 4 && abilityOf(to.side, j) === "Sturdy") || teams[to.side][j].level > teams[side][i].level;
        if (safe) say("isn’t affected", to.side, j);
        else {
          const before = target.hp;
          target.hp = 0;
          landedCount++;
          step.strikes.push({ side: to.side, mon: j, min: before, max: before, dealt: before, before, after: 0, hp: target.max, chance: 1, crit: false });
          settle(to.side, j);
        }
        continue;
      }
      const alone = all !== "one" && places.length === 1;
      const forced = traits.willCrit || fixed.includes("crit") || !!scene.field.crit;
      const rate = settled === undefined && random && !result && !forced ? critical(name, side, i) : 0;
      const crit = settled === undefined && (forced || (rate > 0 && chance(rate)));
      const sent = settled !== undefined ? (gen > 1 && multiplier(info.type, [...typesOf(to.side, j)], gen, rules.hack) === 0 ? 0 : settled) : answer && (multiplier(info.type, [...typesOf(to.side, j)], gen, rules.hack) === 0 ? 0 : Math.max(1, Math.floor(answer.dealt * back![0])));
      const override = asked.hits && moveID(asked.calls ?? asked.move ?? "") === id ? asked.hits : undefined;
      const limits = traits.multihit ? moveHits(look(side, i), name, typeof override === "number" ? override : undefined) : undefined;
      let hits = limits?.count;
      if (override === "roll" && limits && canRollHits(limits)) {
        if (random) hits = rollHits(gen, limits.min, random());
        else say(`rolls ${limits.min}–${limits.max} hits in each trial`, side, i);
      }
      // Gen I reuses the first strike. Later games check criticals independently.
      let criticals: boolean[] | undefined;
      if (gen > 1 && hits && hits > 1 && rate > 0 && rate < 100) {
        const checks = Array.from({ length: hits }, (_, n) => n ? chance(rate) : crit);
        if (checks.some(c => c !== crit)) criticals = checks;
      }
      const blow: Blow | null = sent === undefined ? blowOf(from, to, name, { crit, criticals, alone, power, hits }) : { min: sent, max: sent, mean: sent, once: true, odds: [[sent, 1]] };
      if (!blow) {
        say("takes damage that can’t be worked out", to.side, j);
        continue;
      }
      const before = target.hp;
      const seen = look(to.side, j);
      const pierces = (traits.sound && gen > 5) || (abilityOf(side, i) === "Infiltrator" && gen > 5);
      let dealt = amount(blow, to.side, roll);
      touched = true;
      if (!blow.max) {
        if (abilityOf(to.side, j) in fx.absorbers || abilityOf(to.side, j) === "Levitate") theirs.ability = multiplier(info.type, [...typesOf(to.side, j)], gen, rules.hack) !== 0 || theirs.ability;
        const [kind, gain, since = 0] = fx.absorbers[abilityOf(to.side, j)] ?? [];
        if (kind === info.type && gen >= since) {
          if (gain === true) heal(to.side, j, target.max / 4, abilityOf(to.side, j));
          else shift(to.side, j, gain!, false, abilityOf(to.side, j));
        }
        step.strikes.push({ side: to.side, mon: j, min: 0, max: 0, dealt: 0, before, after: before, hp: target.max, chance: 0, crit: false });
        continue;
      }
      landedCount++;
      landed();
      if (hits) step.hits = hits;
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
      step.strikes.push({ side: to.side, mon: j, min: blow.min, max: blow.max, dealt, before, after: target.hp, hp: target.max, chance: ko > 1 - 1e-9 ? 1 : ko, crit: crit || !!criticals });
      if (to.side === foes) wounds.set(at(to.side, j), { side, mon: i, kind: info.kind, dealt });
      if (moveID(target.going?.move ?? "") === "bide") {
        target.going!.dealt! += dealt;
        if (to.side === foes) target.going!.target = from.slot;
      }
      const held = itemOf(to.side, j);
      const factor = multiplier(info.type, [...typesOf(to.side, j)], gen, rules.hack) ?? 1;
      if (fx.shields[held] === info.type && (factor > 1 || info.type === "Normal")) target.spent = true;
      else if (held === "Air Balloon") {
        target.spent = true;
        say("loses its Air Balloon", to.side, j);
      } else if (id === "knockoff" && held && (held === "Eviolite" || !/ite( [XY])?$|^(Blue|Red|Griseous) Orb$/.test(held))) {
        target.spent = true;
        say("loses its " + held, to.side, j);
      }
      if (target.status === "frz" && fx.thawsTarget(id, info.type, gen)) cure(to.side, j, name);
      const fainted = target.hp <= 0;
      const bonded = !!target.marks?.DESTINY_BOND && to.side === foes;
      settle(to.side, j);
      // Touching it can hurt.
      if (traits.contact && b.hp > 0 && !unhurt(side, i) && itemOf(side, i) !== "Protective Pads" && abilityOf(side, i) !== "Long Reach") {
        if (["Rough Skin", "Iron Barbs"].includes(abilityOf(to.side, j))) lose(side, i, fraction(b.max, gen === 3 ? 1 / 16 : 1 / 8), abilityOf(to.side, j));
        const touch = fx.touchy[abilityOf(to.side, j)];
        if (touch && random && !b.status && chance(gen === 3 ? 33.3 : 30)) afflict(side, i, touch, { why: abilityOf(to.side, j) });
        if (held === "Rocky Helmet") lose(side, i, fraction(b.max, 1 / 6), held);
      }
      if (fainted) {
        const stat = fx.trophies[abilityOf(side, i)];
        if (bonded && b.hp > 0) lose(side, i, b.hp, "Destiny Bond");
        if (stat && b.hp > 0) shift(side, i, { [stat]: 1 }, false, abilityOf(side, i));
        if (abilityOf(side, i) === "Beast Boost" && b.hp > 0) {
          const list = teams[side][i].stats.slice(1).map((s, n) => [Number(s.value), (["Atk", "Def", "Spe", "SpA", "SpD"] as const)[n]] as const);
          shift(side, i, { [list.reduce((a, c) => (c[0] > a[0] ? c : a))[1]]: 1 }, false, "Beast Boost");
        }
        continue;
      }
      if (target.rage !== undefined && to.side === foes && dealt > 0) {
        if (gen === 2) {
          target.rage++;
          say("gets angrier", to.side, j);
        } else shift(to.side, j, { Atk: 1 }, false, "Rage");
      }
      const reaction = fx.reactions[abilityOf(to.side, j)]?.(info.type, info.kind, gen);
      if (reaction) shift(to.side, j, reaction, false, abilityOf(to.side, j));
      trouble(name, side, i, to.side, j, !effect.self && lucky());
    }
    const landedAny = landedCount > 0;
    // Whether it goes on from here.
    if (b.hp > 0) {
      const next = (left: number, more = {}) => (b.going = { move: name, left, target: actor.aim, ...more });
      if (fx.rolling.includes(id)) {
        const times = (ongoing?.times ?? 0) + 1;
        if (!landedAny || times > 4) delete b.going;
        else if (awake) next(5 - times, { times });
      }
      // A Ghost takes nothing from Wrap, but is still held.
      if (binds && !ongoing && touched && standingOut(foes).length) next(random ? [1, 2, 1, 2, 1, 2, 3, 4][Math.floor(random() * 8)] : luck === "average" ? 2 : bad(foes) ? 4 : 1, { dealt: dealtAll });
      if (gen > 2 && fx.rampages.includes(id)) {
        if (landedAny && !ongoing && awake) next(lasts([2, 3]));
        else if (!landedAny && ongoing && (gen > 4 || blocked)) delete b.going;
      }
      if (id === "uproar" && landedAny && !ongoing && awake) next(lasts(gen < 5 ? [2, 5] : [3, 3]));
      if (id === "rage" && gen > 1) {
        if (landedAny) b.rage ??= 0;
        else delete b.rage;
      }
      if (id === "furycutter") memory.run = landedAny ? (memory.run ?? 0) + 1 : 0;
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
    if (id === "defensecurl") put(side, i, "DEFENSE_CURL", { hostile: false });
    if (sight?.on === "self" && b.hp > 0) dim(side, i, sight.change, false);
    if (effect.self && b.hp > 0) {
      const checks = perTarget ? landedCount : 1;
      for (let n = 0; n < checks; n++) if (lucky()) shift(side, i, effect.self[1], false);
    }
    if (effect.recharge && b.hp > 0 && !(gen === 1 && step.strikes.some((s) => !s.after))) b.resting = true;
    if (damaging) lay(id, side);
    if (fx.spinners.includes(id) && b.hp > 0) {
      drop(side, [...hazards]);
      delete b.seeded;
      wipe(side, i, "BIND");
    }
    if (fx.spent.includes(id) && b.hp > 0) lose(side, i, b.hp, name);
    // Someone changes places.
    if (fx.pivots.includes(id) && (id !== "teleport" || gen > 7) && b.hp > 0) {
      const next = mind && side === "opponents" && asked.to === undefined ? sends(slotOf(side, i)) : pick(side, asked.to);
      if (next !== undefined) {
        step.pivot = { incoming: next, completed: true };
        const slot = slotOf(side, i);
        const boosts = { ...b.boosts };
        const passed = leave(side, i, false);
        if (id === "batonpass") Object.assign(body(side, next), { boosts }, passed.seeded && { seeded: true }, passed.decoy && { decoy: passed.decoy }, passed.sight && { sight: passed.sight }, passed.marks && { marks: passed.marks });
        enter(side, slot, next);
      }
    }
    // Even a Substitute that breaks took the hit in its owner's place.
    if (fx.pushes.includes(id) && places[0]?.side === foes && (!damaging || step.strikes.length))
      forceSwitch(step, id, places[0].slot, asked.to);
    return step;
  }
  const traitsCrash = (id: string) => gen > 4 && ["highjumpkick", "jumpkick", "axekick", "supercellslam"].includes(id);

  // Status and stat changes a move puts on what it hits.
  function trouble(name: string, side: Who, i: number, on: Who, j: number, lucky: boolean | TriStatus = false) {
    const { effect, damaging, info, id, traits } = factsOf(name);
    if (body(on, j).hp <= 0) return;
    const shielded = damaging && (shieldedFromEffects(on, j) || (abilityOf(side, i) === "Sheer Force" && traits.secondary));
    if (id === "triattack" && lucky && !shielded) {
      if (typeof lucky === "string") afflict(on, j, lucky, { move: id });
      else if (gen === 2 && body(on, j).status === "frz") cure(on, j, name);
    }
    let did = false;
    if (effect.status && !shielded) {
      const [status, percent] = effect.status;
      if (!damaging || percent >= 100 || lucky) {
        const powdered = effect.powder && ((gen > 5 && (typesOf(on, j).includes("Grass") || itemOf(on, j) === "Safety Goggles")) || abilityOf(on, j) === "Overcoat");
        const grounded = id === "thunderwave" && multiplier(info!.type, [...typesOf(on, j)], gen, rules.hack) === 0;
        if (status === "seed") {
          did = !typesOf(on, j).includes("Grass") && !body(on, j).seeded;
          if (did) {
            body(on, j).seeded = true;
            say("is seeded", on, j);
          }
        } else if (scene.field[on]?.safeguard && on !== side) {
          did = true;
          if (!damaging) say("is protected by Safeguard", on, j);
        } else did = !powdered && !grounded && afflict(on, j, status, { move: id });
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
    const leaves = markLeft(id, gen),
      sight = sightOf(id, gen);
    if (leaves && !shielded && (leaves[1] >= 100 || lucky)) put(on, j, leaves[0], { move: name, ...(leaves[0] !== "CONFUSION" && { by: i }) });
    if (sight?.on === "foe" && (!damaging || !shielded) && (sight.chance >= 100 || lucky)) {
      dim(on, j, sight.change, true);
      did = true;
    }
    const [to, mark] = lasting[id] ?? [];
    if (mark && to === "foe") {
      const [mine, other] = [teams[side][i].details?.gender, teams[on][j].details?.gender];
      // Without both genders, it's taken to work.
      const apart = mark !== "ATTRACT" || !((mine && other && mine === other) || [mine, other].includes("Genderless"));
      const took = apart && put(on, j, mark, { ...(["MEAN_LOOK", "ATTRACT"].includes(mark) && { by: i }), ...(mark === "MEAN_LOOK" && { move: name }) });
      if (!took) say(id === "encore" ? "has no move to repeat" : id === "disable" ? "has no move to disable" : "isn’t affected", on, j);
      did = !!markNames[mark] || !took;
    }
    if (id === "curse") {
      const b = body(side, i);
      if (put(on, j, "CURSE")) lose(side, i, Math.max(1, Math.floor(b.max / 2)), name);
      else say("isn’t affected", on, j);
      did = true;
    }
    const swaps = (ability: string) => {
      memos[side][i].ability = memos[on][j].ability = true;
      return !!ability && !["Wonder Guard", "Multitype", "Stance Change", "Schooling", "Disguise", "Illusion"].includes(ability);
    };
    const [hers, his] = [abilityOf(side, i), abilityOf(on, j)];
    const given = { gastroacid: "", worryseed: "Insomnia", simplebeam: "Simple", entrainment: hers }[id];
    if (id === "skillswap" || id === "roleplay" || given !== undefined) {
      const fine = id === "skillswap" ? swaps(hers) && swaps(his) : id === "roleplay" ? swaps(his) : swaps(his) && (id !== "entrainment" || swaps(hers));
      if (!fine) say("isn’t affected", on, j);
      else if (id === "skillswap" || id === "roleplay") {
        body(side, i).ability = his;
        say(`now has ${his}`, side, i);
        if (id === "skillswap") {
          body(on, j).ability = hers;
          say(`now has ${hers}`, on, j);
        }
      } else {
        body(on, j).ability = given;
        say(given ? `now has ${given}` : "loses its ability", on, j);
        if (id === "worryseed" && body(on, j).status === "slp") cure(on, j, given!);
      }
      did = true;
    }
    if (id === "mimic") {
      const learned = body(on, j).last;
      const own = body(side, i).moves ?? teams[side][i].moves;
      if (learned && copyable(learned) && !own.some((m) => moveID(m) === moveID(learned))) {
        body(side, i).moves = own.map((m) => (moveID(m) === "mimic" ? learned : m));
        say(`learns ${learned}`, side, i);
      } else say("fails", side, i);
      did = true;
    }
    if (id === "painsplit") {
      const [b, t] = [body(side, i), body(on, j)];
      const half = Math.floor((b.hp + t.hp) / 2);
      b.hp = Math.min(b.max, half);
      t.hp = Math.min(t.max, half);
      say(`now has ${b.hp} HP`, side, i);
      say(`now has ${t.hp} HP`, on, j);
      did = true;
    }
    if (id === "psychup") {
      const b = body(side, i),
        t = body(on, j);
      b.boosts = { ...t.boosts };
      if (t.sight) b.sight = { ...t.sight };
      else delete b.sight;
      say("copies its foe’s stat stages", side, i);
      did = true;
    }
    if (["haze", "clearsmog"].includes(id)) {
      delete body(on, j).sight;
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
      for (const who of sides) for (const j of standingOut(who)) {
        body(who, j).boosts = {};
        delete body(who, j).sight;
      }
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
    const [on, mark] = lasting[id] ?? [];
    if (on === "side") {
      const part = mark as "safeguard" | "mist" | "luckyChant";
      if (sideOf(side)[part]) return or(false);
      sideOf(side)[part] = true;
      if (gen > 2 || part !== "mist") clocks[side + "." + part] = 5;
      say(`${fx.names[part]} covers ${whose(side)}`);
      return true;
    }
    if (on === "self") {
      const did = put(side, i, mark!, { hostile: false });
      if (did && !markNames[mark!]) say(`uses ${step.name}, which the planner doesn’t play out`, side, i);
      return or(did);
    }
    if (id === "perishsong") {
      let any = false;
      for (const who of sides) for (const j of standingOut(who)) if (abilityOf(who, j) !== "Soundproof" && put(who, j, "PERISH_SONG", { hostile: false })) any = true;
      return or(any);
    }
    if (id === "wish") {
      const slot = slotOf(side, i);
      if (scene.coming.some((c) => c.heals && c.side === side && c.slot === slot)) return or(false);
      // Until Gen V it healed half of whoever got it.
      scene.coming.push({ name: "Wish", side, slot, by: i, left: 2, heals: gen < 5 ? 0.5 : Math.floor(b.max / 2) });
      say("makes a wish", side, i);
      return true;
    }
    if (id === "refresh") {
      if (!b.status || !["brn", "par", "psn", "tox"].includes(b.status)) return or(false);
      cure(side, i, "Refresh");
      return true;
    }
    if (["splash", "celebrate", "holdhands"].includes(id)) {
      say("does nothing with it", side, i);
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
    if (effect.at === "self" && !stagesOf(step.name!, teams[side][i]).self && sightOf(id, gen)?.on !== "self") {
      say(`uses ${step.name}, which the planner doesn’t play out`, side, i);
      return true;
    }
    return false;
  }
  let helped: Who[] = [];

  function endTurn(turn: TurnPlan) {
    const everyone = () => byPace(sides.flatMap((side) => standingOut(side).map((mon) => ({ side, mon }))));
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
    for (const { side, mon: i } of everyone()) {
      const { going } = body(side, i);
      if (going && gen === 1 && fx.binding.includes(moveID(going.move)) && going.left! <= 0) {
        delete body(side, i).going;
        for (const j of standingOut(across(side))) say(`is free of ${going.move}`, across(side), j);
      }
    }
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
    // What was set in motion earlier lands now.
    for (const c of [...scene.coming]) {
      if (--c.left > 0) continue;
      scene.coming.splice(scene.coming.indexOf(c), 1);
      const j = scene.out[c.side][c.slot];
      if (j == null) continue;
      if (c.heals) {
        heal(c.side, j, c.heals < 1 ? body(c.side, j).max * c.heals : c.heals, c.name);
        continue;
      }
      const user = across(c.side);
      let { blow } = c;
      if (!blow) {
        const at = facing(scene.field, user);
        const roll = damageOdds(look(user, c.by), look(c.side, j), c.name, at);
        const hit = hitRange(look(user, c.by), look(c.side, j), c.name, at);
        if (roll && hit) blow = { min: hit.min, max: hit.max, mean: Math.round([...roll.odds].reduce((n, [d, p]) => n + d * p, 0)), odds: [...roll.odds] };
      }
      if (blow?.max) lose(c.side, j, Math.max(1, amount({ ...blow, once: true }, c.side)), c.name);
      else say("isn’t affected by " + c.name, c.side, j);
    }
    for (const { side, mon: i } of everyone()) {
      const b = body(side, i);
      for (const name of ["INGRAIN", "AQUA_RING"]) if (b.marks?.[name]) heal(side, i, fraction(b.max, 1 / 16), markNames[name]);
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
    for (const { side, mon: i } of everyone()) {
      const b = body(side, i);
      const { BIND, NIGHTMARE, CURSE } = b.marks ?? {};
      if (NIGHTMARE && b.status !== "slp") wipe(side, i, "NIGHTMARE");
      else if (NIGHTMARE && !unhurt(side, i)) lose(side, i, fraction(b.max, 1 / 4), "its nightmares");
      if (alive(side, i) && CURSE && !unhurt(side, i)) lose(side, i, fraction(b.max, 1 / 4), "the curse");
      if (alive(side, i) && BIND && BIND.left! > 0 && !unhurt(side, i)) lose(side, i, fraction(b.max, gen > 5 ? 1 / 8 : 1 / 16), BIND.move!);
      if (gen > 2 && alive(side, i) && b.going && (b.going.move === "Uproar" || fx.rampages.includes(moveID(b.going.move)))) {
        const noisy = b.going.move === "Uproar";
        if (noisy)
          for (const s of sides)
            for (const j of standingOut(s))
              if (body(s, j).status === "slp" && loud(s, j)) {
                delete body(s, j).status;
                delete body(s, j).clock;
                say("wakes up in the uproar", s, j);
              }
        if (--b.going.left! <= 0) {
          delete b.going;
          if (noisy) say("calms down", side, i);
          else put(side, i, "CONFUSION", { hostile: false });
        }
      }
      for (const [name, mark] of Object.entries(b.marks ?? {})) {
        if (!alive(side, i)) break;
        if (name === "CONFUSION" || mark.left === undefined || --mark.left > 0) continue;
        wipe(side, i, name);
        if (name === "PERISH_SONG") lose(side, i, b.hp, "Perish Song");
        else if (name === "YAWN") afflict(side, i, "slp", { why: "Yawn" });
        else if (markNames[name]) say(name === "BIND" ? "is free of " + mark.move : `is over ${markNames[name] === "Taunted" ? "the taunt" : name === "DISABLE" ? "its disabled move" : markNames[name]}`, side, i);
      }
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
      if (came.some((c) => c.side === "opponents")) acted = 0;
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
  const copy = () => (trial || finalOnly ? scene : structuredClone(scene));
  fight.over = winner();
  const horizon = trial ? Math.max(plan.turns.length, plan.finishBy ?? 0) : plan.turns.length;
  for (let n = 0; n < horizon; n++) {
    if (fight.over) break;
    const turn = plan.turns[n] ?? {};
    if (n === plan.observed) random = trial;
    now = n;
    const before = copy();
    guarding = new Map();
    lured = {};
    flinched = new Set();
    wounds.clear();
    helped = [];
    const present = new Set(sides.flatMap((side) => standingOut(side).map((i) => at(side, i))));
    const actorsFor = (side: Who) => {
      const taken: number[] = [];
      return standingOut(side).map((i) => actorFor(side, i, turn, taken));
    };
    // In Gen I a trainer picks a move once you've switched or used an item. In Gen II it picks one
    // before that, but only then thinks about doing something else.
    let waits = gen === 1 ? 1 : mind?.gen;
    queue = waits === 1 ? actorsFor("party") : sides.flatMap(actorsFor);
    // Choosing anything else ends Rage before the turn begins.
    const calm = () => {
      if (gen > 1) for (const q of queue) if (!(q.phase === 2 && q.move && moveID(q.move) === "rage")) delete body(q.side, q.mon).rage;
    };
    if (!waits) calm();
    const steps: Step[] = [];
    while (queue.length || waits) {
      if (waits && !queue.some((q) => q.side === "party" && q.phase < 2)) {
        if (waits === 1) queue.push(...actorsFor("opponents"));
        else for (const q of queue) if (q.side === "opponents") reconsider(q);
        waits = undefined;
        calm();
        continue;
      }
      // Since Gen VIII, a change of Speed counts at once.
      if (gen > 7) for (const q of queue) if (body(q.side, q.mon).hp > 0) q.pace = speed(look(q.side, q.mon), scene.field, scene.field[q.side]) ?? 0;
      const turned = scene.field.trickRoom ? -1 : 1;
      queue.sort((a, b) => rank(a) - rank(b) || b.priority - a.priority || (rank(a) === 2 ? turned : 1) * (b.pace - a.pace) || b.tie - a.tie);
      const next = queue.shift()!;
      if (gen === 1 && next.side === "opponents" && body("opponents", next.mon).hp > 0 && slotOf("opponents", next.mon) >= 0) {
        reconsider(next);
        // One that was held still when moves were picked doesn’t get as far as this counts.
        if (next.phase === 2 && (!next.caught || ["slp", "frz"].includes(body("opponents", next.mon).status ?? ""))) acted++;
      }
      const step = act(next);
      if (step) steps.push(step);
      // Nobody's left to act on.
      if (winner()) {
        queue = [];
        waits = undefined;
      }
    }
    arrived = new Set(sides.flatMap((side) => standingOut(side).map((i) => at(side, i)).filter((k) => !present.has(k))));
    notes = [];
    const end = notes;
    if (!winner()) endTurn(turn);
    if (faints) scene.faintedLastTurn = faints;
    else if (scene.faintedLastTurn) delete scene.faintedLastTurn;
    faints = undefined;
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
