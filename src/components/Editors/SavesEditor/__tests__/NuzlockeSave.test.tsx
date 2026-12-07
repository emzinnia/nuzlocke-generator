import { vi } from "vitest";
import { newNuzlocke, replaceState, updateNuzlocke } from "actions";
import { appReducers } from "reducers";
import { State } from "state";
import { createDefaultState } from "store";
import { generateEmptyPokemon } from "utils";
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

    it("keeps previously saved runs when New Nuzlocke resets the editor", () => {
        const blank = createDefaultState();
        const live = {
            ...blank,
            pokemon: [
                {
                    ...generateEmptyPokemon(),
                    id: "pika",
                    species: "Pikachu",
                },
            ],
            nuzlockes: {
                currentId: "save-a",
                saves: [
                    { id: "save-a", data: "stale" },
                    { id: "save-b", data: JSON.stringify({ note: "Mudkip" }) },
                ],
            },
        };
        let state: State = live;
        const apply = (action: Parameters<typeof appReducers>[1]) => {
            state = appReducers(
                state as unknown as Parameters<typeof appReducers>[0],
                action,
            ) as unknown as State;
        };
        const props = createProps(JSON.stringify(live));
        props.nuzlockes = live.nuzlockes;
        props.updateNuzlocke = ((id: string, data: string) => {
            apply(updateNuzlocke(id, data));
        }) as NuzlockeSaveControlsProps["updateNuzlocke"];
        props.newNuzlocke = ((data: string, options: { isCopy: boolean }) => {
            apply(newNuzlocke(data, options));
        }) as NuzlockeSaveControlsProps["newNuzlocke"];
        props.replaceState = ((next: Partial<State>) => {
            apply(replaceState(next));
        }) as NuzlockeSaveControlsProps["replaceState"];

        (
            new NuzlockeSaveBase(props) as unknown as {
                createNewNuzlocke: () => void;
            }
        ).createNewNuzlocke();

        expect(state.nuzlockes.saves.map((save) => save.id)).toEqual([
            "save-a",
            "save-b",
            state.nuzlockes.currentId,
        ]);
        expect(JSON.parse(state.nuzlockes.saves[0].data).pokemon[0].species).toBe(
            "Pikachu",
        );
        expect(state.nuzlockes.saves[1].data).toContain("Mudkip");
        expect(state.pokemon).toEqual(blank.pokemon);
        expect(state.nuzlockes.currentId).not.toBe("save-a");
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
});
