import species from "../data/core/pokemon.json" with { type: "json" };
import { searchKey } from "./utils/pokemon.ts";

const numbers = new Map(species.map((name, index) => [searchKey(name), index + 1]));

// The catalog is in National Dex order. Never use an old save's editable number.
export function dexNumber(name: string) {
  const number = numbers.get(searchKey(name));
  return number ? "#" + String(number).padStart(3, "0") : "";
}
