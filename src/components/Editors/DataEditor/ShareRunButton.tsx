import * as React from "react";
import { Button, Classes, Dialog, Intent } from "@blueprintjs/core";
import { useStore } from "store/reactZustand";
import { createRunLink } from "utils/runLink";

export function ShareRunButton() {
    const { getState } = useStore();
    const [open, setOpen] = React.useState(false);
    const [snapshot, setSnapshot] = React.useState<{
        link: string;
        count: number;
        layout: string;
    }>();
    const [error, setError] = React.useState("");
    const [message, setMessage] = React.useState("");
    const input = React.useRef<HTMLInputElement>(null);
    const link = snapshot?.link ?? "";

    React.useEffect(() => {
        if (!open) return;
        let cancelled = false;
        const current = getState();
        const layout = [
            current.style.customCSS && "CSS",
            current.style.customTeamHTML && "team HTML",
        ]
            .filter(Boolean)
            .join(" and ");
        createRunLink(current).then(
            (link) => {
                if (!cancelled) setSnapshot({ link, count: current.pokemon.length, layout });
            },
            (reason) => {
                if (cancelled) return;
                const advice = layout
                    ? `Try shortening the custom ${layout} or replacing embedded images with URLs.`
                    : "Try replacing embedded images with image URLs.";
                setError(
                    reason instanceof RangeError
                        ? `The full run is too large for a link. ${advice}`
                        : "Couldn’t create a link. Try again in a current browser.",
                );
            },
        );
        return () => {
            cancelled = true;
        };
    }, [open, getState]);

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
                    setSnapshot(undefined);
                    setError("");
                    setMessage("");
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
                    {snapshot && (
                        <>
                            <p>
                                <strong>Full run · {snapshot.count} Pokémon</strong>
                            </p>
                            <p>
                                Anyone with the link can save a copy of this run. It includes your
                                trainer, every box, hidden Pokémon, notes and stats. Later edits
                                stay on your device.
                            </p>
                            {snapshot.layout && (
                                <p>
                                    Custom {snapshot.layout} included. Shared layouts block scripts
                                    and external resources.
                                </p>
                            )}
                        </>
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
                            This link is {link.length.toLocaleString()} characters long. Some chat
                            apps may cut it short. Send the entire link.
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
