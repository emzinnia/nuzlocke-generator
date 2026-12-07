import { vi } from "vitest";
import { editPokemon, newNuzlocke, replaceState, updateNuzlocke } from "actions";
import { State } from "state";
import { createDefaultState, createNuzlockeStore } from "store";
import { serializeNuzlockeSaveData } from "utils";
import { NuzlockeSaveBase, NuzlockeSaveControlsProps } from "../NuzlockeSave";

type CopyableNuzlockeSave = {
    copyNuzlocke: (data: string, isCurrent: boolean) => void;
};

const createSerializedState = (customName: string) => {
    const state = createDefaultState();

    return JSON.stringify({
        ...state,
        game: {
            ...state.game,
            customName,
        },
    });
};

const createProps = (
    state: string,
): NuzlockeSaveControlsProps => ({
    nuzlockes: {
        currentId: "current-save",
        saves: [
            {
                id: "current-save",
                data: createSerializedState("stale-current"),
            },
            {
                id: "other-save",
                data: createSerializedState("other-save"),
            },
        ],
    },
    state,
    darkMode: false,
    updateNuzlocke: vi.fn(),
    deleteNuzlocke: vi.fn(),
    newNuzlocke: vi.fn(),
    switchNuzlocke: vi.fn(),
    replaceState: vi.fn(),
    updateSwitchNuzlocke: vi.fn(),
});

const createComponent = (props: NuzlockeSaveControlsProps) =>
    new NuzlockeSaveBase(props) as unknown as CopyableNuzlockeSave;

describe("<NuzlockeSave />", () => {
    it("copies the live state when copying the current nuzlocke", () => {
        const liveState = createSerializedState("live-current");
        const props = createProps(liveState);
        const component = createComponent(props);

        component.copyNuzlocke(props.nuzlockes.saves[0].data, true);

        expect(props.updateNuzlocke).toHaveBeenCalledWith(
            "current-save",
            liveState,
        );
        expect(props.newNuzlocke).toHaveBeenCalledWith(liveState, {
            isCopy: true,
        });
        expect(props.replaceState).toHaveBeenCalledWith(
            JSON.parse(liveState) as State,
        );
    });

    it("saves the current nuzlocke before loading a copied saved nuzlocke", () => {
        const liveState = createSerializedState("live-current");
        const otherState = createSerializedState("other-save");
        const props = createProps(liveState);
        const component = createComponent(props);

        component.copyNuzlocke(otherState, false);

        expect(props.updateNuzlocke).toHaveBeenCalledWith(
            "current-save",
            liveState,
        );
        expect(props.newNuzlocke).toHaveBeenCalledWith(otherState, {
            isCopy: true,
        });
        expect(props.replaceState).toHaveBeenCalledWith(
            JSON.parse(otherState) as State,
        );
    });
});

import { getReplacementNuzlockeSave } from "../NuzlockeSave";

describe("NuzlockeSave helpers", () => {
    const saves = [
        { id: "b-save", data: "{\"game\":{\"name\":\"Blue\"}}" },
        { id: "a-save", data: "{\"game\":{\"name\":\"Red\"}}" },
    ];

    it("selects a remaining save when the current first save is deleted", () => {
        expect(getReplacementNuzlockeSave(saves, "a-save")?.id).toBe(
            "b-save",
        );
    });

    it("keeps existing saves when New Nuzlocke replaces the editor", () => {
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
            const props = createProps(serializeNuzlockeSaveData(before));
            props.nuzlockes = before.nuzlockes;
            props.updateNuzlocke = ((id: string, data: string) => {
                store.dispatch(updateNuzlocke(id, data));
            }) as NuzlockeSaveControlsProps["updateNuzlocke"];
            props.newNuzlocke = ((data: string, meta: { isCopy: boolean }) => {
                store.dispatch(newNuzlocke(data, meta));
            }) as NuzlockeSaveControlsProps["newNuzlocke"];
            props.replaceState = ((next) => {
                store.dispatch(replaceState(next));
            }) as NuzlockeSaveControlsProps["replaceState"];

            const component = new NuzlockeSaveBase(
                props,
            ) as unknown as {
                startNewNuzlocke: () => void;
            };
            component.startNewNuzlocke();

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
