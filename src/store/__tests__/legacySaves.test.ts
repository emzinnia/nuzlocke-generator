import { afterEach, describe, expect, it } from "vitest";
import { newNuzlocke, replaceState, switchNuzlocke } from "actions";
import type { State } from "state";
import { parseNuzlockeSaveData, serializeNuzlockeSaveData } from "utils/nuzlockeJson";
import { createNuzlockeStore } from "../index";
import { PERSIST_KEY } from "../persistence";

// localStorage as written by each version's own store. 1.0.0 is a blank run
// from the original app. The rest hold "Alpha" (Crystal) and, once save slots
// existed, "Beta" (Emerald), which was left open.
const saves = import.meta.glob<Record<string, string>>("./fixtures/legacy-saves/*.json", {
    eager: true,
    import: "default",
});
const versions = Object.entries(saves).map(
    ([path, envelope]) => [path.match(/([\d.]+)\.json$/)![1], envelope] as const,
);
const withRuns = versions.filter(([version]) => version !== "1.0.0");
const withSlots = versions.filter(([, envelope]) => envelope.nuzlockes);

const cleanups: Array<() => void> = [];
const openStore = (raw?: string) => {
    if (raw) localStorage.setItem(PERSIST_KEY, raw);
    const opened = createNuzlockeStore({ enableLogger: false });
    cleanups.push(opened.unsubscribePersistence);
    return opened;
};
afterEach(() => {
    cleanups.splice(0).forEach((cleanup) => cleanup());
    localStorage.clear();
});

const withoutTypes = (pokemon: State["pokemon"]) => pokemon.map(({ types: _types, ...rest }) => rest);
const typesOf = (state: State, species: string) =>
    state.pokemon.find((member) => member.species === species)?.types;

describe("saves from older versions", () => {
    it("covers each storage era since 1.0.0", () => {
        expect(versions).toHaveLength(8);
        expect(withSlots).toHaveLength(6);
    });

    it.each(versions)("%s opens with its run intact", (_version, envelope) => {
        const { store } = openStore(JSON.stringify(envelope));
        const state = store.getState();
        for (const key of ["game", "trainer", "rules", "checkpoints", "customMoveMap"] as const) {
            const old = JSON.parse(envelope[key]);
            // 1.0.0 stored its empty custom moves as an object.
            expect(state[key]).toEqual(key === "customMoveMap" && !Array.isArray(old) ? [] : old);
        }
        expect(withoutTypes(state.pokemon)).toEqual(withoutTypes(JSON.parse(envelope.pokemon)));
        expect(state.box.map(({ name }) => name)).toEqual(
            JSON.parse(envelope.box).map(({ name }) => name),
        );
        expect(state.style).toMatchObject({
            customCSS: JSON.parse(envelope.style).customCSS,
            template: JSON.parse(envelope.style).template,
        });
    });

    it.each(withRuns)("%s gets its game's types and keeps custom ones", (_version, envelope) => {
        const state = openStore(JSON.stringify(envelope)).store.getState();
        expect(typesOf(state, "Snubbull")).toEqual(["Normal", "Normal"]);
        expect(typesOf(state, "Granbull")).toEqual(["Fire", "Dark"]);
    });

    it.each(withSlots)("%s keeps both slots and mixes nothing when switching", (_version, envelope) => {
        const { store } = openStore(JSON.stringify(envelope));
        const catalog = store.getState().nuzlockes;
        expect(catalog).toEqual(JSON.parse(envelope.nuzlockes));
        const [alpha] = catalog.saves;
        const old = JSON.parse(alpha.data);

        // The open run uses lists that older slots don't have.
        store.dispatch(replaceState({ customAreas: ["Beta only"], excludedAreas: ["Beta only"] }));
        store.dispatch(switchNuzlocke(alpha.id));
        store.dispatch(replaceState(parseNuzlockeSaveData(alpha.data)));

        const state = store.getState();
        expect(state.trainer.name).toBe("Alpha");
        expect(state.game.name).toBe("Crystal");
        expect(withoutTypes(state.pokemon)).toEqual(withoutTypes(old.pokemon));
        expect(state.customAreas).toEqual(old.customAreas ?? []);
        expect(state.excludedAreas).toEqual(old.excludedAreas ?? []);
        expect(state.nuzlockes.saves).toEqual(catalog.saves);
    });
});

describe("the same library open in two tabs", () => {
    const written = async (tab: ReturnType<typeof openStore>) => {
        await tab.persistor.flush();
        // A real browser only notifies the other tabs. The writer sees no change here.
        window.dispatchEvent(
            new StorageEvent("storage", { key: PERSIST_KEY, storageArea: localStorage }),
        );
    };

    it("keeps a run saved in one tab when the other keeps editing", async () => {
        const [, envelope] = versions.find(([version]) => version === "1.26.0")!;
        const editor = openStore(JSON.stringify(envelope));
        const link = openStore();

        editor.store.dispatch(replaceState({ trainer: { name: "Latest edit" } }));
        await written(editor);
        expect(link.store.getState().trainer.name).toBe("Latest edit");

        link.store.dispatch(newNuzlocke(serializeNuzlockeSaveData(link.store.getState()), { isCopy: true }));
        await written(link);
        editor.store.dispatch(replaceState({ trainer: { name: "After" } }));
        await written(editor);

        const stored = JSON.parse(JSON.parse(localStorage.getItem(PERSIST_KEY)!).nuzlockes);
        expect(stored.saves).toHaveLength(3);
        expect(stored).toEqual(link.store.getState().nuzlockes);
    });

    it("leaves selection, theme and undo alone when the runs haven't changed", async () => {
        const [, envelope] = versions.find(([version]) => version === "1.26.0")!;
        const one = openStore(JSON.stringify(envelope));
        const two = openStore();
        await written(one);
        const before = two.store.getState();
        one.store.dispatch({ type: "EDIT_STYLE", edits: { editorDarkMode: !before.style.editorDarkMode } });
        await written(one);
        expect(two.store.getState()).toBe(before);
    });
});
