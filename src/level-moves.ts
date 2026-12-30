import data from "../data/generated/learnsets.json" with { type: "json" };
import red from "../data/games/red/battle-data.json" with { type: "json" };
import { definitionDex } from "./definition-dex.ts";
import { versionGroups } from "./compatibility.ts";
import { games, type GameChoice } from "./games.ts";
import { hackData } from "./hacks.ts";
import { moveName } from "./move-catalog.ts";
import { searchKey } from "./utils/pokemon.ts";

const groups: Record<number, Record<string, number>> = data.groups;
const moves: Record<number, (string | number)[]> = data.moves;
const original = new Map(Object.entries(red.species).map(([name, row]) => [searchKey(name), row.learn]));

export type LevelMove = { level: number; move: string };

function schedule(name: string, level: number, gen: number, group: number, fallback?: number) {
  const key = searchKey(name);
  const index = groups[group]?.[key] ?? (fallback && groups[fallback]?.[key]);
  const set = typeof index === "number" ? data.sets[index] : [];
  const rows: LevelMove[] = [];
  for (let i = 0; i < set.length && set[i] <= level; i += 2)
    rows.push({ level: set[i], move: moveName(String(moves[set[i + 1]][0]), gen) });
  return rows;
}

function recent(rows: LevelMove[], rolling = false) {
  const result: string[] = [];
  for (const { move } of rows) {
    if (!result.includes(move)) result.push(move);
    if (rolling && result.length > 4) result.shift();
  }
  return result.slice(-4);
}

export function levelUpMoves(name: string, level: number, gen: number, group: number, fallback?: number) {
  return recent(schedule(name, level, gen, group, fallback));
}

function originalSchedule(name: string, level: number) {
  const rows: LevelMove[] = [];
  for (const [at, move] of original.get(searchKey(name)) ?? []) {
    if (Number(at) > level) break;
    rows.push({ level: Number(at), move: moveName(String(move), 1) });
  }
  return rows;
}

export function originalMoves(name: string, level: number) {
  return recent(originalSchedule(name, level), true);
}

// These choices can become saved data. Never borrow the calculator's fallback generation.
export function levelSchedule(
  { game, customGame }: GameChoice, species: string, level: number, form?: string, gender?: string,
): LevelMove[] {
  if (customGame) {
    const dex = definitionDex({ game, customGame });
    if (!dex) return [];
    const row = dex.row(species, form);
    if (row?.levelMoves) return row.levelMoves.filter((m) => m.level <= level);
    const base = levelSchedule({ game }, species, level, form, gender);
    return row?.moves ? base.filter((m) => row.moves!.includes(m.move)) : base;
  }
  const hack = hackData(game);
  if (hack) return hack.levelSchedule(species, level, form);
  const group = versionGroups[game];
  if (group === 1) return form ? [] : originalSchedule(species, level);
  const key = searchKey(species);
  if (!form && game === "legends-arceus" && key === "basculin") form = "White-Striped";
  if (!form && key === "deoxys") {
    if (game === "emerald") form = "Speed";
    if (game === "firered") form = "Attack";
    if (game === "leafgreen") form = "Defense";
  }
  if (!form && gender === "Female" && groups[group]?.[key + "female"] !== undefined) form = "Female";
  return schedule(key + searchKey(form ?? ""), level, games[game].gen, group);
}

export function catchMoves(choice: GameChoice, species: string, level: number, form?: string, gender?: string) {
  return recent(levelSchedule(choice, species, level, form, gender), versionGroups[choice.game] === 1);
}
