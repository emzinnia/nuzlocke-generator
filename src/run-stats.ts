import { bench } from "./bench.ts";
import { rosterGen } from "./games.ts";
import { deathFor, type Member, type Run } from "./run.ts";
import { memberTypes } from "./search.ts";
import { rosterGroups } from "./spreadsheet.ts";
import { customStats } from "./trainer.ts";

const average = (list: Member[]) =>
  list.length ? Math.round(list.reduce((sum, m) => sum + m.level, 0) / list.length) : null;
function ranked(names: string[]) {
  const counts = new Map<string, { name: string; count: number }>();
  for (const name of names) {
    // "Brock's Onix" and "brock’s onix " are the same cause.
    const key = name.trim().replaceAll("’", "'").toLowerCase();
    const found = counts.get(key);
    if (found) found.count++;
    else counts.set(key, { name: name.trim(), count: 1 });
  }
  return [...counts.values()].sort((a, b) => b.count - a.count);
}
// The run in numbers. Pokémon hidden from the image aren't counted.
export function runStats(run: Run) {
  const visible = run.members.filter((m) => !m.details?.hidden);
  const gen = rosterGen(run);
  const fallen = new Set(bench(run).fallen.map((m) => m.id));
  const cap = Number(run.trainer?.levelCap) || null;
  return {
    average: average(visible),
    levels: rosterGroups(run)
      .map(({ id, name, members }) => ({ id, name, members: members.filter((m) => !m.details?.hidden) }))
      .filter(({ members }) => members.length)
      .map(({ id, name, members }) => ({ id, name, count: members.length, average: average(members)! })),
    cap,
    over: cap === null ? [] : visible.filter((m) => m.level > cap && !fallen.has(m.id)).map(({ id, name, level }) => ({ id, name, level })),
    causes: ranked(run.members.flatMap((m) => deathFor(run, m.id)?.causes?.[m.id] ?? [])),
    types: ranked(visible.flatMap((m) => memberTypes(run, m, gen))),
    shiny: visible.filter((m) => m.details?.shiny).length,
    custom: customStats(run.trainer),
  };
}
