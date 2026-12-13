import {
    deleteNuzlocke,
    newNuzlocke,
    replaceState,
    syncStateFromHistory,
    updateNuzlocke,
    updateSwitchNuzlocke,
} from "actions";
import { createDefaultState, createNuzlockeStore } from "store";
import { nuzlockes, Nuzlockes } from "../nuzlocke";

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

    it("keeps saved runs when a new run replaces state with the default index", () => {
        window.localStorage.clear();
        const { store, unsubscribePersistence } = createNuzlockeStore({
            enableLogger: false,
            storage: window.localStorage,
        });

        try {
            store.dispatch(
                newNuzlocke(JSON.stringify({ trainer: { name: "Ash" } }), {
                    isCopy: false,
                }),
            );
            const firstId = store.getState().nuzlockes.currentId;
            store.dispatch(
                updateNuzlocke(
                    firstId,
                    JSON.stringify({
                        trainer: { name: "Ash" },
                        game: { name: "Red", customName: "" },
                    }),
                ),
            );
            store.dispatch(newNuzlocke("{}", { isCopy: false }));
            const secondId = store.getState().nuzlockes.currentId;
            store.dispatch(replaceState(createDefaultState()));

            const saved = store.getState().nuzlockes;
            expect(saved.saves.map((save) => save.id)).toEqual([
                firstId,
                secondId,
            ]);
            expect(saved.currentId).toBe(secondId);
            expect(JSON.parse(saved.saves[0].data).trainer.name).toBe("Ash");
            expect(store.getState().game.name).toBe("None");
        } finally {
            unsubscribePersistence();
            window.localStorage.clear();
        }
    });

    it("still applies an explicit save index from replace and undo", () => {
        const current: Nuzlockes = {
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

        expect(
            nuzlockes(current, replaceState({ nuzlockes: restored })),
        ).toEqual(restored);
        expect(
            nuzlockes(current, syncStateFromHistory({ nuzlockes: restored })),
        ).toEqual(restored);
        expect(
            nuzlockes(current, replaceState(createDefaultState())),
        ).toBe(current);
        expect(
            nuzlockes(current, syncStateFromHistory(createDefaultState())),
        ).toBe(current);
    });
});
