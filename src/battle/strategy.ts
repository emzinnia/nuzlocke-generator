import { ApiError, object } from "../api-input.ts";
import { moveID } from "../move-catalog.ts";
import { moveHits, moveInfo, moveReach, type Combatant } from "../red/battle.ts";
import type { Rules } from "../rulesets.ts";
import type { Mind } from "./ai.ts";
import type { FieldState } from "./conditions.ts";
import { bag, broad, opening, pivots, unplayable } from "./effects.ts";
import {
  bench, choices, keyOf, playFight, seeded,
  type Act, type Body, type FightPlan, type Scene, type TurnPlan,
} from "./fight.ts";
import { longest, readFightPlan } from "./fight-plan.ts";
import { canRollHits } from "./generations.ts";
import type { Who } from "./turn.ts";

export type StrategyTeams = Record<Who, Combatant[]>;
type Context = { mind?: Mind; rules?: Rules };
type Inventory = Record<string, number>;
export type SearchOptions = {
  leads?: string[];
  ai: boolean;
  bag: Inventory;
  maxTurns: number;
  tries: number;
  after?: FightPlan;
};
export type StrategyProgress = {
  stage: "search" | "screen" | "compare";
  done: number;
  total: number;
};
export type Strategy = {
  plan: FightPlan;
  // All rates refer to the same set of trials through a common turn limit.
  deathless: number;
  won: number;
  lost: number;
  unfinished: number;
  faints: number[];
  expectedDeaths: number;
  meanTurns: number;
};
export type SearchResult = {
  options: SearchOptions;
  bagItems: string[];
  explored: number;
  simulations: number;
  strategies: Strategy[];
};

export function bagItems(gen: number, rules?: Rules) {
  return rules?.enabled.includes("items") ? [] : Object.keys(bag(gen));
}

function searchOptions(input: unknown, teams: StrategyTeams, field: FieldState, { mind, rules }: Context): SearchOptions {
  object(input, ["leads", "ai", "bag", "maxTurns", "tries", "after"]);
  const { ai = !!mind, maxTurns = 16, tries = 250, bag: supplied = {} } = input;
  if (typeof ai !== "boolean") throw new ApiError("Expected a boolean for ai.", 422);
  if (ai && !mind) throw new ApiError("Game AI is unavailable for this opponent.", 422);
  if (typeof maxTurns !== "number" || !Number.isInteger(maxTurns) || maxTurns < 1 || maxTurns > 30)
    throw new ApiError("Choose a whole number of turns from 1 to 30.", 422);
  if (typeof tries !== "number" || !Number.isInteger(tries) || tries < 1 || tries > 500)
    throw new ApiError("Choose a whole number of trials from 1 to 500.", 422);
  if (!teams.party.length || !teams.opponents.length) throw new ApiError("Add Pokémon to both teams to search for a strategy.", 422);
  const allowed = bagItems(teams.party[0].rules.gen, rules);
  object(supplied, Object.keys(Object(supplied)));
  const items: Inventory = {};
  for (const [item, count] of Object.entries(supplied)) {
    if (!allowed.length) throw new ApiError("Your rules prohibit bag items in battle.", 422);
    if (!allowed.includes(item)) throw new ApiError("Unknown battle item for this generation.", 422);
    if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > 999)
      throw new ApiError("Enter a whole quantity from 1 to 999 for each bag item.", 422);
    items[item] = count;
  }
  const keys = teams.party.map((_, i) => keyOf(teams, "party", i));
  let after: FightPlan | undefined;
  if (input.after !== undefined) {
    if (input.leads !== undefined) throw new ApiError("Use the leads from the played turns.", 422);
    object(input.after, ["leads", "turns"]);
    after = readFightPlan(input.after, { party: keys, opponents: teams.opponents.length, rules: teams.party[0].rules });
    if (after.leads?.opponents || after.leads?.party?.length !== Math.min(teams.party.length, field.double ? 2 : 1) ||
        !after.turns.length || after.turns.length >= longest)
      throw new ApiError("Supply your leads and the turns already played, leaving at least one turn to plan.", 422);
  }
  const leads = after?.leads?.party ?? input.leads;
  if (leads !== undefined && (!Array.isArray(leads) || !leads.length ||
      leads.length > (field.double ? 2 : 1) || new Set(leads).size !== leads.length || leads.some(k => !keys.includes(k))))
    throw new ApiError("Select distinct leads from the current party.", 422);
  for (const m of [...teams.party, ...teams.opponents]) {
    if (m.details?.egg) throw new ApiError("Eggs can’t battle. Choose a hatched Pokémon.", 422);
    if (!m.stats.every(s => Number(s.value) > 0) || (m.rules.gen > 1 && !m.model))
      throw new ApiError("Check the species and stats for " + m.species + " before searching.", 422);
    if (!m.moves.some(move => usable(m, move)))
      throw new ApiError("Enter a supported move for " + m.species + " in Matchups before searching.", 422);
  }
  return {
    ...(leads && !after && { leads: [...leads] }), ai, bag: items, tries,
    maxTurns: Math.min(maxTurns, longest - (after?.turns.length ?? 0)), ...(after && { after }),
  };
}

