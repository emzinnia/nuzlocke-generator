import {
    newNuzlocke,
    updateNuzlocke,
    updateSwitchNuzlocke,
    deleteNuzlocke,
    replaceState,
    editPokemon,
} from "actions";
import { nuzlockes, Nuzlockes } from "../nuzlocke";
import { createDefaultState, createNuzlockeStore } from "store";
import { serializeNuzlockeSaveData } from "utils/nuzlockeJson";

describe("nuzlockes", () => {
    const savedRuns: Nuzlockes = {
        currentId: "run-a",
        saves: [
            { id: "run-a", data: "red" },
            { id: "run-b", data: "blue", isCopy: true },
            { id: "run-c", data: "yellow" },
        ],
    };

    it("appends new nuzlockes in creation order", () => {
        const first = nuzlockes(undefined, newNuzlocke("red", { isCopy: false }));
        const second = nuzlockes(first, newNuzlocke("blue", { isCopy: false }));

        expect(second.saves.map((save) => save.data)).toEqual(["red", "blue"]);
    });

    it("updates a saved nuzlocke without changing list order", () => {
        const result = nuzlockes(savedRuns, updateNuzlocke("run-b", "silver"));

        expect(result.saves.map((save) => save.id)).toEqual([
            "run-a",
            "run-b",
            "run-c",
        ]);
        expect(result.saves[1]).toEqual({
            id: "run-b",
            data: "silver",
            isCopy: true,
        });
    });

    it("keeps save order when switching away from the current nuzlocke", () => {
        const result = nuzlockes(
            savedRuns,
            updateSwitchNuzlocke("run-a", "run-c", "crystal"),
        );

        expect(result.currentId).toBe("run-c");
        expect(result.saves.map((save) => save.id)).toEqual([
            "run-a",
            "run-b",
            "run-c",
        ]);
        expect(result.saves[0].data).toBe("crystal");
    });
});
import { describe, expect, it } from "vitest";

describe("nuzlockes reducer", () => {
    it("moves currentId to a remaining save when deleting the current save", () => {
        const state: Nuzlockes = {
            currentId: "a-current",
            saves: [
                { id: "a-current", data: "{}" },
                { id: "b-next", data: "{\"game\":{\"name\":\"Gold\"}}" },
            ],
        };

        const result = nuzlockes(state, deleteNuzlocke("a-current"));

        expect(result.currentId).toBe("b-next");
        expect(result.saves.map((save) => save.id)).toEqual(["b-next"]);
    });

    it("keeps saved runs when replaceState carries the empty default catalog", () => {
        const state: Nuzlockes = {
            currentId: "run-a",
            saves: [
                { id: "run-a", data: "{\"game\":{\"name\":\"Red\"}}" },
                { id: "run-b", data: "{\"game\":{\"name\":\"Blue\"}}" },
            ],
        };

        const result = nuzlockes(state, replaceState(createDefaultState()));

        expect(createDefaultState().nuzlockes.saves).toEqual([]);
        expect(result).toEqual(state);
    });

    it("still restores an explicit non-empty saves catalog", () => {
        const state: Nuzlockes = {
            currentId: "run-a",
            saves: [{ id: "run-a", data: "red" }],
        };
        const restored: Nuzlockes = {
            currentId: "run-b",
            saves: [
                { id: "run-a", data: "red" },
                { id: "run-b", data: "blue" },
            ],
        };

        expect(nuzlockes(state, replaceState({ nuzlockes: restored }))).toEqual(
            restored,
        );
    });
});

describe("new nuzlocke save catalog", () => {
    it("keeps earlier runs when Shift+N replaces the live editor", () => {
        window.localStorage.clear();
        const { store, unsubscribePersistence } = createNuzlockeStore({
            enableLogger: false,
            storage: window.localStorage,
        });

        store.dispatch(newNuzlocke("{}", { isCopy: false }));
        const currentId = store.getState().nuzlockes.currentId;
        const pokemonId = store.getState().pokemon[0].id;
        store.dispatch(editPokemon({ species: "Pikachu" }, pokemonId));
        store.dispatch(
            updateNuzlocke(
                currentId,
                serializeNuzlockeSaveData(store.getState()),
            ),
        );

        const data = createDefaultState();
        store.dispatch(
            newNuzlocke(serializeNuzlockeSaveData(data), { isCopy: false }),
        );
        store.dispatch(replaceState(data));

        const { nuzlockes: catalog, pokemon } = store.getState();
        const previousRun = catalog.saves.find((save) => save.id === currentId);
        expect(catalog.saves).toHaveLength(2);
        expect(catalog.currentId).not.toBe(currentId);
        expect(catalog.currentId).not.toBe("");
        expect(JSON.parse(previousRun?.data ?? "{}").pokemon[0].species).toBe(
            "Pikachu",
        );
        expect(pokemon[0].species).toBe("");

        unsubscribePersistence();
        window.localStorage.clear();
    });
});
