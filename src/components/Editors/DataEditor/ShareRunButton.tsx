import * as React from "react";
import { Button, Checkbox, Classes, Dialog, Intent } from "@blueprintjs/core";
import { useStore } from "store/reactZustand";
import { createRunLink } from "utils/runLink";
import { teamOnlyRun } from "utils/runSnapshot";

export function ShareRunButton() {
    const { getState } = useStore();
    const [open, setOpen] = React.useState(false);
    const [link, setLink] = React.useState("");
    const [error, setError] = React.useState("");
    const [message, setMessage] = React.useState("");
    const [teamOnly, setTeamOnly] = React.useState(false);
    const input = React.useRef<HTMLInputElement>(null);

    React.useEffect(() => {
        if (!open) return;
        let cancelled = false;
        const current = getState();
        createRunLink(teamOnly ? teamOnlyRun(current) : current).then(
            (url) => {
                if (!cancelled) setLink(url);
            },
            (reason) => {
                if (cancelled) return;
                setError(
                    reason instanceof RangeError
                        ? "This run is too large for a link. Try removing embedded images."
                        : "Couldn’t create a link. Try again in a current browser.",
                );
            },
        );
        return () => {
            cancelled = true;
        };
    }, [open, getState, teamOnly]);

    const reset = (onlyTeam: boolean) => {
        setLink("");
        setError("");
        setMessage("");
        setTeamOnly(onlyTeam);
    };

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(link);
            setMessage("Link copied.");
        } catch {
            input.current?.focus();
            input.current?.select();
            setMessage("The link is selected. Use Copy on your device to copy it.");
        }
    };

    const share = async () => {
        try {
            await navigator.share({ title: "Nuzlocke run", url: link });
        } catch (reason) {
            if (reason instanceof Error && reason.name === "AbortError") return;
            setMessage("Couldn’t open sharing. Use Copy Link instead.");
        }
    };

    return (
        <>
            <Button
                data-testid="share-run-button"
                icon="share"
                onClick={() => {
                    reset(false);
                    setOpen(true);
                }}
            >
                Share Run
            </Button>
            <Dialog
                title="Share Run"
                icon="share"
                isOpen={open}
                onClose={() => setOpen(false)}
                className={getState().style.editorDarkMode ? Classes.DARK : ""}
                style={{ maxWidth: "calc(100vw - 2rem)" }}
            >
                <div className={Classes.DIALOG_BODY}>
                    <p>
                        Anyone with the link can view and save a copy of
                        {teamOnly
                            ? " your visible team"
                            : " this run, including notes and hidden Pokémon"}
                        . Later edits won’t change the snapshot.
                    </p>
                    {(teamOnly || link.length > 2000 || error) && (
                        <Checkbox
                            checked={teamOnly}
                            onChange={(event) => reset(event.currentTarget.checked)}
                            label="Shorter link with just the visible team and trainer"
                        />
                    )}
                    {error ? (
                        <div role="alert">{error}</div>
                    ) : (
                        <input
                            ref={input}
                            className={`${Classes.INPUT} ${Classes.FILL}`}
                            aria-label="Run link"
                            readOnly
                            value={link}
                            placeholder="Creating link…"
                            onFocus={(event) => event.currentTarget.select()}
                            onClick={(event) => event.currentTarget.select()}
                        />
                    )}
                    {link.length > 2000 && (
                        <p className={Classes.TEXT_MUTED}>
                            This is a long link. Some chat apps may cut it short.
                        </p>
                    )}
                    <div role="status">{message}</div>
                </div>
                <div className={Classes.DIALOG_FOOTER}>
                    <div className={Classes.DIALOG_FOOTER_ACTIONS}>
                        {typeof navigator.share === "function" && (
                            <Button icon="share" disabled={!link} onClick={share}>
                                Share…
                            </Button>
                        )}
                        <Button icon="link" intent={Intent.PRIMARY} disabled={!link} onClick={copy}>
                            Copy Link
                        </Button>
                    </div>
                </div>
            </Dialog>
        </>
    );
}
