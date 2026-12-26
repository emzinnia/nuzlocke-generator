import type { Pokemon } from "models";
import type { Game } from "./data/listOfGames";
import { listOfPokemon, type Species } from "./data/listOfPokemon";
import { normalizeFormeKey } from "./Forme";
import { getTypeHistory, matchSpeciesToTypes } from "./formatters/matchSpeciesToTypes";
import { getAdditionalFormes } from "./getters/getAdditionalFormes";
import { getGameGeneration, type Generation } from "./getters/getGameGeneration";
import type { Types } from "./Types";

// Save parsers can store a single entry for a monotype. The editor stores two.
const sameTypes = (stored: Types[], [first, second]: [Types, Types]) =>
    stored[0] === first && (stored[1] ?? stored[0]) === second;

// Both editors should submit a single edit, including any new automatic types.
export function resolvePokemonTypeEdit(
    pokemon: Pokemon | undefined,
    edit: Partial<Pokemon>,
    generation?: Generation,
): Partial<Pokemon> {
    const species = (edit.species ?? pokemon?.species) as Species;
    const forme = normalizeFormeKey(edit.forme ?? pokemon?.forme);
    if (edit.types) {
        if (!getTypeHistory(species, forme)) return edit;
        const defaults = matchSpeciesToTypes(species, forme, generation);
        // Returning to this game's defaults re-enables automatic changes.
        const manual = edit.types.length > 0 && !sameTypes(edit.types, defaults);
        return { ...edit, typesOverridden: manual || undefined };
    }

    if (edit.species === undefined && edit.forme === undefined) return edit;
    if (!listOfPokemon.includes(species)) {
        // Custom species can have their own types and arbitrary form names.
        return edit.species === undefined ? edit : { ...edit, typesOverridden: undefined };
    }
    const resetForme = edit.species !== undefined && forme && forme !== "Normal" &&
        !getAdditionalFormes(species).includes(forme);
    return {
        ...edit,
        ...(resetForme ? { forme: "Normal" } : {}),
        types: matchSpeciesToTypes(species, resetForme ? "Normal" : forme, generation),
        typesOverridden: undefined,
    };
}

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
