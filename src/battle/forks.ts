import type { Mind } from "./ai.ts";
import { oddsOf, playFight, type Fight, type FightPlan, type Odds, type TurnPlan } from "./fight.ts";

// A plan can split into forks. Each carries on from the plan's last turn, with turns of its own and
// maybe forks of its own. A way through is which fork to take at each split.
export type Branch = { turns: TurnPlan[]; forks?: Branch[] };
export type Way = number[];
export const mostEndings = 12;

// The branches a way passes through, the plan itself first. It takes the first fork where it doesn't say.
export function branchesOf(plan: Branch, way: Way): Branch[] {
  const list = [plan];
  for (let at: Branch = plan; at.forks?.length; ) list.push((at = at.forks[way[list.length - 1] ?? 0] ?? at.forks[0]));
  return list;
}
// The same way, spelled out to the end.
export const wholeWay = (plan: Branch, way: Way): Way => {
  const list = branchesOf(plan, way);
  return list.slice(1).map((b, i) => list[i].forks!.indexOf(b));
};
// One way through as a plan without forks.
export function lineOf(plan: FightPlan, way: Way): FightPlan {
  const { forks: _, ...rest } = plan;
  return { ...rest, turns: branchesOf(plan, way).flatMap((b) => b.turns) };
}
export function endings({ forks }: Branch): Way[] {
  return forks?.length ? forks.flatMap((b, i) => endings(b).map((way) => [i, ...way])) : [[]];
}
// Where the nth turn along a way is kept.
export function turnAt(plan: Branch, way: Way, n: number) {
  const list = branchesOf(plan, way);
  let at = n;
  for (const [depth, branch] of list.entries()) {
    if (at < branch.turns.length) return { branch, at, depth };
    at -= branch.turns.length;
  }
  throw new RangeError("No such turn.");
}

// These change the plan they're given, and answer with the way to look at next.
export function fork(plan: Branch, way: Way, n: number): Way {
  const whole = wholeWay(plan, way);
  const { branch, at, depth } = turnAt(plan, whole, n);
  const twin: Branch = { turns: [structuredClone(branch.turns[at])] };
  // The first turn after a split only needs another fork beside it.
  if (!at && depth) {
    const { forks } = branchesOf(plan, whole)[depth - 1];
    forks!.push(twin);
    return [...whole.slice(0, depth - 1), forks!.length - 1];
  }
  const rest: Branch = { turns: branch.turns.splice(at), ...(branch.forks && { forks: branch.forks }) };
  branch.forks = [rest, twin];
  return [...whole.slice(0, depth), 1];
}
// A split with one fork left isn't one.
function join(branch: Branch) {
  if (branch.forks?.length !== 1) return;
  const [only] = branch.forks;
  branch.turns.push(...only.turns);
  if (only.forks) branch.forks = only.forks;
  else delete branch.forks;
}
// Take out the fork chosen at the given split.
export function removeFork(plan: Branch, way: Way, split: number): Way {
  const whole = wholeWay(plan, way);
  const parent = branchesOf(plan, whole)[split];
  parent.forks!.splice(whole[split], 1);
  const kept = whole.slice(0, split);
  if (parent.forks!.length > 1) return [...kept, Math.max(0, whole[split] - 1)];
  join(parent);
  return kept;
}
export function removeTurn(plan: Branch, way: Way, n: number): Way {
  const whole = wholeWay(plan, way);
  const { branch, at, depth } = turnAt(plan, whole, n);
  if (branch.turns.length > 1 || !depth) {
    branch.turns.splice(at, 1);
    return whole;
  }
  if (!branch.forks) return removeFork(plan, whole, depth - 1);
  // Nothing is left before its own split, so its forks join the ones around it.
  const { forks } = branchesOf(plan, whole)[depth - 1];
  const place = whole[depth - 1];
  forks!.splice(place, 1, ...branch.forks);
  return [...whole.slice(0, depth - 1), place + whole[depth], ...whole.slice(depth + 1)];
}
export function addTurn(plan: Branch, way: Way): Way {
  branchesOf(plan, way).at(-1)!.turns.push({});
  return way;
}
// Drop everything from the nth turn on, forks included.
export function cutFrom(plan: Branch, way: Way, n: number): Way {
  const whole = wholeWay(plan, way);
  const { branch, at, depth } = turnAt(plan, whole, n);
  // Nothing before a split sets its forks apart, so none of them is reached.
  const last = !at && depth ? branchesOf(plan, whole)[depth - 1] : branch;
  if (last === branch) branch.turns.length = at;
  delete last.forks;
  return whole.slice(0, last === branch ? depth : depth - 1);
}

// Every fork played, each with only the turns that are its own.
export type Forked = { turns: Fight["turns"]; over: Fight["over"]; odds?: Odds; forks?: Forked[] };
export function playForks(teams: Parameters<typeof playFight>[0], field: Parameters<typeof playFight>[1], plan: FightPlan, tries = 0, mind?: Mind): Forked & Pick<Fight, "start"> {
  let start: Fight["start"] = [];
  const play = (branch: Branch, before: TurnPlan[]): Forked => {
    const line: FightPlan = { ...plan, forks: undefined, turns: [...before, ...branch.turns] };
    const fight = playFight(teams, field, line, { mind });
    if (branch === plan) start = fight.start;
    return {
      turns: fight.turns.slice(before.length),
      over: fight.over,
      ...(tries && { odds: oddsOf(teams, field, line, tries, mind) }),
      ...(branch.forks && { forks: branch.forks.map((b) => play(b, line.turns)) }),
    };
  };
  const played = play(plan, []);
  return { start, ...played };
}
