import { State } from "state";
import { Styles } from "./styleDefaults";
import { omit } from "ramda";

export const stripEditorDarkModeForExport = (state: State) => {
    const baseState = omit(
        ["nuzlockes", "router", "._persist", "_persist", "editorHistory"],
        state,
    ) as {
        style?: Styles;
        [key: string]: unknown;
    };
    const { editorDarkMode: _omit, ...styleWithoutDarkMode } =
        baseState.style || {};

    return {
        ...baseState,
        style: styleWithoutDarkMode,
    };
};

export const serializeNuzlockeJson = (state: State) =>
    JSON.stringify(stripEditorDarkModeForExport(state));

export const stripNuzlockeSaveData = (state: State) => {
    const baseState = omit(["nuzlockes", "editorHistory"], state) as {
        style?: Styles;
        [key: string]: unknown;
    };
    const { editorDarkMode: _omit, ...styleWithoutDarkMode } =
        baseState.style || {};

    return {
        ...baseState,
        style: styleWithoutDarkMode,
    };
};

export const serializeNuzlockeSaveData = (state: State) =>
    JSON.stringify(stripNuzlockeSaveData(state));

// createDefaultState() carries an empty save index. REPLACE_STATE applies
// that index and would delete every saved run, so new-run resets omit it.
export const stateWithoutNuzlockes = (state: State) =>
    omit(["nuzlockes"], state) as Omit<State, "nuzlockes">;

export const formatNuzlockeSaveData = (state: State) =>
    JSON.stringify(stripNuzlockeSaveData(state), null, 2);