function spend(items: Inventory, turn: TurnPlan) {
  const next = { ...items };
  for (const { item } of Object.values(turn.party ?? {})) {
    if (!item) continue;
    if (!Object.hasOwn(next, item) || next[item] <= 0) throw new ApiError("The played turns use more items than you supplied.", 422);
    next[item]--;
  }
  return next;
}

function usable(m: Combatant, move: string) {
  return !unplayable.includes(moveID(move)) && !!moveInfo(move, m.rules);
}

// The planner accepts hypothetical moves and lucky outcomes. The search only
// considers choices the player actually has, and never pins a roll or a crit.
function actions(teams: StrategyTeams, scene: Scene, i: number, items: Inventory) {
  const m = teams.party[i];
  const menu = choices(teams, scene, "party", i);
  const acts: Act[] = [];
  const toKey = (j: number) => keyOf(teams, "party", j);
  const targets = scene.out.opponents.filter(j => j !== null);
  if (!menu.caught) {
    for (const move of new Set(menu.moves)) {
      const id = moveID(move);
      if (!usable(m, move) || (opening.includes(id) && scene.party[i].turns > 0)) continue;
      const hits = moveHits(m, move);
      const roll = hits && canRollHits(hits) && !m.standing?.hits?.[id];
      const aim = targets.length > 1 && !menu.held && !broad(move) && moveReach(move, m.rules).reach === "one";
      const pivot = pivots.includes(id) && menu.bench.length > 0;
      for (const target of aim ? targets : [undefined]) {
        const act: Act = { move, ...(roll && { hits: "roll" }), ...(target !== undefined && { target: String(target) }) };
        if (pivot) for (const j of menu.bench) acts.push({ ...act, to: toKey(j) });
        else acts.push(act);
      }
    }
  }
  if (!menu.held) {
    const effects = bag(m.rules.gen);
    const b = scene.party[i];
    for (const [item, left] of Object.entries(items)) {
      if (!left) continue;
      const { heals, cures, raises, gives } = effects[item];
      if ((heals && b.hp < b.max) || (cures && b.status) || (raises && (b.boosts[raises] ?? 0) < 6) ||
          (gives && (gives === "mist" ? !scene.field.party?.mist : !b.marks?.[gives])))
        acts.push({ item });
    }
    for (const j of menu.switches) acts.push({ switch: toKey(j) });
  }
  // During recharge, binding and similar forced turns, let playFight resolve it.
  if (!acts.length) acts.push({});
  return acts;
}

// Spread a limited budget over the full list instead of only the first
// Pokémon's first move. A double turn cannot send the same reserve in twice.
function turnsFor(teams: StrategyTeams, scene: Scene, items: Inventory, limit: number) {
  const actors = scene.out.party.filter(i => i !== null);
  if (!actors.length) return [];
  const [a, b] = actors;
  const left = actions(teams, scene, a, items);
  const right = actors.length > 1 ? actions(teams, scene, b, items) : [{}];
  const count = left.length * right.length;
  const result: TurnPlan[] = [];
  const picked = new Set<number>();
  const add = (index: number) => {
    if (picked.has(index) || result.length >= limit) return;
    picked.add(index);
    const first = left[Math.floor(index / right.length)], second = right[index % right.length];
    const reserve = first.switch ?? first.to;
    if (reserve && reserve === (second.switch ?? second.to)) return;
    if (first.item && first.item === second.item && items[first.item] < 2) return;
    const party = { [keyOf(teams, "party", a)]: first };
    if (actors.length > 1) party[keyOf(teams, "party", b)] = second;
    result.push({ party });
  };
  if (count <= limit) {
    for (let n = 0; n < count; n++) add(n);
  } else {
    // Include each move with the other battler's first move, then sample pairs.
    for (let n = 0; n < Math.max(left.length, right.length) && result.length < limit / 2; n++) {
      if (n < left.length) add(n * right.length);
      if (n < right.length) add(n);
    }
    const pick = seeded(count);
    for (let n = 0; n < limit * 4 && result.length < limit; n++) add(Math.floor(pick() * count));
  }
  return result;
}

