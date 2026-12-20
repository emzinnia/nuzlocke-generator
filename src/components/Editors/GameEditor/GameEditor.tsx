import * as React from "react";
import { connect } from "store/reactZustand";
import {
    editGame,
    changeEditorSize,
    editStyle,
    resetCheckpoints,
    toggleTemtemMode,
} from "actions";
import { gameOfOriginToColor, listOfGames, feature, Game } from "utils";

import { Button, Intent, Switch, Classes, HTMLSelect } from "@blueprintjs/core";
import { RulesEditorDialog } from "components/Editors/RulesEditor/RulesEditor";
import { State } from "state";
import { BaseEditor } from "components/Editors/BaseEditor/BaseEditor";

export interface GameEditorProps {
    game: State["game"];
    editGame: editGame;
    editor: State["editor"];
    style: State["style"];
    editStyle: editStyle;
    changeEditorSize: changeEditorSize;
    resetCheckpoints: resetCheckpoints;
    toggleTemtemMode: toggleTemtemMode;
}

export class GameEditorBase extends React.Component<
    GameEditorProps,
    { isOpen: boolean }
> {
    public state = {
        isOpen: false,
    };

    private onChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        this.props.editGame({ name: e.target.value });
        this.props.editStyle({
            bgColor: gameOfOriginToColor(e.target.value as Game),
        });
        this.props.resetCheckpoints(e.target.value as Game);
    };

    private onInputName = (e: React.ChangeEvent<HTMLInputElement>) => {
        this.props.editGame({ customName: e.target.value });
    };

    private toggleDialog = () => this.setState({ isOpen: !this.state.isOpen });

    public render() {
        const { game } = this.props;
        // Awful hack to get rid of `isOpen` conflict warning
        const RED = RulesEditorDialog as React.ComponentType<{
            isOpen: boolean;
            onClose: () => void;
        }>;
        return (
            <>
                <RED isOpen={this.state.isOpen} onClose={this.toggleDialog} />
                <BaseEditor
                    name="Game"
                    action={
                        <Button
                            onClick={this.toggleDialog}
                            icon="list"
                            intent={Intent.PRIMARY}
                            minimal
                        >
                            Modify Rules
                        </Button>
                    }
                >
                    <div className="game-fields">
                        <div className="editor-field">
                            <label htmlFor="game-version">Version</label>
                            <HTMLSelect
                                id="game-version"
                                value={game.name}
                                onChange={this.onChange}
                                fill
                            >
                                {listOfGames.map((game) => (
                                    <option key={game}>{game}</option>
                                ))}
                            </HTMLSelect>
                        </div>
                        <div className="editor-field">
                            <label htmlFor="game-custom-version">Custom Version</label>
                            <input
                                id="game-custom-version"
                                onChange={this.onInputName}
                                value={game.customName ?? ""}
                                autoComplete="off"
                                className={Classes.INPUT}
                                type="text"
                                placeholder="Optional"
                            />
                        </div>
                        {feature.temTemMode && (
                            <Switch
                                label="TemTem Mode"
                                checked={this.props.editor.temtemMode}
                                onChange={() => this.props.toggleTemtemMode()}
                            />
                        )}
                    </div>
                </BaseEditor>
            </>
        );
    }
}

export const GameEditor = connect(
    (state: Pick<State, keyof State>) => ({
        game: state.game,
        editor: state.editor,
        style: state.style,
    }),
    {
        editGame,
        editStyle,
        changeEditorSize,
        resetCheckpoints,
        toggleTemtemMode,
    },
)(GameEditorBase);
