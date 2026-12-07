import { describe, expect, it, vi } from "vitest";
import { editPokemon, newNuzlocke, replaceState, updateNuzlocke } from "actions";
import { HotkeysBase, HotkeysProps } from "../Hotkeys";
import { createDefaultState, createNuzlockeStore } from "store";
import {
    generateEmptyPokemon,
    serializeNuzlockeSaveData,
    stateWithoutNuzlockes,
} from "utils";

const createProps = (
    overrides: Partial<HotkeysProps> = {},
): HotkeysProps => {
    const currentState = {
        ...createDefaultState(),
        pokemon: [
            {
                ...generateEmptyPokemon(),
                id: "current-pokemon",
                species: "Pikachu",
            },
        ],
        nuzlockes: {
            currentId: "current-save",
            saves: [],
        },
    };

    return {
        selectPokemon: vi.fn() as unknown as HotkeysProps["selectPokemon"],
        deletePokemon: vi.fn() as unknown as HotkeysProps["deletePokemon"],
        addPokemon: vi.fn() as unknown as HotkeysProps["addPokemon"],
        newNuzlocke: vi.fn() as unknown as HotkeysProps["newNuzlocke"],
        updateNuzlocke: vi.fn() as unknown as HotkeysProps["updateNuzlocke"],
        replaceState: vi.fn() as unknown as HotkeysProps["replaceState"],
        changeEditorSize: vi.fn() as unknown as HotkeysProps["changeEditorSize"],
        toggleDialog: vi.fn() as unknown as HotkeysProps["toggleDialog"],
        editPokemon: vi.fn() as unknown as HotkeysProps["editPokemon"],
        editStyle: vi.fn() as unknown as HotkeysProps["editStyle"],
        pokemon: currentState.pokemon,
        boxes: currentState.box,
        selectedId: "",
        editor: currentState.editor,
        style: currentState.style,
        customHotkeys: {},
        currentState,
        nuzlockes: currentState.nuzlockes,
        ...overrides,
    };
};

describe("<Hotkeys />", () => {
    it("saves the current run and replaces live state when Shift+N creates a new nuzlocke", () => {
        const props = createProps();
        const hotkeys = new HotkeysBase(props);

        (hotkeys as unknown as { newNuzlocke: () => void }).newNuzlocke();

        expect(props.updateNuzlocke).toHaveBeenCalledWith(
            "current-save",
            expect.any(String),
        );
        expect(props.newNuzlocke).toHaveBeenCalledWith(expect.any(String), {
            isCopy: false,
        });
        expect(props.replaceState).toHaveBeenCalledWith(
            stateWithoutNuzlockes(createDefaultState()),
        );

        const outgoingSave = JSON.parse(
            (props.updateNuzlocke as unknown as ReturnType<typeof vi.fn>).mock
                .calls[0][1],
        );
        const newSave = JSON.parse(
            (props.newNuzlocke as unknown as ReturnType<typeof vi.fn>).mock
                .calls[0][0],
        );

        expect(outgoingSave.pokemon[0].species).toBe("Pikachu");
        expect(outgoingSave.nuzlockes).toBeUndefined();
        expect(outgoingSave.editorHistory).toBeUndefined();
        expect(outgoingSave.style.editorDarkMode).toBeUndefined();
        expect(newSave.nuzlockes).toBeUndefined();
        expect(newSave.editorHistory).toBeUndefined();
        expect(newSave.style.editorDarkMode).toBeUndefined();
    });

    it("uses the keydown key when a shifted keyup reports lowercase", () => {
        const props = createProps();
        const hotkeys = new HotkeysBase(props);
        const target = document.createElement("div");
        document.body.appendChild(target);

        try {
            hotkeys.componentDidMount();
            target.dispatchEvent(
                new KeyboardEvent("keydown", {
                    key: "N",
                    code: "KeyN",
                    shiftKey: true,
                    bubbles: true,
                }),
            );
            target.dispatchEvent(
                new KeyboardEvent("keyup", {
                    key: "n",
                    code: "KeyN",
                    shiftKey: false,
                    bubbles: true,
                }),
            );
        } finally {
            hotkeys.componentWillUnmount();
            target.remove();
        }

        expect(props.newNuzlocke).toHaveBeenCalledOnce();
        expect(props.replaceState).toHaveBeenCalledOnce();
        expect(props.addPokemon).not.toHaveBeenCalled();
    });

    it("keeps existing saves when Shift+N starts a new run", () => {
        vi.useFakeTimers();
        window.localStorage.clear();
        const { store, unsubscribePersistence } = createNuzlockeStore({
            enableLogger: false,
            storage: window.localStorage,
        });

        try {
            const pokemonId = store.getState().pokemon[0].id;
            store.dispatch(editPokemon({ nickname: "Keeper" }, pokemonId));
            store.dispatch(
                newNuzlocke(serializeNuzlockeSaveData(store.getState()), {
                    isCopy: false,
                }),
            );

            const before = store.getState();
            const props = createProps({
                currentState: before,
                nuzlockes: before.nuzlockes,
                pokemon: before.pokemon,
                updateNuzlocke: ((id: string, data: string) => {
                    store.dispatch(updateNuzlocke(id, data));
                }) as HotkeysProps["updateNuzlocke"],
                newNuzlocke: ((
                    data: string,
                    meta: { isCopy: boolean },
                ) => {
                    store.dispatch(newNuzlocke(data, meta));
                }) as HotkeysProps["newNuzlocke"],
                replaceState: ((next) => {
                    store.dispatch(replaceState(next));
                }) as HotkeysProps["replaceState"],
            });

            const hotkeys = new HotkeysBase(props);
            (hotkeys as unknown as { newNuzlocke: () => void }).newNuzlocke();

            const after = store.getState();
            const kept = after.nuzlockes.saves.find(
                (save) => save.id === before.nuzlockes.currentId,
            );

            expect(after.nuzlockes.saves).toHaveLength(2);
            expect(JSON.parse(kept?.data ?? "{}").pokemon[0].nickname).toBe(
                "Keeper",
            );
            expect(after.nuzlockes.currentId).not.toBe(
                before.nuzlockes.currentId,
            );
            expect(after.pokemon[0].nickname).toBe("");
            vi.runAllTimers();
        } finally {
            unsubscribePersistence();
            vi.useRealTimers();
            window.localStorage.clear();
        }
    });
});
