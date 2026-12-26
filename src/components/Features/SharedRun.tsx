import * as React from "react";
import { Button, Classes, Intent, Spinner } from "@blueprintjs/core";
import { newNuzlocke, replaceState, updateNuzlocke } from "actions";
import type { State } from "state";
import { createDefaultState } from "store";
import { Provider, useStore } from "store/reactZustand";
import { createReduxCompatibleZustandStore } from "store/zustandReduxStore";
import { serializeNuzlockeSaveData } from "utils/nuzlockeJson";
import { readRunLink } from "utils/runLink";
import { getRunSnapshot } from "utils/runSnapshot";
import { listOfTrainers } from "utils/data/listOfTrainers";
import { Result } from "./Result/Result";
import "./sharedRun.css";

type Run = Awaited<ReturnType<typeof readRunLink>>;

// Result and its descendants read from the nearest provider. Previewing or
// selecting a Pokémon here must never dispatch into the recipient's editor.
function RunPreview({ run }: { run: Run }) {
    const [store] = React.useState(() => {
        // A link should not fetch sender-provided image URLs just by being opened.
        const initialState = {
            ...createDefaultState(),
            ...run,
            style: { ...run.style, backgroundImage: "" },
            trainer: {
                ...run.trainer,
                image: listOfTrainers.includes(run.trainer.image?.toLowerCase() ?? "")
                    ? run.trainer.image
                    : undefined,
            },
            pokemon: run.pokemon.map(({ customImage, customIcon, customItemImage, ...p }) => p),
            checkpoints: run.checkpoints.map((badge) =>
                /^(http|data)/i.test(badge.image) ? { ...badge, image: "unknown" } : badge,
            ),
        };
        return createReduxCompatibleZustandStore({
            initialState,
            reducer: () => initialState,
        });
    });
    return (
        <Provider store={store}>
            <Result preview />
        </Provider>
    );
}

const hasRunContent = (state: State) =>
    JSON.stringify(getRunSnapshot(state)) !== JSON.stringify(getRunSnapshot(createDefaultState()));

interface SharedRunProps {
    hash: string;
    onClose: () => void;
}

export default function SharedRun({ hash, onClose }: SharedRunProps) {
    const { dispatch, getState } = useStore();
    const [run, setRun] = React.useState<Run>();
    const [failed, setFailed] = React.useState(false);
    const [actualSize, setActualSize] = React.useState(false);
    const [width, setWidth] = React.useState(window.innerWidth);
    React.useEffect(() => {
        const resize = () => setWidth(window.innerWidth);
        window.addEventListener("resize", resize);
        return () => window.removeEventListener("resize", resize);
    }, []);
    React.useEffect(() => {
        let cancelled = false;
        readRunLink(hash).then(
            (data) => {
                if (!cancelled) setRun(data);
            },
            () => {
                if (!cancelled) setFailed(true);
            },
        );
        return () => {
            cancelled = true;
        };
    }, [hash]);

    const saveCopy = () => {
        if (!run) return;
        const current = getState();
        if (current.nuzlockes.currentId) {
            dispatch(
                updateNuzlocke(current.nuzlockes.currentId, serializeNuzlockeSaveData(current)),
            );
        } else if (hasRunContent(current)) {
            // The editor normally creates this slot, but a link can open before it ever mounts.
            dispatch(newNuzlocke(serializeNuzlockeSaveData(current), { isCopy: false }));
        }
        dispatch(replaceState(run));
        dispatch(newNuzlocke(serializeNuzlockeSaveData(getState()), { isCopy: true }));
        onClose();
    };

    const dark = getState().style.editorDarkMode;
    const resultWidth = Number.parseInt(String(run?.style.resultWidth), 10) || 1200;
    const scale = Math.min(1, (width - 24) / resultWidth);
    const zoomLabel = actualSize ? "Fit to screen" : "Actual size";
    return (
        <main className={`shared-run ${dark ? Classes.DARK : ""}`}>
            <header>
                <strong>Shared run</strong>
                {run && scale < 1 && (
                    <Button
                        icon={actualSize ? "zoom-to-fit" : "zoom-in"}
                        title={zoomLabel}
                        aria-label={zoomLabel}
                        onClick={() => setActualSize(!actualSize)}
                    />
                )}
                {run && (
                    <Button icon="duplicate" intent={Intent.PRIMARY} onClick={saveCopy}>
                        Save a Copy
                    </Button>
                )}
                <Button icon="cross" title="Close" aria-label="Close" onClick={onClose} />
            </header>
            {failed ? (
                <p role="alert">
                    This run link is invalid or incomplete. Ask the sender for a new link.
                </p>
            ) : run ? (
                <div style={{ zoom: actualSize ? 1 : scale }}>
                    <RunPreview run={run} />
                </div>
            ) : (
                <Spinner aria-label="Opening shared run" />
            )}
        </main>
    );
}
