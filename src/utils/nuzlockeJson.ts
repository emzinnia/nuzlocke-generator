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

export const formatNuzlockeSaveData = (state: State) =>
    JSON.stringify(stripNuzlockeSaveData(state), null, 2);

// REPLACE_STATE keeps the open run's value for any slice a payload omits. That
// suits partial imports, but a slot saved before one of these lists existed
// would pick up the previous run's entries, and then be saved with them.
const emptyRunLists = (): Partial<State> => ({
    customAreas: [],
    excludedAreas: [],
    customTypes: [],
    customMoveMap: [],
    stats: [],
});

// Older save slots can still embed the whole catalog. REPLACE_STATE now
// applies a non-blank nuzlockes payload, so loading that blob would replace
// the live save list and drop runs created after the slot was written.
export const parseNuzlockeSaveData = (data: string): Partial<State> => {
    const parsed: unknown = JSON.parse(data);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Data is not in correct format.");
    }

    const {
        nuzlockes: _nuzlockes,
        editorHistory: _editorHistory,
        ...save
    } = parsed as Partial<State> & Record<string, unknown>;

    return { ...emptyRunLists(), ...save };
};
