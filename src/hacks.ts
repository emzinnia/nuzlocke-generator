import data from "../data/generated/hacks.json" with { type: "json" };
import { hackOf, type Game, type Hack } from "./games.ts";
import { speciesTypes } from "./species-types.ts";
import { moveChoices, moveID, moveType } from "./move-catalog.ts";
import type { Details } from "./profile.ts";
import { searchKey } from "./utils/pokemon.ts";

// What a ROM hack changes about its Pokémon and moves. A form is listed as "Vulpix (Alolan)".
type Row = [levels: string, moves: string, abilities: string[], types?: string[]];
type Source = {
  moves: string[];
  // Type, PP and accuracy of each move, in the same order. An accuracy of zero never misses.
  details: [type: string, pp: number, accuracy: number][];
  items: string[];
  species: Record<string, Row>;
};
const texts: Record<Hack["id"], string> = data;
function load(id: Hack["id"]) {
  const { moves, details, items, species }: Source = JSON.parse(texts[id]);
  const rows = new Map(Object.entries(species).map(([key, row]) => [searchKey(key), row]));
  const byMove = new Map(moves.map((name, i) => [moveID(name), details[i]]));
  const numbers = (text: string) => (text ? text.split(" ").map(Number) : []);
  const find = (name: string, form?: string) =>
    (form && rows.get(searchKey(name) + searchKey(form))) || rows.get(searchKey(name));
  return {
    items,
    moves: moves.map((value, i) => ({ value, hint: details[i][0] })),
    // Every move each Pokémon can have, with those from earlier stages.
    learnsets: () =>
      new Map(
        Object.entries(species).map(([key, [, gaps]]) => {
          let at = 0;
          return [key, numbers(gaps).map((gap) => moves[(at += gap)])];
        }),
      ),
    abilities: () => new Map(Object.entries(species).map(([key, row]) => [key, row[2]])),
    types: (name: string, form?: string) => find(name, form)?.[3],
    move: (name: string) => byMove.get(moveID(name)),
    levelMoves(name: string, level: number, form?: string) {
      const list = numbers(find(name, form)?.[0] ?? "");
      const result: string[] = [];
      for (let i = 0; i < list.length && list[i] <= level; i += 2) {
        const move = moves[list[i + 1]];
        if (!result.includes(move)) result.push(move);
      }
      return result.slice(-4);
    },
  };
}
const loaded = new Map<Hack["id"], ReturnType<typeof load>>();
export function hackData(game: Game) {
  const id = hackOf(game)?.id;
  if (!id) return;
  let found = loaded.get(id);
  if (!found) loaded.set(id, (found = load(id)));
  return found;
}
// Usual types for a Pokémon in this game, before any the player entered.
export const typesIn = (game: Game, name: string, gen: number, form?: Details["form"]) =>
  hackData(game)?.types(name, form) ?? speciesTypes(name, gen, form);
// A move's type in this game, and every move to suggest for it.
export const moveTypeIn = (game: Game, name: string, gen: number) =>
  hackData(game)?.move(name)?.[0] ?? moveType(name, gen, game === "legends-za" && gen === 9);
export const movesIn = (game: Game, gen: number) =>
  hackData(game)?.moves ?? moveChoices(gen, game === "legends-za" && gen === 9);