function leadsFor(teams: StrategyTeams, field: FieldState, fixed: string[] = []) {
  const keys = teams.party.map((_, i) => keyOf(teams, "party", i));
  if (!field.double || keys.length === 1 || fixed.length === 2) return fixed.length ? [fixed] : keys.map(k => [k]);
  if (fixed.length) return keys.filter(k => k !== fixed[0]).map(k => [...fixed, k]);
  // Pairs are unordered. Distribute very large custom parties over the budget.
  const pairs = keys.flatMap((a, i) => keys.slice(i + 1).map(b => [a, b]));
  return pairs.length <= 30 ? pairs : Array.from({ length: 30 }, (_, i) => [keys[i % keys.length], keys[(i + 1 + Math.floor(i / keys.length)) % keys.length]]);
}

type Line = {
  plan: FightPlan;
  scene: Scene;
  opening: string;
  score: number;
  items: Inventory;
  spent: number;
};

// Only a heuristic for pruning, never a probability. Reward taking a foe out,
// useful setup and preserving HP. Avoid a healthy but endless switch loop.
function strength(team: Body[]) {
  let score = 0;
  for (const b of team) {
    if (!b.hp) continue;
    score += 45 + 55 * b.hp / b.max;
    if (b.status) score -= b.status === "slp" || b.status === "frz" ? 22 : 10;
    score += Object.values(b.boosts).reduce((sum, value) => sum + value * 6, 0);
    if (b.decoy) score += 8;
    if (b.seeded) score -= 9;
  }
  return score;
}

function position(scene: Scene) {
  const deaths = scene.party.filter(b => !b.hp).length;
  const screens = (side: Who) => Number(!!scene.field[side]?.reflect) + Number(!!scene.field[side]?.lightScreen);
  return strength(scene.party) * 0.7 - strength(scene.opponents)
    + 9 * (screens("party") - screens("opponents"))
    - deaths * 110;
}

const compare = (a: Line, b: Line) => b.score - a.score;

// Retain different openings while leaving room for alternate follow-ups.
// Ties are stable so the same inputs give the same shortlist.
function diverse(lines: Line[], count: number) {
  const ranked = lines.sort(compare);
  const chosen = new Set<Line>();
  const seen = new Set<string>();
  for (const line of ranked) {
    if (chosen.size >= Math.ceil(count / 2)) break;
    if (!seen.has(line.opening)) chosen.add(line);
    seen.add(line.opening);
  }
  for (const line of ranked) {
    if (chosen.size >= count) break;
    chosen.add(line);
  }
  return [...chosen].sort(compare);
}

// The planner also accepts hypothetical moves. An observed turn must use
// actors and moves that were actually present, just like the search.
function validateTurn(teams: StrategyTeams, scene: Scene, turn: TurnPlan) {
  for (const side of ["party", "opponents"] as const) {
    const out = scene.out[side].filter(i => i !== null);
    const actors = out.map(i => keyOf(teams, side, i));
    if (side === "party" && actors.some(k => !Object.hasOwn(turn.party ?? {}, k)))
      throw new ApiError("Include the action for each active party member.", 422);
    for (const [k, act] of Object.entries(turn[side] ?? {})) {
      const i = out[actors.indexOf(k)];
      if (i === undefined) throw new ApiError("Only active Pokémon can act in an observed turn.", 422);
      const menu = choices(teams, scene, side, i);
      if ((act.move !== undefined && !menu.moves.some(m => m === act.move)) ||
          (act.switch && (menu.held || !menu.switches.some(j => keyOf(teams, side, j) === act.switch))) ||
          (act.item && (menu.held || !Object.hasOwn(bag(teams[side][i].rules.gen), act.item))))
        throw new ApiError("An observed action is unavailable to this Pokémon.", 422);
    }
  }
}

