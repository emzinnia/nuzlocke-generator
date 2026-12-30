import type { Game } from "./games.ts";
import { hackData } from "./hacks.ts";
import evolutions from "../data/core/evolutions.json" with { type: "json" };

// Fill missing lines in the archived table without changing the source snapshot.
export const nextSpecies: Record<string, string[]> = {
  ...evolutions,
  Bonsly: ["Sudowoodo"],
  Poipole: ["Naganadel"],
  Poltchageist: ["Sinistcha"],
};

export function evolutionOptions(species: string, game?: Game) {
  const local = game && hackData(game)?.evolutions;
  if (local) return local(species).map(([name]) => name);
  return Object.hasOwn(nextSpecies, species) ? nextSpecies[species] : [];
}

// Species that only one regional form evolves into.
const regional: Record<string, string> = {
  Perrserker: "Galarian",
  "Sirfetch'd": "Galarian",
  "Mr. Rime": "Galarian",
  Cursola: "Galarian",
  Runerigus: "Galarian",
  Obstagoon: "Galarian",
  Overqwil: "Hisuian",
  Sneasler: "Hisuian",
  Clodsire: "Paldean",
};
// With a form entered, only what that form becomes. Without one, every option stays, because
// nobody has said which it is.
export function evolutionsOf(options: string[], form?: string) {
  if (!form) return options;
  const own = options.filter((name) => regional[name] && form.startsWith(regional[name]));
  return own.length ? own : options.filter((name) => !regional[name]);
}

// The first stage of each evolution family, so a dupes clause can match
// Gloom to an Oddish already caught. Branches like Eevee's share one root.
const previous = new Map<string, string>();
for (const [from, next] of Object.entries(nextSpecies))
  for (const to of next) if (!previous.has(to)) previous.set(to, from);
// Follow only the line leading to this species, excluding sibling branches.
export function evolutionLine(species: string, game?: Game) {
  const parents = (game && hackData(game)?.parents) ?? previous;
  const line = new Set<string>();
  let stage: string | undefined = species;
  while (stage && !line.has(stage)) {
    line.add(stage);
    stage = parents.get(stage);
  }
  return line;
}

export function familyRoot(species: string, game?: Game) {
  const parents = (game && hackData(game)?.parents) ?? previous;
  const seen = new Set<string>();
  let current = species;
  while (parents.has(current) && !seen.has(current)) {
    seen.add(current);
    current = parents.get(current)!;
  }
  return current;
}
