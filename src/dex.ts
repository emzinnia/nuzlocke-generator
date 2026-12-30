import national from "../data/core/pokemon.json" with { type: "json" };
import { searchKey } from "./utils/pokemon.ts";
import { definitionDex } from "./definition-dex.ts";
import { baseGame, type Game, type GameInput } from "./games.ts";
import { hackData } from "./hacks.ts";

const numbers = new Map(national.map((name, index) => [searchKey(name), index + 1]));

// Leave unnumbered species blank. A local number must never select another
// Pokémon's National Dex artwork, nor overwrite the user's saved fields.
export function dexIndex(name: string, game?: GameInput, form?: string) {
  const custom = definitionDex(game);
  const dex = custom?.numbers ?? (game && hackData(baseGame(game))?.dex);
  const id = searchKey(name);
  if (!dex) return numbers.get(id);
  return (form ? dex.get(id + searchKey(form)) : undefined) ?? dex.get(id) ?? (custom && numbers.get(id));
}
export function dexNumber(name: string, game?: GameInput, form?: string) {
  const number = dexIndex(name, game, form);
  return number ? "#" + String(number).padStart(3, "0") : "";
}

// The selected game supplies the known names. Strict mode limits editing,
// while free editing adds the other species in the shared catalog.
const lists = new Map<Game, string[]>();
export function rosterNames(input: GameInput, schema?: { species: string[] }) {
  if (schema) return schema.species;
  const dex = definitionDex(input);
  if (dex) return [...new Set([...dex.names, ...national])];
  const game = baseGame(input);
  const hack = hackData(game);
  if (!hack) return national;
  let list = lists.get(game);
  if (!list) {
    list = [...new Set(hack.dex ? [...hack.names, ...national] : [...national, ...hack.names])];
    lists.set(game, list);
  }
  return list;
}