// The first pass explores legal turn sequences using the planner’s average
// preview. Keep several promising branches, then compare with random trials.
function* explore(teams: StrategyTeams, field: FieldState, options: SearchOptions, mind?: Mind) {
  const { maxTurns, ai, after } = options;
  // A one-turn KO that sometimes misses should have the same chance to
  // finish the fight as a plan that expects to take several turns.
  const finishBy = maxTurns + (after?.turns.length ?? 0);
  const desk = bench();
  const width = 8, budget = 120;
  let explored = 0;
  let active: Line[] = [];
  const endings: Line[] = [];
  let firstClean = Infinity;
  if (after) {
    const plan = { ...after, ai, finishBy, observed: after.turns.length };
    const played = playFight(teams, field, plan, { desk, mind });
    let items = options.bag;
    for (const [n, turn] of played.turns.entries()) {
      items = spend(items, plan.turns[n]);
      validateTurn(teams, turn.before, plan.turns[n]);
    }
    if (played.over) {
      const outcome = { party: "You win", opponents: "Your party faints", nobody: "Both teams faint" }[played.over];
      throw new ApiError(outcome + " on turn " + played.turns.length + " with that change. No more turns to plan.", 422);
    }
    active.push({ plan, scene: played.turns.at(-1)!.after, opening: "", score: 0, items, spent: 0 });
  } else for (const party of leadsFor(teams, field, options.leads)) {
    const plan: FightPlan = { leads: { party }, ai, finishBy, turns: [] };
    const first = playFight(teams, field, { ...plan, turns: [{}] }, { desk, mind });
    const scene = first.turns[0]?.before;
    if (scene) active.push({ plan, scene, opening: "", score: 0, items: options.bag, spent: 0 });
    yield { stage: "search", done: 0, total: maxTurns } as const;
  }
  const openings = active.slice(0, 6);
  for (let n = 1; n <= Math.min(maxTurns, firstClean + 2) && active.length; n++) {
    const next: Line[] = [];
    const limit = Math.max(6, Math.floor(budget / active.length));
    for (const line of active) {
      const turns = turnsFor(teams, line.scene, line.items, limit);
      const cap = turns.length + Math.max(3, Math.floor(limit / 2));
      for (const turn of turns) {
        const plan = { ...line.plan, turns: [...line.plan.turns, turn] };
        const played = playFight(teams, field, plan, { desk, mind, finalOnly: true });
        const scene = played.turns.at(-1)!.after;
        // After a KO the player chooses the replacement without losing a
        // turn. Also try surviving reserves other than the default first one.
        if (!played.over && !turn.next && scene.party.some((b, i) => !b.hp && line.scene.party[i].hp > 0)) {
          for (const [i, b] of scene.party.entries()) {
            if (turns.length >= cap) break;
            if (b.hp && !scene.out.party.includes(i)) turns.push({ ...turn, next: { party: [keyOf(teams, "party", i)] } });
          }
        }
        const opening = line.opening || JSON.stringify([plan.leads, turn.party]);
        const clean = scene.party.every(b => b.hp > 0);
        if (clean && played.over === "party") firstClean = Math.min(firstClean, n);
        const finish = played.over === "party" ? (clean ? 2000 : 1000) : 0;
        const spent = line.spent + Object.values(turn.party!).filter(a => a.item).length;
        const score = finish + position(scene) - n * (finish ? 16 : 2) - spent;
        const child = { plan, scene, opening, score, items: spend(line.items, turn), spent };
        if (played.over || n === maxTurns || n === firstClean + 2) endings.push(child);
        else next.push(child);
        explored++;
        yield { stage: "search", done: n - 1, total: maxTurns } as const;
      }
    }
    active = diverse(next, width);
  }
  // Pruning can stop a slower plan while both teams are still fighting.
  // Include the follow-up attacks in the plan we test, display and save.
  function finish(line: Line): Line {
    if (line.plan.turns.length >= finishBy || !line.scene.party.some(b => b.hp) || !line.scene.opponents.some(b => b.hp))
      return line;
    const suffix = Array.from({ length: finishBy - line.plan.turns.length }, (): TurnPlan => ({}));
    const auto = { ...line.plan, turns: [...line.plan.turns, ...suffix] };
    const played = playFight(teams, field, auto, { desk, mind });
    const turns = [...line.plan.turns];
    for (const turn of played.turns.slice(turns.length)) {
      const party: Record<string, Act> = {};
      for (const [slot, i] of turn.before.out.party.entries()) {
        if (i === null) continue;
        const step = turn.steps.find(s => s.side === "party" && s.mon === i);
        const next = step?.pivot?.completed ? step.pivot.incoming : turn.after.out.party[slot];
        // Convert the automatic attack to a normal editable action. If
        // none took place (e.g. recharge), leave that slot automatic.
        const attack = step?.kind === "move" && actions(teams, turn.before, i, {}).find(a =>
          a.move === step.name && (!a.target || a.target === String(step.target)) &&
          (!a.to || (next != null && a.to === keyOf(teams, "party", next))));
        party[keyOf(teams, "party", i)] = attack || {};
      }
      turns.push({ party });
      explored++;
    }
    const plan = { ...line.plan, turns };
    return { ...line, plan, scene: played.turns.at(-1)!.after };
  }

  const lines = diverse(endings, 16);
  for (const [i, line] of lines.entries()) {
    lines[i] = finish(line);
    if (lines[i] !== line) yield { stage: "search", done: maxTurns - 1, total: maxTurns } as const;
  }
  // Preserving HP can favor repeated switches or Protect until time runs
  // out. When no clean finish emerged, also test direct attacks from each
  // opening (up to six). Give them the same trials and win criteria.
  if (!Number.isFinite(firstClean) && maxTurns > 2) {
    const known = new Set(lines.map(l => JSON.stringify(l.plan)));
    const direct: Line[] = [];
    for (const line of openings) {
      const attack = finish(line);
      const key = JSON.stringify(attack.plan);
      if (!known.has(key)) direct.push(attack);
      known.add(key);
      yield { stage: "search", done: maxTurns - 1, total: maxTurns } as const;
    }
    lines.splice(16 - direct.length, direct.length, ...direct);
  }
  return { explored, lines, desk };
}

