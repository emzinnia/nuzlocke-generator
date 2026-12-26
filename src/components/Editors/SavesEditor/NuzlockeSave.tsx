import * as React from "react";
import {
    Popover,
    Button,
    Menu,
    Position,
    MenuItem,
    Intent,
} from "@blueprintjs/core";
import { connect } from "store/reactZustand";
import { State } from "state";
import {
    updateNuzlocke,
    deleteNuzlocke,
    newNuzlocke,
    switchNuzlocke,
    replaceState,
    updateSwitchNuzlocke,
} from "actions";
import {
    feature,
    gameOfOriginToColor,
    getContrastColor,
    parseNuzlockeSaveData,
    serializeNuzlockeSaveData,
} from "utils";
import { NuzlockeGameTags } from "./NuzlockeGameTags";
import { DeleteAlert } from "components/Editors/DataEditor/DeleteAlert";
import { HallOfFameDialog } from "./HallOfFameDialog";
import { showToast } from "components/Common/Shared/appToaster";

export interface NuzlockeSaveControlsProps {
    nuzlockes: State["nuzlockes"];
    darkMode?: boolean;
    state: string;
    updateNuzlocke: updateNuzlocke;
    deleteNuzlocke: deleteNuzlocke;
    newNuzlocke: newNuzlocke;
    switchNuzlocke: switchNuzlocke;
    replaceState: replaceState;
    updateSwitchNuzlocke: updateSwitchNuzlocke;
}

export interface NuzlockeSaveControlsState {
    isDeletingNuzlocke: boolean;
    isHofOpen: boolean;
    deletionFunction?: () => void;
}

export const getReplacementNuzlockeSave = (saves: State["nuzlockes"]["saves"], deletedId: string) =>
    saves.find((save) => save.id !== deletedId);

export class NuzlockeSaveBase extends React.Component<
    NuzlockeSaveControlsProps,
    NuzlockeSaveControlsState
