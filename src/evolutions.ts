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
