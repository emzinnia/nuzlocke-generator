import { ApiError, object } from "../api-input.ts";
import { gameProfile, previewGameProfile } from "../game-profiles/profile.ts";
import { gameName } from "../games.ts";
import { isGuided, journeyFor } from "../journey.ts";
import { wonGame } from "../next-game.ts";
import type { Run } from "../run.ts";
import { searchKey } from "../utils/pokemon.ts";
import { runReport } from "./history.ts";

// The edition matters: badge order, trainers and even the finish line can differ.
// A save, a copy and a second attempt can all have identical titles. Only the
// owner decides which IDs are separate attempts.
function sameGame(a: Run, b: Run) {
  if (a.game !== b.game || !!a.customGame !== !!b.customGame) return false;
  if (!a.customGame || !b.customGame) return true;
  const left = a.customGame, right = b.customGame;
  return left.gen === right.gen && left.name.toLowerCase() === right.name.toLowerCase() &&
    JSON.stringify(left.definition) === JSON.stringify(right.definition);
}
export function otherAttempts(run: Run, library: Iterable<Run>) {
  return [...library].filter((r) => !r.deleted && r.id !== run.id && sameGame(run, r));
}

function retry(run: Run) {
  try {
    // Use the same allowlist as shared profiles. A cap set halfway through an
    // attempt must not override the first boss's cap in the new run.
    const profile = gameProfile(run);
    delete profile.levelCap;
    const { create } = previewGameProfile(profile);
    const starters = isGuided(run) ? [...journeyFor(run).starters] : [];
    return { create, starters };
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    return { error: e.message };
  }
}

export function compareAttempts(run: Run, library: Iterable<Run>, input: unknown) {
  object(input, ["others"]);
  const { others = [] } = input;
  if (run.deleted) throw new ApiError("Restore this run before comparing attempts.", 409);
  if (!Array.isArray(others) || others.some((id) => typeof id !== "string" || !id || id === run.id) ||
    new Set(others).size !== others.length) throw new ApiError("Choose each additional attempt once.", 422);
  const runs = new Map([...library].map((r) => [r.id, r]));
  const chosen = [run, ...others.map((id) => {
    const other = runs.get(id);
    if (!other || other.deleted) throw new ApiError("Attempt not found.", 404);
    if (!sameGame(run, other)) throw new ApiError("Choose attempts of the same game and edition.", 422);
    return other;
  })];
  const causes = new Map<string, { name: string; count: number }>();
  const opponents = new Map<string, { name: string; step: string; extra: boolean; wipes: number; deaths: number; runs: number }>();
  const totals = { attempts: chosen.length, finishes: 0, deaths: 0, wipes: 0, caught: 0 };
  const attempts = chosen.map((r) => {
    const { badges, next, encounters, fights, memorial, deaths, checkpoints } = runReport(r);
    const finished = wonGame(r);
    if (finished) totals.finishes++;
    totals.caught += encounters.caught;
    totals.deaths += deaths;
    totals.wipes += fights.wipes;
    for (const { cause } of memorial) {
      if (!cause) continue;
      const key = cause.trim().toLowerCase().replaceAll("’", "'");
      const row = causes.get(key) ?? { name: cause.trim(), count: 0 };
      row.count++;
      causes.set(key, row);
    }
    for (const { name, step, extra, deaths, wipes } of fights.opponents) {
      if (!deaths && !wipes) continue;
      const key = JSON.stringify([step, extra ? searchKey(name) : null]);
      const row = opponents.get(key) ?? { step, name, extra, wipes: 0, deaths: 0, runs: 0 };
      row.wipes += wipes;
      row.deaths += deaths;
      row.runs++;
      opponents.set(key, row);
    }
    return {
      id: r.id, title: r.title, badges, finished, next: next.boss, deaths, wins: fights.wins, wipes: fights.wipes,
      best: fights.best, caught: encounters.caught, checkpoints: { earned: checkpoints.filter((c) => c.earned).length, total: checkpoints.length },
    };
  });
  const best = (value: (a: typeof attempts[number]) => number) => {
    const high = attempts.reduce((max, a) => Math.max(max, value(a)), 0);
    return { value: high, runs: high ? attempts.filter((a) => value(a) === high).map((a) => a.id) : [] };
  };
  const records = {
    badges: best((a) => a.badges.earned), streak: best((a) => a.best), wins: best((a) => a.wins),
  };
  const count = (n: number, word: string) => n + " " + word + (n === 1 ? "" : "s");
  const summary = [
    gameName(run), count(totals.attempts, "attempt"), totals.finishes + " completed", count(totals.wipes, "wipe"),
    count(totals.deaths, "death"), "Longest deathless streak · " + count(records.streak.value, "win"),
  ].join(" · ");
  return {
    game: gameName(run), attempts, totals, records, summary, retry: retry(run),
    choices: otherAttempts(run, runs.values()).map((r) => {
      const first = r.journal?.find((e) => e.kind === "catch" && e.step === "Starter");
      const starter = first && r.members.some((m) => m.id === first.id && !m.details?.hidden) ? first.species : undefined;
      return { id: r.id, title: r.title, ...(starter && { starter }) };
    }),
    causes: [...causes.values()].sort((a, b) => b.count - a.count),
    opponents: [...opponents.values()].sort((a, b) => b.wipes - a.wipes || b.deaths - a.deaths),
  };
}
export type AttemptReport = ReturnType<typeof compareAttempts>;
