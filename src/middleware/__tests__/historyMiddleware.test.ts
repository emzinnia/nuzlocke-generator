import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    editPokemon,
    newNuzlocke,
    replaceState,
    syncStateFromHistory,
    undoEditorHistory,
} from "actions";
import { createNuzlockeStore } from "store";
import { reconstructPreviousState } from "reducers/editorHistory";

const HISTORY_DEBOUNCE_MS = 300;

describe("historyMiddleware REPLACE_STATE", () => {
    beforeEach(() => {
        window.localStorage.clear();
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
        window.localStorage.clear();
    });

    it("still undoes a normal edit", () => {
        const { store, unsubscribePersistence } = createNuzlockeStore({
            enableLogger: false,
            storage: window.localStorage,
        });
        const pokemonId = store.getState().pokemon[0].id;

        store.dispatch(editPokemon({ nickname: "First" }, pokemonId));
        vi.advanceTimersByTime(HISTORY_DEBOUNCE_MS);
        store.dispatch(editPokemon({ nickname: "Second" }, pokemonId));
        vi.advanceTimersByTime(HISTORY_DEBOUNCE_MS);

        const edited = store.getState();
        const previous = reconstructPreviousState(
            edited.editorHistory.present!,
            edited.editorHistory.past[edited.editorHistory.past.length - 1],
        );
        store.dispatch(undoEditorHistory());
        store.dispatch(syncStateFromHistory(previous));

        expect(store.getState().pokemon[0].nickname).toBe("First");
        unsubscribePersistence();
    });

    it("does not undo a save switch or import back to the previous run", () => {
        const { store, unsubscribePersistence } = createNuzlockeStore({
            enableLogger: false,
            storage: window.localStorage,
        });
        const pokemonId = store.getState().pokemon[0].id;

        store.dispatch(editPokemon({ nickname: "Settled" }, pokemonId));
        vi.advanceTimersByTime(HISTORY_DEBOUNCE_MS);

        // An edit that has not been committed yet, then a full state replace
        // (nuzlocke switch or save import) before the debounce fires.
        store.dispatch(editPokemon({ nickname: "Typing" }, pokemonId));
        store.dispatch(
            replaceState({
                pokemon: [
                    {
                        ...store.getState().pokemon[0],
                        nickname: "Imported",
                        species: "Pikachu",
                    },
                ],
            }),
        );

        vi.advanceTimersByTime(HISTORY_DEBOUNCE_MS);

        const baselined = store.getState();
        expect(baselined.pokemon[0].nickname).toBe("Imported");
        expect(baselined.editorHistory.past).toEqual([]);
        expect(baselined.editorHistory.present?.pokemon[0].nickname).toBe(
            "Imported",
        );

        store.dispatch(editPokemon({ nickname: "After" }, pokemonId));
        vi.advanceTimersByTime(HISTORY_DEBOUNCE_MS);

        const edited = store.getState();
        expect(edited.pokemon[0].nickname).toBe("After");
        expect(edited.editorHistory.past).toHaveLength(1);

        const previous = reconstructPreviousState(
            edited.editorHistory.present!,
            edited.editorHistory.past[edited.editorHistory.past.length - 1],
        );
        store.dispatch(undoEditorHistory());
        store.dispatch(syncStateFromHistory(previous));

        expect(store.getState().pokemon[0].nickname).toBe("Imported");
        expect(store.getState().pokemon[0].species).toBe("Pikachu");

        unsubscribePersistence();
    });

    it("keeps same-turn actions after a replace in the new baseline", () => {
        const { store, unsubscribePersistence } = createNuzlockeStore({
            enableLogger: false,
            storage: window.localStorage,
        });
        const pokemonId = store.getState().pokemon[0].id;
        const previousId = store.getState().nuzlockes.currentId;

        store.dispatch(editPokemon({ nickname: "Settled" }, pokemonId));
        vi.advanceTimersByTime(HISTORY_DEBOUNCE_MS);
        store.dispatch(editPokemon({ nickname: "Typing" }, pokemonId));
        store.dispatch(
            replaceState({
                pokemon: [
                    {
                        ...store.getState().pokemon[0],
                        nickname: "Imported",
                    },
                ],
            }),
        );
        store.dispatch(newNuzlocke("{}", { isCopy: false }));

        vi.advanceTimersByTime(HISTORY_DEBOUNCE_MS);

        const baselined = store.getState();
        expect(baselined.nuzlockes.currentId).not.toBe(previousId);
        expect(baselined.editorHistory.past).toEqual([]);
        expect(baselined.editorHistory.present?.pokemon[0].nickname).toBe(
            "Imported",
        );
        expect(baselined.editorHistory.present?.nuzlockes.currentId).toBe(
            baselined.nuzlockes.currentId,
        );

        store.dispatch(editPokemon({ nickname: "After" }, pokemonId));
        vi.advanceTimersByTime(HISTORY_DEBOUNCE_MS);

        const edited = store.getState();
        const previous = reconstructPreviousState(
            edited.editorHistory.present!,
            edited.editorHistory.past[edited.editorHistory.past.length - 1],
        );
        store.dispatch(undoEditorHistory());
        store.dispatch(syncStateFromHistory(previous));

        expect(store.getState().pokemon[0].nickname).toBe("Imported");
        expect(store.getState().nuzlockes.currentId).toBe(
            baselined.nuzlockes.currentId,
        );

        unsubscribePersistence();
    });
});
