import {
    deleteNuzlocke,
    newNuzlocke,
    replaceState,
    syncStateFromHistory,
    updateNuzlocke,
    updateSwitchNuzlocke,
} from "actions";
import { appReducers } from "../index";
import { nuzlockes, Nuzlockes } from "../nuzlocke";
import { createDefaultState } from "store";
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

    it("keeps the save library when replaceState carries another library", () => {
        const state: Nuzlockes = {
            currentId: "kept",
            saves: [{ id: "kept", data: "{\"game\":{\"customName\":\"Kept Run\"}}" }],
        };

        expect(
            nuzlockes(state, replaceState(createDefaultState())),
        ).toBe(state);
        expect(
            nuzlockes(
                state,
                replaceState({
                    nuzlockes: { currentId: "stale", saves: [] },
                }),
            ),
        ).toBe(state);
    });

    it("still restores the save library from history sync", () => {
        const restored: Nuzlockes = {
            currentId: "restored",
            saves: [{ id: "restored", data: "{}" }],
        };

        expect(
            nuzlockes(
                {
                    currentId: "kept",
                    saves: [{ id: "kept", data: "{}" }],
                },
                syncStateFromHistory({ nuzlockes: restored }),
            ),
        ).toEqual(restored);
    });
});

describe("new nuzlocke replaceState", () => {
    it("keeps the outgoing run when the new run replaces state", () => {
        const initial = appReducers(undefined, { type: "@@INIT" } as never);
        const started = appReducers(
            initial,
            newNuzlocke("{}", { isCopy: false }),
        );
        const keptId = started.nuzlockes.currentId;
        const outgoing = JSON.stringify({
            game: { name: "Emerald", customName: "Kept Run" },
        });
        const saved = appReducers(
            started,
            updateNuzlocke(keptId, outgoing),
        );
        const created = appReducers(
            saved,
            newNuzlocke(serializeNuzlockeSaveData(createDefaultState()), {
                isCopy: false,
            }),
        );
        const replaced = appReducers(
            created,
            replaceState(createDefaultState()),
        );

        expect(replaced.nuzlockes.currentId).toBe(created.nuzlockes.currentId);
        expect(replaced.nuzlockes.currentId).not.toBe("");
        expect(replaced.nuzlockes.saves.map((save) => save.id)).toEqual([
            keptId,
            created.nuzlockes.currentId,
        ]);
        expect(replaced.nuzlockes.saves[0].data).toBe(outgoing);
        expect(replaced.game).toEqual({ name: "None", customName: "" });
    });

    it("keeps a save written immediately before a stale replace payload", () => {
        const initial = appReducers(undefined, { type: "@@INIT" } as never);
        const started = appReducers(
            initial,
            newNuzlocke("{}", { isCopy: false }),
        );
        const keptId = started.nuzlockes.currentId;
        const live = JSON.stringify({
            game: { name: "Emerald", customName: "Live Edit" },
        });
        const synced = appReducers(
            started,
            updateNuzlocke(keptId, live),
        );
        const replaced = appReducers(
            synced,
            replaceState({
                ...createDefaultState(),
                nuzlockes: started.nuzlockes,
                game: { name: "FireRed", customName: "Imported" },
            }),
        );

        expect(replaced.nuzlockes.currentId).toBe(keptId);
        expect(replaced.nuzlockes.saves).toHaveLength(1);
        expect(replaced.nuzlockes.saves[0].data).toBe(live);
        expect(replaced.game).toEqual({
            name: "FireRed",
            customName: "Imported",
        });
    });
});
