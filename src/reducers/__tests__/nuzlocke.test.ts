import {
    deleteNuzlocke,
    editTrainer,
    newNuzlocke,
    replaceState,
    syncStateFromHistory,
    updateNuzlocke,
    updateSwitchNuzlocke,
} from "actions";
import { PERSIST_KEY } from "store/persistence";
import { createDefaultState, createNuzlockeStore } from "store";
import { serializeNuzlockeSaveData } from "utils/nuzlockeJson";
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

    it("keeps the save list when replaceState carries nuzlockes", () => {
        const state: Nuzlockes = {
            currentId: "run-a",
            saves: [{ id: "run-a", data: "red" }],
        };

        expect(
            nuzlockes(
                state,
                replaceState({
                    nuzlockes: { currentId: "", saves: [] },
                }),
            ),
        ).toBe(state);
        expect(nuzlockes(state, replaceState(createDefaultState()))).toBe(state);
    });

    it("still restores the save list from an undo snapshot", () => {
        const state: Nuzlockes = {
            currentId: "run-b",
            saves: [{ id: "run-b", data: "blue" }],
        };

        const result = nuzlockes(
            state,
            syncStateFromHistory({
                nuzlockes: {
                    currentId: "run-a",
                    saves: [{ id: "run-a", data: "red" }],
                },
            }),
        );

        expect(result.currentId).toBe("run-a");
        expect(result.saves).toEqual([{ id: "run-a", data: "red" }]);
    });
});

describe("new nuzlocke replace", () => {
    it("keeps earlier runs when starting a new nuzlocke", async () => {
        window.localStorage.clear();
        const { persistor, store, unsubscribePersistence } = createNuzlockeStore({
            enableLogger: false,
            storage: window.localStorage,
        });

        store.dispatch(editTrainer({ name: "Original Run" }));
        store.dispatch(
            newNuzlocke(serializeNuzlockeSaveData(store.getState()), {
                isCopy: false,
            }),
        );
        const keptId = store.getState().nuzlockes.currentId;

        store.dispatch(
            updateNuzlocke(
                keptId,
                serializeNuzlockeSaveData(store.getState()),
            ),
        );
        const blank = createDefaultState();
        store.dispatch(
            newNuzlocke(serializeNuzlockeSaveData(blank), { isCopy: false }),
        );
        store.dispatch(replaceState(blank));

        const { saves, currentId } = store.getState().nuzlockes;
        const kept = saves.find((save) => save.id === keptId);

        expect(saves).toHaveLength(2);
        expect(kept).toBeDefined();
        expect(JSON.parse(kept?.data ?? "").trainer.name).toBe("Original Run");
        expect(currentId).not.toBe(keptId);
        expect(currentId).not.toBe("");

        await persistor.flush();
        const envelope = JSON.parse(
            window.localStorage.getItem(PERSIST_KEY) ?? "{}",
        ) as { nuzlockes?: string };
        const persisted = JSON.parse(envelope.nuzlockes ?? "{}") as Nuzlockes;
        expect(persisted.saves).toHaveLength(2);
        expect(persisted.saves.some((save) => save.id === keptId)).toBe(true);

        unsubscribePersistence();
        window.localStorage.clear();
    });
});
