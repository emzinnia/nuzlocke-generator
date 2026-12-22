import type { Pokemon } from "models";
import type { Game } from "./data/listOfGames";
import type { Species } from "./data/listOfPokemon";
import { normalizeFormeKey } from "./Forme";
import { getTypeHistory, matchSpeciesToTypes } from "./formatters/matchSpeciesToTypes";
import { getGameGeneration } from "./getters/getGameGeneration";
import type { Types } from "./Types";

// Save parsers can store a single entry for a monotype. The editor stores two.
const sameTypes = (stored: Types[], [first, second]: [Types, Types]) =>
    stored[0] === first && (stored[1] ?? stored[0]) === second;

export function syncPokemonTypes(roster: Pokemon[], game: Game): Pokemon[] {
    if (!Array.isArray(roster) || !roster.length) return roster;
    const generation = getGameGeneration(game);
    let changed = false;
    const updated = roster.map((pokemon) => {
        if (!pokemon || pokemon.typesOverridden) return pokemon;

        const forme = normalizeFormeKey(pokemon.forme);
        const past = getTypeHistory(pokemon.species, forme);
        if (!past) return pokemon;

        // Legacy runs have no override flag. Only correct a missing or known
        // default type pair, preserving custom types from randomizers and hacks.
        const modern = matchSpeciesToTypes(pokemon.species as Species, forme);
        const historical = generation <= past.through;
        const previous = historical ? modern : past.types;
        if (pokemon.types?.length && !sameTypes(pokemon.types, previous)) return pokemon;

        changed = true;
        return { ...pokemon, types: historical ? past.types : modern };
    });
    return changed ? updated : roster;
}
