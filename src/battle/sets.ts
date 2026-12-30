import data from "../../data/generated/sets.json" with { type: "json" };
import { baseGame, definitionOf, type Game, type GameInput } from "../games.ts";

// What a trainer's Pokémon knows and holds, plus nature, IVs and EVs where known. A spread
// is one number for all six stats, or six in the order HP, Atk, Def, Spe, SpA, SpD.
type Spread = number | string;
type Row = [
  moves: string[],
  ability?: string,
  item?: string,
  forme?: string,
  nature?: string,
  ivs?: Spread,
  evs?: Spread,
  statLevel?: number,
];
const spread = (value: Spread | undefined) =>
  value === undefined || value === ""
    ? undefined
    : typeof value === "number"
      ? Array<number>(6).fill(value)
      : value.split("/").map(Number);
const texts: Partial<Record<Game, string>> = data;
const parsed = new Map<Game, Record<string, Row[] | Record<string, Row[]>>>();

// Parallel to the party teamAt() returns for the same fight.
export function setsAt(input: GameInput, step: string, choice?: string) {
  const def = definitionOf(input);
  if (def) {
    const fight = def.steps.find((s) => "trainer" in s && s.trainer === step);
    if (!fight || !("team" in fight)) return [];
    return fight.team.map(({ moves, item, ability, nature, ivs, evs }) => ({
      moves: moves ?? [], ability, item, nature, ivs, evs, forme: undefined, statLevel: undefined,
    }));
  }
  const game = baseGame(input);
  let fights = parsed.get(game);
  if (!fights) parsed.set(game, (fights = JSON.parse(texts[game] ?? "{}")));
  const fight = Object.hasOwn(fights!, step) ? fights![step] : [];
  const rows = Array.isArray(fight)
    ? fight
    : choice && Object.hasOwn(fight, choice)
      ? fight[choice]
      : Object.values(fight)[0];
  return rows.map(([moves, ability, item, forme, nature, ivs, evs, statLevel]) => ({
    moves,
    ability: ability || undefined,
    item: item || undefined,
    forme: forme || undefined,
    nature: nature || undefined,
    ivs: spread(ivs),
    evs: spread(evs),
    statLevel,
  }));
}
