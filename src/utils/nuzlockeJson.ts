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

// A blank run is a full default state, and that object includes the empty
// save index. REPLACE_STATE applies `nuzlockes` whenever the key is present,
// so passing the default through would drop every stored run.
export const omitNuzlockeIndex = <T extends { nuzlockes?: unknown }>(
    state: T,
): Omit<T, "nuzlockes"> => {
    const { nuzlockes: _omit, ...editorState } = state;
    return editorState;
};

export const formatNuzlockeSaveData = (state: State) =>
    JSON.stringify(stripNuzlockeSaveData(state), null, 2);