type Rated = { line: Line; stats: Strategy };
function* trials(teams: StrategyTeams, field: FieldState, lines: Line[], desk: ReturnType<typeof bench>,
    mind: Mind | undefined, count: number, stage: "screen" | "compare") {
  const results: Rated[] = [];
  let done = 0;
  for (const line of lines) {
    // Common seeds across candidates. Ranking on fresh trials avoids reporting
    // the same small sample that got a candidate onto the shortlist.
    const random = seeded(stage === "screen" ? 3871 : 1);
    let won = 0, lost = 0, deathless = 0, length = 0;
    const deaths = teams.party.map(() => 0);
    for (let n = 0; n < count; n++) {
      const fight = playFight(teams, field, line.plan, { random, desk, mind });
      const after = fight.turns.at(-1)?.after;
      length += fight.turns.length;
      if (fight.over === "party") {
        won++;
        if (after && after.party.every(b => b.hp > 0)) deathless++;
      } else if (fight.over) lost++;
      after?.party.forEach((b, i) => { if (!b.hp) deaths[i]++; });
      done++;
      if (done % 4 === 0 || n + 1 === count) yield { stage, done, total: count * lines.length };
    }
    const faints = deaths.map(n => n / count);
    results.push({ line, stats: {
      plan: line.plan,
      deathless: deathless / count, won: won / count, lost: lost / count, unfinished: (count - won - lost) / count,
      meanTurns: length / count, faints, expectedDeaths: faints.reduce((sum, rate) => sum + rate, 0),
    } });
  }
  return results;
}

function rank({ stats: a, line: first }: Rated, { stats: b, line: second }: Rated) {
  return b.deathless - a.deathless || b.won - a.won || a.expectedDeaths - b.expectedDeaths
    || a.lost - b.lost || first.spent - second.spent
    || (b.won && a.meanTurns - b.meanTurns) || (b.won && a.plan.turns.length - b.plan.turns.length) || compare(first, second);
}

export function* searchStrategies(teams: StrategyTeams, field: FieldState, input: unknown, context: Context = {}):
    Generator<StrategyProgress, SearchResult> {
  const options = searchOptions(input, teams, field, context);
  const mind = options.ai ? context.mind : undefined;
  const { lines, explored, desk } = yield* explore(teams, field, options, mind);
  if (!lines.length) throw new ApiError("No playable strategy found. Check the teams and starting HP.", 422);
  const sample = Math.min(24, options.tries);
  const candidates = yield* trials(teams, field, lines, desk, mind, sample, "screen");
  candidates.sort(rank);
  const shortlist = candidates.slice(0, 5).map(c => c.line);
  const checked = yield* trials(teams, field, shortlist, desk, mind, options.tries, "compare");
  const strategies = checked.sort(rank).slice(0, 3).map(c => c.stats);
  return { options, bagItems: bagItems(teams.party[0].rules.gen, context.rules), explored,
    simulations: lines.length * sample + shortlist.length * options.tries, strategies };
}

// Yield between short batches in the editor and on the HTTP server. Each
// request owns its search and can stop without touching the user's plans.
export async function runSearch(search: ReturnType<typeof searchStrategies>, progress?: (p: StrategyProgress) => void,
    signal?: AbortSignal) {
  for (;;) {
    signal?.throwIfAborted();
    const until = performance.now() + 10;
    let step = search.next();
    while (!step.done && performance.now() < until) step = search.next();
    if (step.done) return step.value;
    progress?.(step.value);
    await new Promise(resolve => setTimeout(resolve, 0));
  }
}
