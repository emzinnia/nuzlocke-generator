import { games, type Game } from "./games.ts";
import { awardName, isGuided, journeyFor, progress } from "./journey.ts";
import type { Run } from "./run.ts";
import type { Trainer } from "./trainer.ts";
import { searchKey } from "./utils/pokemon.ts";

// Badges come from won fights. A run's own list, one on each line as "[x] Name | icon", adds
// checkpoints to them, and a line with a badge's name says whether it was earned instead.
export type Line = { name: string; earned: boolean; icon?: string };
export type Checkpoint = Line & {
  // The fight that awards it.
  step?: string;
  badge?: string;
  custom: boolean;
  // Set by hand, against what the timeline says.
  corrected: boolean;
};
export const maxCheckpoint = 60;
export const defaultIcon = "champion-ribbon";
const iconName = /^[a-z0-9][a-z0-9_-]*(\/[a-z0-9_-]+)?$/i;

// The name of a badge's picture. The original generator uses the same ones.
export function awardArt(game: Game, badge: string) {
  let name = badge.toLowerCase().replace(" ", "-");
  // The archive's file names differ here.
  if (name === "fightinium-z") name = "fightium-z";
  const { region } = games[game];
  if (region === "Galar" && name === "fairy") name = "galar-fairy";
  if (region === "Paldea") name = "paldea/" + name;
  return name + (badge.endsWith(" Z") ? "" : "-badge");
}
export function readCheckpoints(trainer?: Trainer): Line[] {
  const seen = new Set<string>();
  return (trainer?.checkpoints ?? "").split("\n").flatMap((line) => {
    const [, mark = "", rest = line] = line.match(/^\s*\[([ x]?)\]\s*(.*)$/i) ?? [];
    const at = rest.lastIndexOf("|");
    const icon = at < 0 ? "" : rest.slice(at + 1).trim();
    const name = (iconName.test(icon) ? rest.slice(0, at) : rest).trim().slice(0, maxCheckpoint);
    const key = searchKey(name);
    if (!key || seen.has(key)) return [];
    seen.add(key);
    return [{ name, earned: mark.toLowerCase() === "x", ...(iconName.test(icon) && { icon }) }];
  });
}
export const writeCheckpoints = (lines: Line[]) =>
  lines.map(({ name, earned, icon }) => `[${earned ? "x" : " "}] ${name}${icon ? " | " + icon : ""}`).join("\n");

const same = (a: string, b: string) => searchKey(a) === searchKey(b);
export function checkpointsFor(run: Run): Checkpoint[] {
  const own = readCheckpoints(run.trainer);
  const awards = isGuided(run) ? progress(journeyFor(run.game), run.journal ?? []).awards : [];
  const badges = awards.map(({ step, badge, earned }): Checkpoint => {
    const name = awardName(badge);
    const line = own.find((l) => same(l.name, name));
    return { name, step, badge, earned: line?.earned ?? earned, custom: false, corrected: !!line && line.earned !== earned };
  });
  return [...badges, ...own.filter((l) => !badges.some((b) => same(b.name, l.name))).map((l) => ({ ...l, custom: true, corrected: false }))];
}

// The run's list with one checkpoint changed, or without it when there's nothing to change it to.
export function withCheckpoint(run: Run, name: string, change?: Partial<Line>): string {
  const lines = readCheckpoints(run.trainer);
  const at = lines.findIndex((l) => same(l.name, name));
  const known = checkpointsFor(run).find((c) => same(c.name, name));
  if (known && !known.custom) {
    // A badge needs a line only while it differs from the timeline.
    const natural = known.corrected ? !known.earned : known.earned;
    const line = change?.earned !== undefined && change.earned !== natural ? [{ name: known.name, earned: change.earned }] : [];
    lines.splice(at < 0 ? lines.length : at, at < 0 ? 0 : 1, ...line);
  } else if (!change) {
    if (at >= 0) lines.splice(at, 1);
  } else if (at >= 0) lines[at] = { ...lines[at], ...change };
  else lines.push({ name, earned: false, ...change });
  return writeCheckpoints(lines);
}
