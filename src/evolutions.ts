import evolutions from "../data/core/evolutions.json" with { type: "json" };

// Fill missing lines in the archived table without changing the source snapshot.
export const nextSpecies: Record<string, string[]> = {
  ...evolutions,
  Bonsly: ["Sudowoodo"],
  Poipole: ["Naganadel"],
  Poltchageist: ["Sinistcha"],
};

export function evolutionOptions(species: string) {
  return Object.hasOwn(nextSpecies, species) ? nextSpecies[species] : [];
}

// The first stage of each evolution family, so a dupes clause can match
// Gloom to an Oddish already caught. Branches like Eevee's share one root.
const previous = new Map<string, string>();
for (const [from, next] of Object.entries(nextSpecies))
  for (const to of next) if (!previous.has(to)) previous.set(to, from);
export function familyRoot(species: string) {
  const seen = new Set<string>();
  let current = species;
  while (previous.has(current) && !seen.has(current)) {
    seen.add(current);
    current = previous.get(current)!;
  }
  return current;
}
