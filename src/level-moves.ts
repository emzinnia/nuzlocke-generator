import data from "../data/generated/learnsets.json" with { type: "json" };
import red from "../data/games/red/battle-data.json" with { type: "json" };
import { versionGroups } from "./compatibility.ts";
import { games, type GameChoice } from "./games.ts";
import { hackData } from "./hacks.ts";
import { moveName } from "./move-catalog.ts";
import { searchKey } from "./utils/pokemon.ts";

const groups: Record<number, Record<string, number>> = data.groups;
const moves: Record<number, (string | number)[]> = data.moves;
const original = new Map(Object.entries(red.species).map(([name, row]) => [searchKey(name), row.learn]));

export function levelUpMoves(name: string, level: number, gen: number, group: number, fallback?: number) {
  const key = searchKey(name);
  const index = groups[group]?.[key] ?? (fallback && groups[fallback]?.[key]);
  const set = typeof index === "number" ? data.sets[index] : [];
  const result: string[] = [];
  for (let i = 0; i < set.length && set[i] <= level; i += 2) {
    const move = moveName(String(moves[set[i + 1]][0]), gen);
    if (!result.includes(move)) result.push(move);
  }
  return result.slice(-4);
}

export function originalMoves(name: string, level: number) {
  const result: string[] = [];
  for (const [at, move] of original.get(searchKey(name)) ?? []) {
    if (Number(at) > level) break;
    const label = moveName(String(move), 1);
    if (!result.includes(label)) result.push(label);
    if (result.length > 4) result.shift();
  }
  return result;
}

// A catch becomes saved data. Never borrow the calculator's fallback generation.
export function catchMoves(
  { game, customGame }: GameChoice, species: string, level: number, form?: string, gender?: string,
) {
  if (customGame) return [];
  const hack = hackData(game);
  if (hack) return hack.levelMoves(species, level, form);
  const group = versionGroups[game];
  if (group === 1) return form ? [] : originalMoves(species, level);
  const key = searchKey(species);
  if (!form && game === "legends-arceus" && key === "basculin") form = "White-Striped";
  if (!form && key === "deoxys") {
    if (game === "emerald") form = "Speed";
    if (game === "firered") form = "Attack";
    if (game === "leafgreen") form = "Defense";
  }
  if (!form && gender === "Female" && groups[group]?.[key + "female"] !== undefined) form = "Female";
  return levelUpMoves(key + searchKey(form ?? ""), level, games[game].gen, group);
}
