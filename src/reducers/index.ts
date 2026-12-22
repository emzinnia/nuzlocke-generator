import { combineReducers } from "redux";
import { ADD_POKEMON, REPLACE_STATE, SYNC_STATE_FROM_HISTORY } from "../actions";
import { syncPokemonTypes } from "utils/syncPokemonTypes";

import { nuzlockes } from "./nuzlocke";
import { pokemon } from "./pokemon";
import { box } from "./box";
import { confirmation } from "./confirmation";
import { selectedId } from "./selectedId";
import { game } from "./game";
import { trainer } from "./trainer";
import { history } from "./history";
import { style } from "./style";
import { sawRelease } from "./sawRelease";
import { editor } from "./editor";
import { rules } from "./rules";
import { checkpoints } from "./checkpoints";
import { customMoveMap } from "./customMoveMap";
import { stats } from "./stats";
import { customTypes } from "./customTypes";
import { editorHistory } from "./editorHistory";
import { excludedAreas, customAreas } from "./areas";
import { view } from "./view";
import { hotkeys } from "./hotkeys";
import { saveUploadSettings } from "./saveUploadSettings";

export const reducers = {
    box,
    checkpoints,
    confirmation,
    customAreas,
    customMoveMap,
    customTypes,
    editorHistory,
    excludedAreas,
    game,
    hotkeys,
    nuzlockes,
    pokemon,
    editor,
    saveUploadSettings,
    selectedId,
    sawRelease,
    trainer,
    history,
    rules,
    stats,
    style,
    view,
};

const combined = combineReducers(reducers);
const rosterActions = new Set<string>([
    REPLACE_STATE,
    SYNC_STATE_FROM_HISTORY,
    ADD_POKEMON,
    "persist/REHYDRATE",
]);

// Resolve both slices together so an import can replace either or both, and
// game changes and their type updates stay in the same undo history entry.
export const appReducers: typeof combined = (state, action) => {
    const next = combined(state, action);
    if (state?.game?.name !== next.game.name || rosterActions.has(action.type)) {
        const roster = syncPokemonTypes(next.pokemon, next.game.name);
        if (roster !== next.pokemon) return { ...next, pokemon: roster };
    }
    return next;
};
