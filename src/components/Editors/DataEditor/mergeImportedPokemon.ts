import { equals } from "ramda";
import { generateEmptyPokemon } from "utils/generateEmptyPokemon";
import { Pokemon } from "models";

export const mergeImportedPokemon = (
    currentPokemon: Pokemon[],
    importedPokemon: Pokemon[],
) => {
    if (currentPokemon.length === 1 && !currentPokemon[0].species) {
        const initial = generateEmptyPokemon();
        const untouched = Object.entries(currentPokemon[0]).every(
            ([key, value]) => key === "id" || equals(value, initial[key]),
        );
        if (untouched) return importedPokemon;
    }

    const existingById = new Map(
        currentPokemon.map((poke) => [poke.id, poke]),
    );
    const importedIds = new Set(importedPokemon.map((poke) => poke.id));
    const mergedPokemon = importedPokemon.map((poke) => {
        const existingPokemon = existingById.get(poke.id);
        return existingPokemon
            ? {
                  ...existingPokemon,
                  ...poke,
              }
            : poke;
    });
    const unmatchedExistingPokemon = currentPokemon.filter(
        (poke) => !importedIds.has(poke.id),
    );
    return [...unmatchedExistingPokemon, ...mergedPokemon];
};
