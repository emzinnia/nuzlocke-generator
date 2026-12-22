import { vi } from "vitest";
import { createDefaultState, createNuzlockeStore } from "store";
import {
    parseNuzlockeSaveData,
    serializeNuzlockeSaveData,
} from "utils/nuzlockeJson";
import {
    newNuzlocke,
    replaceState,
    updateNuzlocke,
    updateSwitchNuzlocke,
} from "actions";
import { NuzlockeSaveBase, NuzlockeSaveControlsProps } from "../NuzlockeSave";
import { getReplacementNuzlockeSave } from "../NuzlockeSave";

type CopyableNuzlockeSave = {
    copyNuzlocke: (data: string, isCurrent: boolean) => void;
    switchToNuzlocke: (id: string, data: string) => void;
};

const createSerializedState = (customName: string) => {
    const state = createDefaultState();

    return serializeNuzlockeSaveData({
        ...state,
        game: {
            ...state.game,
            customName,
        },
    });
};

const withEmbeddedCatalog = (saveData: string) =>
    JSON.stringify({
        ...JSON.parse(saveData),
        nuzlockes: {
            currentId: "legacy-run",
            saves: [{ id: "legacy-run", data: "{}" }],
        },
    });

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
        const parsedLiveState = parseNuzlockeSaveData(liveState);

        component.copyNuzlocke(props.nuzlockes.saves[0].data, true);

        expect(props.updateNuzlocke).toHaveBeenCalledWith(
            "current-save",
            liveState,
        );
        expect(props.newNuzlocke).toHaveBeenCalledWith(
            JSON.stringify(parsedLiveState),
            {
                isCopy: true,
            },
        );
        expect(props.replaceState).toHaveBeenCalledWith(parsedLiveState);
    });

    it("saves the current nuzlocke before loading a copied saved nuzlocke", () => {
        const liveState = createSerializedState("live-current");
        const otherState = createSerializedState("other-save");
        const props = createProps(liveState);
        const component = createComponent(props);
        const parsedOtherState = parseNuzlockeSaveData(otherState);

        component.copyNuzlocke(otherState, false);

        expect(props.updateNuzlocke).toHaveBeenCalledWith(
            "current-save",
            liveState,
        );
        expect(props.newNuzlocke).toHaveBeenCalledWith(
            JSON.stringify(parsedOtherState),
            {
                isCopy: true,
            },
        );
        expect(props.replaceState).toHaveBeenCalledWith(parsedOtherState);
    });

    it("drops an embedded catalog when copying a legacy save slot", () => {
        const liveState = createSerializedState("live-current");
        const dirtyOtherState = withEmbeddedCatalog(
            createSerializedState("other-save"),
        );
        const props = createProps(liveState);
        const component = createComponent(props);

        component.copyNuzlocke(dirtyOtherState, false);

        const copied = vi.mocked(props.newNuzlocke).mock.calls[0][0] as string;
        const restored = vi.mocked(props.replaceState).mock.calls[0][0];

        expect(JSON.parse(copied).nuzlockes).toBeUndefined();
        expect(JSON.parse(copied).game.customName).toBe("other-save");
        expect(restored.nuzlockes).toBeUndefined();
        expect(restored.game?.customName).toBe("other-save");
    });

    it("drops an embedded catalog when switching to a legacy save slot", () => {
        const liveState = createSerializedState("live-current");
        const dirtyOtherState = withEmbeddedCatalog(
            createSerializedState("other-save"),
        );
        const props = createProps(liveState);
        const component = createComponent(props);

        component.switchToNuzlocke("other-save", dirtyOtherState);

        expect(props.updateSwitchNuzlocke).toHaveBeenCalledWith(
            "current-save",
            "other-save",
            liveState,
        );
        const restored = vi.mocked(props.replaceState).mock.calls[0][0];
        expect(restored.nuzlockes).toBeUndefined();
        expect(restored.game?.customName).toBe("other-save");
    });
});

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

describe("legacy save slot catalog", () => {
    it("keeps later runs when switching to a slot that still embeds a catalog", () => {
        window.localStorage.clear();
        const { store, unsubscribePersistence } = createNuzlockeStore({
            enableLogger: false,
            storage: window.localStorage,
        });

        try {
            store.dispatch(
                newNuzlocke(createSerializedState("first"), { isCopy: false }),
            );
            const firstId = store.getState().nuzlockes.currentId;
            store.dispatch(
                newNuzlocke(createSerializedState("second"), { isCopy: false }),
            );
            store.dispatch(
                newNuzlocke(createSerializedState("third"), { isCopy: false }),
            );
            const thirdId = store.getState().nuzlockes.currentId;
            const dirtyFirst = withEmbeddedCatalog(
                JSON.stringify({
                    ...JSON.parse(createSerializedState("first")),
                    trainer: {
                        ...createDefaultState().trainer,
                        name: "Legacy",
                    },
                }),
            );

            store.dispatch(updateNuzlocke(firstId, dirtyFirst));

            const component = new NuzlockeSaveBase({
                nuzlockes: store.getState().nuzlockes,
                state: serializeNuzlockeSaveData(store.getState()),
                updateNuzlocke: (id, data) =>
                    store.dispatch(updateNuzlocke(id, data)),
                deleteNuzlocke: vi.fn(),
                newNuzlocke: vi.fn(),
                switchNuzlocke: vi.fn(),
                replaceState: (next) => store.dispatch(replaceState(next)),
                updateSwitchNuzlocke: (id, newId, data) =>
                    store.dispatch(updateSwitchNuzlocke(id, newId, data)),
            }) as unknown as CopyableNuzlockeSave;

            component.switchToNuzlocke(firstId, dirtyFirst);

            const saved = store.getState().nuzlockes;
            expect(saved.saves.map((entry) => entry.id)).toContain(thirdId);
            expect(saved.saves).toHaveLength(3);
            expect(saved.currentId).toBe(firstId);
            expect(store.getState().trainer.name).toBe("Legacy");
        } finally {
            unsubscribePersistence();
            window.localStorage.clear();
        }
    });
});
