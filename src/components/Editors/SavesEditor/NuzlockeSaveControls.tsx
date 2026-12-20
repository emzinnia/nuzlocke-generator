import * as React from "react";
import { Button, Intent } from "@blueprintjs/core";
import { newNuzlocke, replaceState, updateNuzlocke } from "actions";
import { HotkeyIndicator } from "components/Common/Shared";
import { createDefaultState } from "store";
import { useStore } from "store/reactZustand";
import { serializeNuzlockeSaveData } from "utils";
import { NuzlockeSave } from "./NuzlockeSave";
import { BaseEditor } from "components/Editors/BaseEditor/BaseEditor";

export function NuzlockeSaveControls() {
    const { dispatch, getState } = useStore();
    const startRun = () => {
        const current = getState();
        if (current.nuzlockes.currentId) {
            dispatch(
                updateNuzlocke(current.nuzlockes.currentId, serializeNuzlockeSaveData(current)),
            );
        }
        const data = createDefaultState();
        dispatch(newNuzlocke(serializeNuzlockeSaveData(data), { isCopy: false }));
        dispatch(replaceState(data));
    };
    return (
        <BaseEditor
            name="Saves"
            icon="floppy-disk"
            action={
                <Button intent={Intent.SUCCESS} icon="add" onClick={startRun}>
                    New Nuzlocke <HotkeyIndicator hotkey="shift+n" showModifier={false} />
                </Button>
            }
        >
            <NuzlockeSave />
        </BaseEditor>
    );
}
