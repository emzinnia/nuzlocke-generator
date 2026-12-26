import type { AnyAction, Middleware, Reducer } from "redux";
import { createLogger } from "redux-logger";
// @TODO: figure out this deprecation
import { createBrowserHistory } from "history";
import { useStore } from "zustand";
import { appReducers } from "../reducers";
import { State } from "state";
import { replaceState } from "../actions";
import { historyMiddleware } from "../middleware/historyMiddleware";
import { setEditorDarkModePreference } from "utils";
import {
    PERSIST_KEY,
    getBrowserStorage,
    hasPersistedChange,
    pickRunData,
    purgePersistedState,
    readPersistedState,
    writePersistedState,
} from "./persistence";
import { reportPersistFailure } from "./persistFailure";
import {
    createReduxCompatibleZustandStore,
    ReduxCompatibleZustandStore,
} from "./zustandReduxStore";

const REHYDRATE_ACTION = "persist/REHYDRATE";

export const history = createBrowserHistory();

export const createDefaultState = (): State =>
    appReducers(
        undefined,
        { type: "@@zustand/INIT" } as AnyAction,
    ) as unknown as State;

export const createMiddlewares = (enableLogger: boolean): Middleware[] => {
    const middlewares: Middleware[] = [historyMiddleware];

    if (enableLogger) {
        const loggerMiddleware = createLogger();
        middlewares.push(loggerMiddleware as Middleware);
    }

    return middlewares;
};

export interface Persistor {
    flush: () => Promise<void>;
    purge: () => Promise<void>;
}

interface CreatePersistorOptions {
    storage?: Storage;
    store: ReduxCompatibleZustandStore;
}

const createPersistor = ({
    storage,
    store,
}: CreatePersistorOptions): Persistor => ({
    flush: () =>
        Promise.resolve().then(() => {
            const wrote = writePersistedState(store.getState(), storage);
            if (!wrote) {
                throw new Error("Failed to persist state to localStorage");
            }
        }),
    purge: () =>
        Promise.resolve().then(() => {
            purgePersistedState(storage);
        }),
});

export interface CreateNuzlockeStoreOptions {
    enableLogger?: boolean;
    storage?: Storage;
}

export const createNuzlockeStore = ({
    enableLogger = !import.meta.env.PROD && import.meta.env.MODE !== "test",
    storage = getBrowserStorage(),
}: CreateNuzlockeStoreOptions = {}) => {
    const initialState = {
        ...createDefaultState(),
        ...readPersistedState(storage),
    } as State;
    const store = createReduxCompatibleZustandStore({
        initialState,
        middlewares: createMiddlewares(enableLogger),
        reducer: appReducers as unknown as Reducer<State, AnyAction>,
    });
    const persistor = createPersistor({ storage, store });

    let lastPersisted: State | undefined;
    let adopting = false;
    const unsubscribeStore = store.subscribe(() => {
        const state = store.getState();
        const changed = !lastPersisted || hasPersistedChange(lastPersisted, state);
        lastPersisted = state;
        // Undo bookkeeping isn't stored. Writing for it, or for data just read
        // from storage, could overwrite a newer edit from another tab.
        if (adopting || !changed) return;

        // Auto-persist must catch Storage failures (e.g. QuotaExceededError).
        // Without this, `void flush()` becomes an unhandled rejection and
        // later reloads silently restore the last successful snapshot.
        void persistor.flush().catch((error) => {
            reportPersistFailure(error);
        });
    });

    // Every tab writes the whole library, so a tab left open would overwrite
    // runs saved in another one (e.g. a copy saved from a shared link).
    const adoptOtherTab = (event: StorageEvent) => {
        if (event.key !== PERSIST_KEY || event.storageArea !== storage) return;
        // Events can arrive late. Read what is stored now.
        const stored = readPersistedState(storage);
        if (!stored) return;
        const incoming = pickRunData(stored);
        if (JSON.stringify(incoming) === JSON.stringify(pickRunData(store.getState()))) return;
        adopting = true;
        try {
            store.dispatch(replaceState(incoming) as unknown as AnyAction);
        } finally {
            adopting = false;
        }
    };
    if (typeof window !== "undefined") window.addEventListener("storage", adoptOtherTab);

    const unsubscribePersistence = () => {
        unsubscribeStore();
        if (typeof window !== "undefined") window.removeEventListener("storage", adoptOtherTab);
    };

    store.dispatch({ type: REHYDRATE_ACTION } as AnyAction);

    return {
        persistor,
        store,
        unsubscribePersistence,
        zustandStore: store.zustandStore,
    };
};

const nuzlockeStore = createNuzlockeStore();

export const store = nuzlockeStore.store;
export const persistor = nuzlockeStore.persistor;
export const zustandStore = nuzlockeStore.zustandStore;

export const useNuzlockeStore = <T>(
    selector: (state: State) => T,
) => useStore(zustandStore, selector);

let lastEditorDarkMode = store.getState().style?.editorDarkMode;
if (typeof lastEditorDarkMode === "boolean") {
    setEditorDarkModePreference(lastEditorDarkMode);
}

store.subscribe(() => {
    const currentEditorDarkMode = store.getState().style?.editorDarkMode;
    if (
        typeof currentEditorDarkMode !== "boolean" ||
        currentEditorDarkMode === lastEditorDarkMode
    ) {
        return;
    }
    lastEditorDarkMode = currentEditorDarkMode;
    setEditorDarkModePreference(currentEditorDarkMode);
});
