import { State } from "state";

// Legacy JSON exports embed the whole save catalog under `nuzlockes`.
// REPLACE_STATE applies a non-blank catalog, so leaving the key in place
// deletes every local run and writes the file's list on the next persist.
// Drop it here. The import then appends this file as one new save.
export const prepareImportedNuzlockeState = (
    current: Partial<State>,
    imported: Partial<State>,
    override: boolean,
): Partial<State> => {
    const nextState: Partial<State> = {
        ...(override ? imported : current),
    };

    if (Array.isArray(imported.customMoveMap)) {
        nextState.customMoveMap = imported.customMoveMap;
    } else {
        delete nextState.customMoveMap;
    }

    delete nextState.nuzlockes;
    return nextState;
};
