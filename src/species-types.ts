import changes from "../data/generated/type-changes.json" with { type: "json" };
import { searchKey } from "./utils/pokemon.ts";
import species from "../data/core/species.json" with { type: "json" };

type Entry = {
  types: string[];
  formTypes?: Record<string, string[]>;
};
const reference: Record<string, Entry> = species;
const history: Record<string, Record<number, string[]>> = changes;

// Defaults only. Explicit types and the "None" override stay with the Pokémon.
export function speciesTypes(name: string, gen: number, form?: string) {
  if (!Object.hasOwn(reference, name)) return [];
  const entry = reference[name];
  const id = searchKey(name) + searchKey(form ?? "");
  if (Object.hasOwn(history, id)) {
    const types = history[id];
    for (let g = gen; g >= 1; g--) if (types[g]) return types[g];
    return Object.values(types)[0];
  }
  if (form && entry.formTypes && Object.hasOwn(entry.formTypes, form))
    return [...new Set(entry.formTypes[form])];
  if (form) return speciesTypes(name, gen);
  return [...new Set(entry.types)];
}
