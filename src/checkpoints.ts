import { games, type Game } from "./games.ts";
import { awardName, isGuided, journeyFor, progress } from "./journey.ts";
import type { Run } from "./run.ts";
import type { Trainer } from "./trainer.ts";
import { cut, searchKey } from "./utils/pokemon.ts";

// Badges come from won fights. A run's own list, one on each line as "[x] Name | icon", adds
// checkpoints to them, and a line with a badge's name says whether it was earned instead.
// Badges come first, in the game's order, unless the list names every one. Then it sets the
// order of everything, and "[-] Name" holds a badge's place without saying whether it was earned.
export type Line = { name: string; earned: boolean; icon?: string; place?: true };
export type Checkpoint = Omit<Line, "place"> & {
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
  if (region === "Talrega") {
    const i = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth"].indexOf(badge.split(" ")[0]);
    return ["grassium-z", "groundium-z", "firium-z", "waterium-z", "ghostium-z", "icium-z", "fairium-z", "darkinium-z"][i] ?? defaultIcon;
  }
  if (region === "Galar" && name === "fairy") name = "galar-fairy";
  if (region === "Paldea") name = "paldea/" + name;
  return name + (badge.endsWith(" Z") ? "" : "-badge");
}
export function readCheckpoints(trainer?: Trainer): Line[] {
  const seen = new Set<string>();
  return (trainer?.checkpoints ?? "").split("\n").flatMap((line) => {
    const [, mark = "", rest = line] = line.match(/^\s*\[([ x-]?)\]\s*(.*)$/i) ?? [];
    const at = rest.lastIndexOf("|");
    const icon = at < 0 ? "" : rest.slice(at + 1).trim();
    const name = cut((iconName.test(icon) ? rest.slice(0, at) : rest).trim(), maxCheckpoint);
    const key = searchKey(name);
    if (!key || seen.has(key)) return [];
    seen.add(key);
    return [{ name, earned: mark.toLowerCase() === "x", ...(iconName.test(icon) && { icon }), ...(mark === "-" && { place: true as const }) }];
  });
}
export const writeCheckpoints = (lines: Line[]) =>
  lines.map(({ name, earned, icon, place }) => `[${place ? "-" : earned ? "x" : " "}] ${name}${icon ? " | " + icon : ""}`).join("\n");

const same = (a: string, b: string) => searchKey(a) === searchKey(b);
export function checkpointsFor(run: Run): Checkpoint[] {
  const own = readCheckpoints(run.trainer);
  const awards = isGuided(run) ? progress(journeyFor(run.game), run.journal ?? []).awards : [];
  const badges = awards.map(({ step, badge, earned }): Checkpoint => {
    const name = awardName(badge);
    const line = own.find((l) => !l.place && same(l.name, name));
    return { name, step, badge, earned: line?.earned ?? earned, custom: false, corrected: !!line && line.earned !== earned };
  });
  const isBadge = (l: Line) => badges.some((b) => same(b.name, l.name));
  const custom = ({ name, earned, icon }: Line): Checkpoint => ({ name, earned, ...(icon && { icon }), custom: true, corrected: false });
  if (!badges.every((b) => own.some((l) => same(l.name, b.name))))
    return [...badges, ...own.filter((l) => !l.place && !isBadge(l)).map(custom)];
  return own.flatMap((l) => badges.find((b) => same(b.name, l.name)) ?? (l.place ? [] : custom(l)));
}

// Drops the lines that only hold a place when the order doesn't need them.
export function tidyPlaces(lines: Line[], badges: string[]): Line[] {
  const isBadge = (l: Line) => badges.some((name) => same(name, l.name));
  const first = lines.findIndex((l) => !l.place && !isBadge(l));
  const listed = lines.filter(isBadge);
  const moved = (first >= 0 && lines.slice(first).some(isBadge)) || listed.some((l, i) => !same(l.name, badges[i]));
  const needed = moved && listed.length === badges.length;
  return needed ? lines : lines.filter((l) => !l.place);
}
// Every checkpoint as a line, in the order shown.
function linesFor(run: Run): Line[] {
  const own = readCheckpoints(run.trainer);
  return checkpointsFor(run).map(({ name, earned, icon, custom }) =>
    custom ? { name, earned, ...(icon && { icon }) } : (own.find((l) => !l.place && same(l.name, name)) ?? { name, earned: false, place: true }),
  );
}
const write = (run: Run, lines: Line[]) =>
  writeCheckpoints(tidyPlaces(lines, isGuided(run) ? Object.values(journeyFor(run.game).badges).map(awardName) : []));

// The run's list with one checkpoint changed, or without it when there's nothing to change it to.
export function withCheckpoint(run: Run, name: string, change?: Partial<Line>): string {
  const lines = linesFor(run);
  const at = lines.findIndex((l) => same(l.name, name));
  const known = checkpointsFor(run)[at];
  if (known && !known.custom) {
    // A badge needs its own mark only while it differs from the timeline.
    const natural = known.corrected ? !known.earned : known.earned;
    lines[at] = change?.earned !== undefined && change.earned !== natural ? { name: known.name, earned: change.earned } : { name: known.name, earned: false, place: true };
  } else if (!change) {
    if (at >= 0) lines.splice(at, 1);
  } else if (at >= 0) lines[at] = { ...lines[at], ...change };
  else lines.push({ name, earned: false, ...change });
  return write(run, lines);
}
// The run's list with one checkpoint moved to a place among all of them.
export function moveCheckpoint(run: Run, name: string, to: number): string {
  const lines = linesFor(run);
  const at = checkpointsFor(run).findIndex((c) => same(c.name, name));
  if (at >= 0) lines.splice(Math.max(0, Math.min(to, lines.length - 1)), 0, ...lines.splice(at, 1));
  return write(run, lines);
}
