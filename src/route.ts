import { awardAt, choose, completes, guideLog, journeyFor, progress, type Entry, type Fork, type Journey } from "./journey.ts";
import type { Run } from "./run.ts";

export type Chapter = { title: string; badges: string[]; from: number; to: number };
export type Stop = {
  // Fights that replace each other share one stop.
  steps: string[];
  chapter: number;
  optional: boolean;
  // Which fork this stop is on, and which of its paths. A stop between tracks has no path.
  fork?: number;
  path?: number;
};
export type Route = {
  chapters: Chapter[];
  stops: Stop[];
  forks: (Fork & { from: number; to: number })[];
};
const list = (names: string[]) =>
  names.length < 3 ? names.join(" and ") : names.slice(0, -1).join(", ") + " and " + names.at(-1);

const cache = new WeakMap<Journey, Route>();
// The journey as a graph: chapters that end at a badge, and the forks and side trips within them.
export function routeOf(journey: Journey): Route {
  let route = cache.get(journey);
  if (!route) cache.set(journey, (route = build(journey)));
  return route;
}
function build(journey: Journey): Route {
  const forks = journey.forks.map((fork) => {
    const all = fork.paths.flat();
    return { ...fork, from: Math.min(...all), to: Math.max(...all) };
  });
  const stops: Stop[] = journey.groups.map((steps, i) => {
    const fork = forks.findIndex((f) => i >= f.from && i <= f.to);
    const path = fork < 0 ? -1 : forks[fork].paths.findIndex((p) => p.includes(i));
    return {
      steps,
      chapter: 0,
      optional: journey.optional.has(i),
      ...(fork >= 0 && { fork }),
      ...(path >= 0 && { path }),
    };
  });
  // A chapter ends with its badge, or with the last fight of the league. One that would end
  // inside a fork runs to where the paths meet again.
  const chapters: Chapter[] = [];
  const goals = journey.bosses.map((boss) => {
    const group = journey.groupOf.get(boss)!;
    const at = journey.groups.indexOf(group);
    const open = forks.find((f) => f.kind !== "tracks" && at >= f.from && at <= f.to);
    return { name: boss.split(" · ")[0], step: boss, badge: awardAt(journey, boss), to: open?.to ?? at };
  });
  // Fights right after each other, such as an Elite Four, close one chapter together. Where
  // stories run side by side or a game has many bosses, goals come so often that short chapters join the next.
  const crowded = forks.some((f) => f.kind === "tracks") || goals.length > 18;
  const repeated = (name: string) => goals.filter((g) => g.name === name).length > 1;
  const badged = goals.some((g) => g.badge);
  let from = 0;
  for (let i = 0; i < goals.length; ) {
    const found = [goals[i++]];
    let to = found[0].to;
    const joins = (next: (typeof goals)[number]) =>
      next.to <= to ||
      (!next.badge && !found.at(-1)!.badge && next.to === to + 1) ||
      (crowded && to - from < 5 && found.length < 3);
    while (i < goals.length && joins(goals[i])) {
      to = Math.max(to, goals[i].to);
      found.push(goals[i++]);
    }
    const names = [...new Set(found.map((g) => (g.badge || !repeated(g.name) ? g.name : g.step)))];
    const badges = found.flatMap((g) => g.badge ?? []);
    const title =
      names.length < 4 ? list(names) : badged && !badges.length ? "Pokémon League" : names.length + (badges.length === names.length ? " badges" : " fights");
    chapters.push({ title, badges, from, to });
    from = to + 1;
  }
  if (from < stops.length) chapters.push({ title: goals.length ? "Postgame" : "Encounters", badges: [], from, to: stops.length - 1 });
  chapters.forEach((c, i) => {
    for (let n = c.from; n <= c.to; n++) stops[n].chapter = i;
  });
  return { chapters, stops, forks };
}

// What happened at each stop of a run, by position in the route.
export function travelled(run: Run) {
  const journey = journeyFor(run);
  const log = guideLog(journey, run.journal ?? []);
  const { starter } = progress(journey, log);
  const entries = new Map<string, Entry[]>();
  for (const e of log) {
    const found = entries.get(e.step);
    if (found) found.push(e);
    else entries.set(e.step, [e]);
  }
  return routeOf(journey).stops.map(({ steps }) => {
    const here = steps.flatMap((step) => entries.get(step) ?? []);
    const finished = here.find(completes);
    return {
      // The alternative this run met, or is about to.
      step: finished?.step ?? choose(steps, log, starter),
      done: !!finished,
      skipped: !finished && here.some((e) => e.kind === "skip"),
      result: finished?.kind,
      caught: finished?.kind === "catch" ? finished.id : undefined,
      losses: here.filter((e) => e.kind === "loss" && !e.opponent).length,
      deaths: here.reduce((sum, e) => sum + (e.deaths?.length ?? 0), 0),
      notes: here.filter((e) => e.note).length,
    };
  });
}
export type Travelled = ReturnType<typeof travelled>;
