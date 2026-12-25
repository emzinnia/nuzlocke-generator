import data from "../../data/generated/sets.json" with { type: "json" };
import type { Game } from "../games.ts";

// What a trainer's Pokémon knows and holds: [moves, ability, held item, battle forme].
type Row = [moves: string[], ability?: string, item?: string, forme?: string];
const texts: Partial<Record<Game, string>> = data;
const parsed = new Map<Game, Record<string, Row[] | Record<string, Row[]>>>();

// Parallel to the party teamAt() returns for the same fight.
export function setsAt(game: Game, step: string, choice?: string) {
  let fights = parsed.get(game);
  if (!fights) parsed.set(game, (fights = JSON.parse(texts[game] ?? "{}")));
  const fight = Object.hasOwn(fights!, step) ? fights![step] : [];
  const rows = Array.isArray(fight)
    ? fight
    : choice && Object.hasOwn(fight, choice)
      ? fight[choice]
      : Object.values(fight)[0];
  return rows.map(([moves, ability, item, forme]) => ({
    moves,
    ability: ability || undefined,
    item: item || undefined,
    forme: forme || undefined,
  }));
}
