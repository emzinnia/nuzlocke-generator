import { newNuzlocke, updateNuzlocke, updateSwitchNuzlocke, deleteNuzlocke, replaceState } from "actions";
import { createDefaultState } from "store";
import { omitNuzlockeIndex } from "utils/nuzlockeJson";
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

    it("replaces the save index when a replace payload includes one", () => {
        const result = nuzlockes(
            {
                currentId: "save-a",
                saves: [{ id: "save-a", data: "kept" }],
            },
            replaceState(createDefaultState()),
        );

        expect(result).toEqual(createDefaultState().nuzlockes);
    });

    it("keeps the save index when a replace payload omits it", () => {
        const existing: Nuzlockes = {
            currentId: "save-a",
            saves: [{ id: "save-a", data: "kept" }],
        };

        expect(
            nuzlockes(existing, replaceState(omitNuzlockeIndex(createDefaultState()))),
        ).toEqual(existing);
    });
});
