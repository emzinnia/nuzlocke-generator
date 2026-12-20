import { describe, expect, it } from "vitest";
import { newNuzlocke, replaceState } from "actions";
import { nuzlockes, Nuzlockes } from "reducers/nuzlocke";
import { createNuzlockeStore } from "store";
import { serializeNuzlockeSaveData } from "utils/nuzlockeJson";
import { prepareImportedNuzlockeState } from "../prepareImportedState";

const localRuns: Nuzlockes = {
    currentId: "local-run",
    saves: [
        { id: "local-run", data: JSON.stringify({ trainer: { name: "Ash" } }) },
        { id: "other-run", data: JSON.stringify({ trainer: { name: "Misty" } }) },
    ],
};

const legacyExport = {
    game: { name: "Emerald" as const, customName: "" },
    trainer: { name: "Gary" },
    nuzlockes: {
        currentId: "foreign-run",
        saves: [
            {
                id: "foreign-run",
                data: JSON.stringify({ trainer: { name: "Gary" } }),
            },
        ],
    },
};

describe("prepareImportedNuzlockeState", () => {
    it("drops an embedded save catalog so replaceState cannot wipe local runs", () => {
        const payload = prepareImportedNuzlockeState(
            { nuzlockes: localRuns },
            legacyExport,
            true,
        );

        expect(payload.nuzlockes).toBeUndefined();
        expect(payload.game).toEqual({ name: "Emerald", customName: "" });
        expect(nuzlockes(localRuns, replaceState(payload))).toBe(localRuns);
        expect(nuzlockes(localRuns, replaceState(legacyExport))).toEqual(
            legacyExport.nuzlockes,
        );
    });

    it("keeps the current catalog when override is off", () => {
        const payload = prepareImportedNuzlockeState(
            {
                nuzlockes: localRuns,
                game: { name: "Red", customName: "" },
            },
            legacyExport,
            false,
        );

        expect(payload.nuzlockes).toBeUndefined();
        expect(payload.game).toEqual({ name: "Red", customName: "" });
        expect(nuzlockes(localRuns, replaceState(payload))).toBe(localRuns);
    });

    it("imports a legacy export as a new save without deleting local runs", () => {
        window.localStorage.clear();
        const { store, unsubscribePersistence } = createNuzlockeStore({
            enableLogger: false,
            storage: window.localStorage,
        });

        try {
            store.dispatch(
                newNuzlocke(
                    JSON.stringify({
                        trainer: { name: "Ash" },
                        game: { name: "Red", customName: "" },
                    }),
                    { isCopy: false },
                ),
            );
            const firstId = store.getState().nuzlockes.currentId;
            store.dispatch(
                newNuzlocke(
                    JSON.stringify({
                        trainer: { name: "Misty" },
                        game: { name: "Gold", customName: "" },
                    }),
                    { isCopy: false },
                ),
            );
            const secondId = store.getState().nuzlockes.currentId;
            const beforeImport = store.getState();
            const exportedFromOlderVersion = {
                ...beforeImport,
                game: { name: "Emerald" as const, customName: "" },
                nuzlockes: legacyExport.nuzlockes,
            };
            const payload = prepareImportedNuzlockeState(
                beforeImport,
                exportedFromOlderVersion,
                true,
            );

            store.dispatch(replaceState(payload));
            store.dispatch(
                newNuzlocke(serializeNuzlockeSaveData(store.getState()), {
                    isCopy: false,
                }),
            );

            const saved = store.getState().nuzlockes;
            expect(saved.saves.map((save) => save.id)).toEqual([
                firstId,
                secondId,
                saved.currentId,
            ]);
            expect(saved.saves.some((save) => save.id === "foreign-run")).toBe(
                false,
            );
            expect(JSON.parse(saved.saves[0].data).trainer.name).toBe("Ash");
            expect(JSON.parse(saved.saves[1].data).trainer.name).toBe("Misty");
            expect(store.getState().game.name).toBe("Emerald");
            const importedSlot = saved.saves.find(
                (save) => save.id === saved.currentId,
            );
            expect(JSON.parse(importedSlot!.data).game.name).toBe("Emerald");
            expect(JSON.parse(importedSlot!.data).nuzlockes).toBeUndefined();
        } finally {
            unsubscribePersistence();
            window.localStorage.clear();
        }
    });
});