> {
    public state = {
        isDeletingNuzlocke: false,
        deletionFunction: undefined,
        isHofOpen: false,
    };

    public UNSAFE_componentWillMount() {
        const { nuzlockes, newNuzlocke, state } = this.props;
        if (!nuzlockes.currentId || nuzlockes.currentId === "") {
            newNuzlocke(state, { isCopy: false });
        }
    }

    private toggleIsDeletingNuzlocke = () => {
        this.setState((state) => ({
            isDeletingNuzlocke: !state.isDeletingNuzlocke,
        }));
    };

    private toggleIsHofOpen = () => {
        this.setState((state) => ({ isHofOpen: !state.isHofOpen }));
    };

    private copyNuzlocke = (data: string, isCurrent: boolean) => {
        const { currentId } = this.props.nuzlockes;
        const { newNuzlocke, replaceState, state, updateNuzlocke } = this.props;
        const copyData = isCurrent ? state : data;

        if (typeof copyData !== "string") {
            throw new Error("Data is not in correct format.");
        }

        const parsedCopyData = parseNuzlockeSaveData(copyData);

        updateNuzlocke(currentId, state);
        newNuzlocke(JSON.stringify(parsedCopyData), {
            isCopy: true,
        });
        replaceState(parsedCopyData);
    };

    private switchToNuzlocke = (id: string, data: string) => {
        const { currentId } = this.props.nuzlockes;
        const { replaceState, state, updateSwitchNuzlocke } = this.props;

        updateSwitchNuzlocke(currentId, id, state);
        replaceState(parseNuzlockeSaveData(data));
    };

    public renderMenu() {
        const {
            state,
            replaceState,
            deleteNuzlocke,
            switchNuzlocke,
            darkMode,
        } = this.props;
        const { nuzlockes } = this.props;
        const { currentId } = this.props.nuzlockes;
        const { isHofOpen, isDeletingNuzlocke, deletionFunction } = this.state;
        const saves = nuzlockes.saves;

        return (
            <div className="save-list">
                {saves.map((nuzlocke) => {
                    const id = nuzlocke.id;
                    const { isCopy } = nuzlocke;
                    const isCurrent = currentId === id;
                    const data = isCurrent ? state : nuzlocke.data;

                    if (!data || data === "{}" || data === "{ }") {
                        return null;
                    }

                    let parsedData: Partial<State> | null = null;

                    try {
                        parsedData = parseNuzlockeSaveData(data);
                    } catch (_e) {
                        // Ignore parse errors
                    }

                    if (!parsedData) {
                        return null;
                    }

                    const game = parsedData.game?.name ?? "None";
                    const color = getContrastColor(gameOfOriginToColor(game));

                    return (
                        <div className="save-row" key={id}>
                            <NuzlockeGameTags
                                darkMode={darkMode}
                                game={game}
                                color={color}
                                data={parsedData}
                                isCurrent={isCurrent}
                                isCopy={Boolean(isCopy)}
                                size={((data.length * 2) / 1024).toFixed(2)}
                            />
                            <DeleteAlert
                                onConfirm={deletionFunction}
                                isOpen={isDeletingNuzlocke}
                                onCancel={this.toggleIsDeletingNuzlocke}
                                warningText="This will delete your Nuzlocke save without any to retrieve it. Are you sure you want to do this?"
                            />
                            {feature.hallOfFame && (
                                <HallOfFameDialog
                                    icon={"crown"}
                                    isOpen={isHofOpen}
                                    onClose={this.toggleIsHofOpen}
                                    title="Hall of Fame"
                                />
                            )}
                            <Popover
                                position={Position.BOTTOM_RIGHT}
                                content={
                                    <Menu>
                                        <MenuItem
                                            shouldDismissPopover={false}
                                            disabled={isCurrent}
                                            icon="swap-horizontal"
                                            onClick={() => {
                                                try {
                                                    this.switchToNuzlocke(
                                                        id,
                                                        data,
                                                    );
                                                } catch (e) {
                                                    showToast({
                                                        message: `Failed to switch nuzlockes. ${e}`,
                                                        intent: Intent.DANGER,
                                                    });
                                                }
                                            }}
                                            text="Switch to this Nuzlocke"
                                        />
                                        <MenuItem
                                            shouldDismissPopover={false}
                                            icon="clipboard"
                                            onClick={() => {
                                                try {
                                                    this.copyNuzlocke(
                                                        data,
                                                        isCurrent,
                                                    );
                                                } catch (e) {
                                                    showToast({
                                                        message: `Failed to copy nuzlocke. ${e}`,
                                                        intent: Intent.DANGER,
                                                    });
                                                }
                                            }}
                                            text="Copy this Nuzlocke"
                                        ></MenuItem>
                                        {feature.hallOfFame && (
                                            <MenuItem
                                                shouldDismissPopover={false}
                                                onClick={this.toggleIsHofOpen}
                                                icon={"crown"}
                                                text="Submit to Hall of Fame"
                                            />
                                        )}
                                        <MenuItem
                                            disabled={saves.length === 1}
                                            shouldDismissPopover={false}
                                            icon="trash"
                                            intent={Intent.DANGER}
                                            onClick={() => {
                                                const deletionFunction = () => {
                                                    try {
                                                        const next = getReplacementNuzlockeSave(saves, id);
                                                        const restored = isCurrent && next ? parseNuzlockeSaveData(next.data) : undefined;
                                                        if (isCurrent && !next) return;
                                                        deleteNuzlocke(id);
                                                        if (isCurrent && next && restored) {
                                                            switchNuzlocke(
                                                                next.id,
                                                            );
                                                            replaceState(
                                                                restored,
                                                            );
                                                        }
                                                        this.toggleIsDeletingNuzlocke();
                                                    } catch (e) {
                                                        showToast({
                                                            message: `Failed to delete nuzlocke. ${e}`,
                                                            intent: Intent.DANGER,
                                                        });
                                                    }
                                                };
                                                this.setState({
                                                    deletionFunction,
                                                    isDeletingNuzlocke: true,
                                                });
                                            }}
                                            text="Delete Nuzlocke"
                                        />
                                    </Menu>
                                }
                            >
                                <Button
                                    minimal
                                    aria-label={`Manage ${game} save`}
                                    icon="more"
                                />
                            </Popover>
                        </div>
                    );
                })}
            </div>
        );
    }

    public render() {
        return this.renderMenu();
    }
}

export const NuzlockeSave = connect(
    (state: State) => ({
        nuzlockes: state.nuzlockes,
        state: serializeNuzlockeSaveData(state),
        darkMode: state.style.editorDarkMode,
    }),
    {
        updateNuzlocke,
        newNuzlocke,
        deleteNuzlocke,
        switchNuzlocke,
        replaceState,
        updateSwitchNuzlocke,
    },
)(NuzlockeSaveBase);
