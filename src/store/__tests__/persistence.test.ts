import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { version } from "../../../package.json";
import { editStyle, newNuzlocke, replaceState } from "actions";
import { PokemonFixtures, TeamFixture } from "utils/fixtures";
import {
    createDefaultState,
    createNuzlockeStore,
} from "store";
import {
    deserializePersistedState,
    PERSIST_KEY,
    serializePersistedState,
    writePersistedState,
} from "../persistence";
import { onPersistFailure } from "../persistFailure";
import { State } from "state";
import { serializeNuzlockeJson } from "utils/nuzlockeJson";

const createFixtureState = (): State => ({
    ...createDefaultState(),
    game: {
        name: "FireRed",
        customName: "Compatibility Red",
    },
    pokemon: TeamFixture.map((pokemon, index) => ({
        ...pokemon,
        id: `fixture-pokemon-${index}`,
        position: index,
        status: index === 0 ? "Team" : "Boxed",
    })),
    trainer: {
        badges: [],
        name: "Legacy Trainer",
        title: "Downloaded Fixture",
    },
    style: {
        ...createDefaultState().style,
        bgColor: "#123456",
        editorDarkMode: true,
    },
});

describe("Zustand persistence compatibility", () => {
    beforeEach(() => {
        window.localStorage.clear();
    });

    afterEach(() => {
        window.localStorage.clear();
    });

    it("keeps the shared background setting on legacy imports and reloads", () => {
        const legacy = JSON.parse(serializeNuzlockeJson(createFixtureState()));
        delete legacy.style.pokemonBackgroundSource;
        delete legacy.style.displayTeamBackgroundInsteadOfBadge;
        legacy.style.displayGameOriginForBoxedAndDead = true;
        legacy.style.displayBackgroundInsteadOfBadge = true;
        const expected = {
            ...legacy.style,
            pokemonBackgroundSource: "auto",
            displayTeamBackgroundInsteadOfBadge: true,
        };
        const { store, unsubscribePersistence } = createNuzlockeStore({
            enableLogger: false,
        });
        try {
            store.dispatch(editStyle({ pokemonBackgroundSource: "type" }));
            store.dispatch(replaceState(legacy));
            expect(store.getState().style).toMatchObject(expected);
            expect(store.getState().pokemon).toEqual(legacy.pokemon);
            const persisted = serializePersistedState(legacy);
            expect(deserializePersistedState(persisted)?.style).toMatchObject(expected);

            legacy.style.displayTeamBackgroundInsteadOfBadge = false;
            store.dispatch(replaceState(legacy));
            expect(store.getState().style.displayTeamBackgroundInsteadOfBadge).toBe(false);
        } finally {
            unsubscribePersistence();
        }
    });

    it("serializes Zustand state into the legacy redux-persist localStorage envelope", () => {
        const state = createFixtureState();
        const serialized = serializePersistedState(state);
        const envelope = JSON.parse(serialized);

        expect(envelope.editorHistory).toBeUndefined();
        expect(JSON.parse(envelope.pokemon)).toEqual(state.pokemon);
        expect(JSON.parse(envelope.trainer)).toEqual(state.trainer);
        expect(JSON.parse(envelope.style)).toEqual(state.style);
        expect(JSON.parse(envelope._persist)).toEqual({
            version,
            rehydrated: true,
        });
    });

    it("rehydrates legacy localStorage saves with mixed current-format state", () => {
        const defaultState = createDefaultState();
        const legacyEnvelope = JSON.stringify({
            pokemon: JSON.stringify([
                {
                    ...PokemonFixtures.Pikachu,
                    id: "legacy-pikachu",
                    status: "Team",
                },
            ]),
            trainer: JSON.stringify({
                badges: [],
                name: "Legacy Trainer",
                title: "Imported from localStorage",
            }),
            style: JSON.stringify({
                ...defaultState.style,
                bgColor: "#abcdef",
                editorDarkMode: true,
            }),
            _persist: JSON.stringify({
                version,
                rehydrated: true,
            }),
        });

        window.localStorage.setItem(PERSIST_KEY, legacyEnvelope);

        const { store, unsubscribePersistence } = createNuzlockeStore({
            enableLogger: false,
            storage: window.localStorage,
        });

        expect(store.getState().trainer.name).toBe("Legacy Trainer");
        expect(store.getState().pokemon).toHaveLength(1);
        expect(store.getState().pokemon[0].id).toBe("legacy-pikachu");
        expect(store.getState().style.bgColor).toBe("#abcdef");
        expect(store.getState().style.editorDarkMode).toBe(true);

        unsubscribePersistence();
    });

    it("preserves valid persisted slices when one slice is malformed", async () => {
        const defaultState = createDefaultState();
        const legacyEnvelope = JSON.stringify({
            pokemon: JSON.stringify([
                {
                    ...PokemonFixtures.Pikachu,
                    id: "recoverable-pikachu",
                    status: "Team",
                },
            ]),
            trainer: "{bad json",
            style: JSON.stringify({
                ...defaultState.style,
                bgColor: "#fedcba",
                editorDarkMode: true,
            }),
            _persist: JSON.stringify({
                version,
                rehydrated: true,
            }),
        });

        window.localStorage.setItem(PERSIST_KEY, legacyEnvelope);

        const { persistor, store, unsubscribePersistence } = createNuzlockeStore({
            enableLogger: false,
            storage: window.localStorage,
        });

        expect(store.getState().pokemon).toHaveLength(1);
        expect(store.getState().pokemon[0].id).toBe("recoverable-pikachu");
        expect(store.getState().style.bgColor).toBe("#fedcba");
        expect(store.getState().trainer).toEqual(defaultState.trainer);

        await persistor.flush();

        const savedState = deserializePersistedState(
            window.localStorage.getItem(PERSIST_KEY),
        );
        expect(savedState?.pokemon?.[0].id).toBe("recoverable-pikachu");
        expect(savedState?.style?.bgColor).toBe("#fedcba");

        unsubscribePersistence();
    });

    it("dispatches through Zustand and flushes the current state back to localStorage", async () => {
        const { persistor, store, unsubscribePersistence, zustandStore } =
            createNuzlockeStore({
                enableLogger: false,
                storage: window.localStorage,
            });

        expect(zustandStore.getState()).toBe(store.getState());

        store.dispatch(editStyle({ bgColor: "#654321" }));
        await persistor.flush();

        const savedState = deserializePersistedState(
            window.localStorage.getItem(PERSIST_KEY),
        );
        expect(savedState?.style?.bgColor).toBe("#654321");
        expect(savedState?.editorHistory).toBeUndefined();

        unsubscribePersistence();
    });

    it("persists saved nuzlocke.json payloads without changing their current export format", async () => {
        const exportedNuzlockeJson = serializeNuzlockeJson(createFixtureState());
        const { persistor, store, unsubscribePersistence } = createNuzlockeStore({
            enableLogger: false,
            storage: window.localStorage,
        });

        store.dispatch(newNuzlocke(exportedNuzlockeJson, { isCopy: false }));
        await persistor.flush();

        const savedState = deserializePersistedState(
            window.localStorage.getItem(PERSIST_KEY),
        );
        expect(savedState?.nuzlockes?.saves).toHaveLength(1);
        expect(savedState?.nuzlockes?.saves[0].data).toBe(exportedNuzlockeJson);
        expect(JSON.parse(savedState?.nuzlockes?.saves[0].data ?? "")).toEqual(
            JSON.parse(exportedNuzlockeJson),
        );

        unsubscribePersistence();
    });

    it("returns false from writePersistedState when localStorage is full", () => {
        const state = createFixtureState();
        const prior = serializePersistedState(state);
        window.localStorage.setItem(PERSIST_KEY, prior);

        const storage: Storage = {
            get length() {
                return window.localStorage.length;
            },
            clear: () => window.localStorage.clear(),
            getItem: (key) => window.localStorage.getItem(key),
            key: (index) => window.localStorage.key(index),
            removeItem: (key) => window.localStorage.removeItem(key),
            setItem: () => {
                throw new DOMException(
                    "Failed to execute 'setItem' on 'Storage': Setting the value exceeded the quota.",
                    "QuotaExceededError",
                );
            },
        };

        expect(
            writePersistedState(
                { ...state, trainer: { ...state.trainer, name: "Lost" } },
                storage,
            ),
        ).toBe(false);
        expect(window.localStorage.getItem(PERSIST_KEY)).toBe(prior);
    });

    it("rejects flush and reports auto-persist failures without losing the last good snapshot", async () => {
        const failureListener = vi.fn();
        const unsubscribeFailure = onPersistFailure(failureListener);

        const memory = new Map<string, string>();
        let failWrites = false;
        const storage: Storage = {
            get length() {
                return memory.size;
            },
            clear: () => memory.clear(),
            getItem: (key) => memory.get(key) ?? null,
            key: (index) => Array.from(memory.keys())[index] ?? null,
            removeItem: (key) => {
                memory.delete(key);
            },
            setItem: (key, value) => {
                if (failWrites) {
                    throw new DOMException(
                        "Failed to execute 'setItem' on 'Storage': Setting the value exceeded the quota.",
                        "QuotaExceededError",
                    );
                }
                memory.set(key, value);
            },
        };

        const { persistor, store, unsubscribePersistence } = createNuzlockeStore({
            enableLogger: false,
            storage,
        });

        store.dispatch(editStyle({ bgColor: "#111111" }));
        await persistor.flush();
        const lastGood = storage.getItem(PERSIST_KEY);
        expect(lastGood).toBeTruthy();

        failWrites = true;

        await expect(persistor.flush()).rejects.toThrow(
            "Failed to persist state to localStorage",
        );
        expect(storage.getItem(PERSIST_KEY)).toBe(lastGood);

        store.dispatch(editStyle({ bgColor: "#222222" }));
        await vi.waitFor(() => {
            expect(failureListener).toHaveBeenCalled();
        });
        expect(storage.getItem(PERSIST_KEY)).toBe(lastGood);
        expect(store.getState().style.bgColor).toBe("#222222");

        unsubscribeFailure();
        unsubscribePersistence();
    });

    it("rehydrates saves without metadata without overriding default boxes", () => {
        const legacyEnvelope = JSON.stringify({
            trainer: JSON.stringify({
                badges: [],
                name: "Metadata Missing",
                title: "Recovered Save",
            }),
            customAreas: JSON.stringify(["Viridian outskirts"]),
            excludedAreas: JSON.stringify(["Route 1"]),
        });

        window.localStorage.setItem(PERSIST_KEY, legacyEnvelope);

        const { store, unsubscribePersistence } = createNuzlockeStore({
            enableLogger: false,
            storage: window.localStorage,
        });

        expect(store.getState().trainer.name).toBe("Metadata Missing");
        expect(store.getState().box).toEqual(createDefaultState().box);
        expect(store.getState().customAreas).toEqual(["Viridian outskirts"]);
        expect(store.getState().excludedAreas).toEqual(["Route 1"]);

        unsubscribePersistence();
    });

    it("normalizes numeric persisted versions before choosing migrations", () => {
        const defaultState = createDefaultState();
        const numericVersionEnvelope = JSON.stringify({
            box: JSON.stringify(defaultState.box),
            customAreas: JSON.stringify(["Numeric custom area"]),
            excludedAreas: JSON.stringify(["Numeric excluded area"]),
            _persist: JSON.stringify({
                version: 1.16,
                rehydrated: true,
            }),
        });

        const persistedState = deserializePersistedState(numericVersionEnvelope);

        expect(persistedState?.box).toEqual(defaultState.box);
        expect(persistedState?.customAreas).toEqual(["Numeric custom area"]);
        expect(persistedState?.excludedAreas).toEqual(["Numeric excluded area"]);
    });

});
