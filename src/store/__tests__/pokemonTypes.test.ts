import { afterEach, describe, expect, it } from "vitest";
import { addPokemon, editGame, replaceState, syncStateFromHistory } from "actions";
import { createDefaultState, createNuzlockeStore } from "store";
import { getRunSnapshot, readRunSnapshot } from "utils/runSnapshot";
import { Types } from "utils/Types";
import { writePersistedState } from "../persistence";
import type { Pokemon } from "models";

const crystal = { name: "Crystal", customName: "" } as const;
const legacy: Pokemon[] = [
    { id: "1", status: "Team", species: "Snubbull", types: [Types.Fairy, Types.Fairy] },
    { id: "2", status: "Boxed", species: "Marill", types: [Types.Water, Types.Fairy] },
    { id: "3", status: "Dead", species: "Togetic", types: [Types.Fairy, Types.Flying] },
    { id: "4", status: "Champs", species: "Ralts", types: [Types.Psychic, Types.Fairy] },
    { id: "5", status: "Reserve", species: "Granbull", types: [Types.Fire, Types.Dark] },
    { id: "6", species: "Mr. Mime", forme: "galar", types: [Types.Ice, Types.Psychic] },
    { id: "7", species: "Pikachu", types: [Types.Electric, Types.Electric] },
];

const expected = [
    ["Normal", "Normal"], ["Water", "Water"], ["Normal", "Flying"], ["Psychic", "Psychic"],
    ["Fire", "Dark"], ["Ice", "Psychic"], ["Electric", "Electric"],
];

describe("game-specific typing in saved runs", () => {
    afterEach(() => localStorage.clear());

    it("updates all boxes together and preserves custom types, unrelated members and the source run", () => {
        const { store } = createNuzlockeStore();
        store.dispatch(replaceState({ game: { name: "X", customName: "" }, pokemon: legacy }));
        store.dispatch(editGame(crystal));
        const changed = store.getState().pokemon;
        expect(changed.map(p => p.types)).toEqual(expected);
        expect(changed.map(p => p.id)).toEqual(legacy.map(p => p.id));
        expect(changed[4]).toBe(legacy[4]);
        expect(changed[6]).toBe(legacy[6]);
        expect(legacy[0].types).toEqual(["Fairy", "Fairy"]);
        store.dispatch(editGame({ customName: "My run" }));
        expect(store.getState().pokemon).toBe(changed);
        store.dispatch(editGame({ name: "Brilliant Diamond" }));
        expect(store.getState().pokemon).toEqual(legacy);
    });

    it("corrects old JSON, partial imports and restored local storage before the editor renders", () => {
        const state = { ...createDefaultState(), game: crystal, pokemon: legacy };
        writePersistedState(state, localStorage);
        const { store } = createNuzlockeStore();
        expect(store.getState().pokemon.map(p => p.types)).toEqual(expected);
        store.dispatch(replaceState({ pokemon: legacy }));
        expect(store.getState().pokemon.map(p => p.types)).toEqual(expected);
        store.dispatch(replaceState({ game: crystal, pokemon: legacy }));
        expect(store.getState().pokemon.map(p => p.types)).toEqual(expected);
    });

    it("repairs old shared snapshots independently of the recipient's selected game", () => {
        const snapshot = getRunSnapshot({ ...createDefaultState(), game: crystal, pokemon: legacy });
        expect(readRunSnapshot(snapshot).pokemon.map(p => p.types)).toEqual(expected);
    });

    it("keeps an intentional Fairy Snubbull through history, sharing and game changes", () => {
        const manual = { ...legacy[0], typesOverridden: true };
        const { store } = createNuzlockeStore();
        store.dispatch(syncStateFromHistory({ game: crystal, pokemon: [manual, legacy[1]] }));
        expect(store.getState().pokemon[0]).toEqual(manual);
        expect(store.getState().pokemon[1].types).toEqual(["Water", "Water"]);
        const run = readRunSnapshot(getRunSnapshot(store.getState()));
        expect(run.pokemon[0]).toEqual(manual);
        store.dispatch(editGame({ name: "X" }));
        store.dispatch(editGame(crystal));
        expect(store.getState().pokemon[0]).toEqual(manual);
    });

    it("handles single-entry types, missing types and imported appliance forms", () => {
        const { store } = createNuzlockeStore();
        store.dispatch(replaceState({
            game: { name: "Platinum", customName: "" },
            pokemon: [
                { id: "1", species: "Rotom", forme: "wash", types: [Types.Electric, Types.Water] },
                { id: "2", species: "Azumarill" },
                JSON.parse('{"id":"3","species":"Snubbull","types":["Fairy"]}'),
            ],
        }));
        expect(store.getState().pokemon.map(p => p.types)).toEqual([
            ["Electric", "Ghost"], ["Water", "Water"], ["Normal", "Normal"],
        ]);
        store.dispatch(editGame({ name: "White 2" }));
        expect(store.getState().pokemon[0].types).toEqual(["Electric", "Water"]);
        store.dispatch(addPokemon({ id: "4", species: "Snubbull", types: [Types.Fairy, Types.Fairy] }));
        expect(store.getState().pokemon[3].types).toEqual(["Normal", "Normal"]);
    });
});
