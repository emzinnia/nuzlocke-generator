import * as React from "react";
import { connect } from "store/reactZustand";
import { BaseEditor } from "components/Editors/BaseEditor/BaseEditor";
import { listOfHotkeys, HotkeyList } from "utils";
import { Classes, Button, Intent } from "@blueprintjs/core";
import { State } from "state";
import { editHotkey, resetHotkey, resetAllHotkeys } from "actions";
import { HotkeyBindings } from "reducers/hotkeys";
import { HotkeyIndicator } from "components/Common/Shared/HotkeyIndicator";

export interface HotkeysEditorProps {
    customHotkeys: HotkeyBindings;
    editHotkey: typeof editHotkey;
    resetHotkey: typeof resetHotkey;
    resetAllHotkeys: typeof resetAllHotkeys;
}

export interface HotkeysEditorState {
    editingAction: string | null;
}

export class HotkeysEditorBase extends React.Component<
    HotkeysEditorProps,
    HotkeysEditorState
> {
    public state: HotkeysEditorState = {
        editingAction: null,
    };

    private keyListener: ((e: KeyboardEvent) => void) | null = null;

    public componentWillUnmount() {
        this.stopCapturing();
    }

    private startCapturing = (actionName: string) => {
        if (this.keyListener) this.stopCapturing();
        this.setState({ editingAction: actionName });

        this.keyListener = (e: KeyboardEvent) => {
            e.preventDefault();
            e.stopPropagation();

            // Allow Escape to cancel
            if (e.key === "Escape") {
                this.stopCapturing();
                return;
            }

            // Capture the key
            this.props.editHotkey({
                actionName,
                key: e.key,
            });
            this.stopCapturing();
        };

        document.addEventListener("keydown", this.keyListener);
    };

    private stopCapturing = () => {
        if (this.keyListener) {
            document.removeEventListener("keydown", this.keyListener);
            this.keyListener = null;
        }
        this.setState({ editingAction: null });
    };

    private getEffectiveKey = (hotkey: HotkeyList): string => {
        if (hotkey.onKeyUp && this.props.customHotkeys[hotkey.onKeyUp]) {
            return this.props.customHotkeys[hotkey.onKeyUp];
        }
        return hotkey.key;
    };

    private getEffectiveLabel = (hotkey: HotkeyList): string => {
        if (hotkey.onKeyUp && this.props.customHotkeys[hotkey.onKeyUp]) {
            return this.props.customHotkeys[hotkey.onKeyUp];
        }
        return hotkey.label ?? hotkey.key;
    };

    private isCustomized = (hotkey: HotkeyList): boolean => {
        return !!(hotkey.onKeyUp && this.props.customHotkeys[hotkey.onKeyUp]);
    };

    private hasAnyCustomizations = (): boolean => {
        return Object.keys(this.props.customHotkeys).length > 0;
    };

    private renderHotkeyItem = (item: HotkeyList) => {
        const isEditing = this.state.editingAction === item.onKeyUp;
        const isRemappable = !!item.onKeyUp;
        const isCustomized = this.isCustomized(item);
        const effectiveLabel = this.getEffectiveLabel(item);

        return (
            <li key={item.onKeyUp || item.key}>
                {isEditing ? (
                    <kbd className="hotkey-prompt">
                        Press a key...
                    </kbd>
                ) : (
                    <HotkeyIndicator
                        hotkey={effectiveLabel}
                        showModifier={false}
                        className={Classes.CODE}
                        style={{
                            opacity: 1,
                            fontSize: "0.75rem",
                            backgroundColor: isCustomized ? "#0d8050" : undefined,
                            color: isCustomized ? "white" : undefined,
                        }}
                    />
                )}
                <span>{item.comment}</span>
                {isRemappable && (
                    <div style={{ display: "flex", gap: "2px" }}>
                        {isEditing ? (
                            <Button
                                small
                                minimal
                                intent={Intent.DANGER}
                                onClick={this.stopCapturing}
                                title="Cancel"
                                icon="cross"
                            />
                        ) : (
                            <Button
                                small
                                minimal
                                intent={Intent.PRIMARY}
                                onClick={() =>
                                    this.startCapturing(item.onKeyUp!)
                                }
                                title="Edit key binding"
                                aria-label={`Edit shortcut for ${item.comment}`}
                                icon="edit"
                            />
                        )}
                        {isCustomized && !isEditing && (
                            <Button
                                small
                                minimal
                                intent={Intent.WARNING}
                                onClick={() =>
                                    this.props.resetHotkey(item.onKeyUp!)
                                }
                                title="Reset to default"
                                aria-label={`Reset shortcut for ${item.comment}`}
                                icon="reset"
                            />
                        )}
                    </div>
                )}
            </li>
        );
    };

    public render() {
        const remappableHotkeys = listOfHotkeys.filter((h) => h.onKeyUp);
        const nonRemappableHotkeys = listOfHotkeys.filter((h) => !h.onKeyUp);

        return (
            <>
                {this.hasAnyCustomizations() && (
                    <div style={{ marginBottom: "8px" }}>
                        <Button
                            small
                            intent={Intent.WARNING}
                            onClick={this.props.resetAllHotkeys}
                            icon="reset"
                        >
                            Reset All to Defaults
                        </Button>
                    </div>
                )}
                <ul className="hotkey-list hotkey-list--remappable">
                    {remappableHotkeys.map(this.renderHotkeyItem)}
                </ul>
                {nonRemappableHotkeys.length > 0 && (
                    <>
                        <h5>Mouse and modifier actions</h5>
                        <ul className="hotkey-list hotkey-list--static">
                            {nonRemappableHotkeys.map((item) => (
                                <li key={item.key}>
                                    <kbd className={Classes.CODE}>{item.label ?? item.key}</kbd>
                                    <span>{item.comment}</span>
                                </li>
                            ))}
                        </ul>
                    </>
                )}
            </>
        );
    }
}

const HotkeyListEditor = connect(
    (state: Pick<State, keyof State>) => ({
        customHotkeys: state.hotkeys,
    }),
    {
        editHotkey,
        resetHotkey,
        resetAllHotkeys,
    },
)(HotkeysEditorBase);

export function HotkeysEditor() {
    return (
        <BaseEditor icon="key-command" name="Hotkeys" defaultOpen={false}>
            <HotkeyListEditor />
        </BaseEditor>
    );
}
