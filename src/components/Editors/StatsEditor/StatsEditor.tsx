import * as React from "react";
import { BaseEditor } from "components/Editors/BaseEditor/BaseEditor";
import { connect } from "store/reactZustand";
import { State } from "state";
import { Checkbox, Switch, Button, Intent, Classes } from "@blueprintjs/core";
import { editStyle, addStat, deleteStat, editStat } from "actions";
import "./statsEditor.css";
import { ErrorBoundary } from "components";

export interface StatsEditorProps {
    pokemon: State["pokemon"];
    style: State["style"];
    stats: State["stats"];
    editStyle: editStyle;
    addStat: addStat;
    editStat: editStat;
    deleteStat: deleteStat;
}

const sortById = (a: State["stats"][number], b: State["stats"][number]) => {
    if ((a.id ?? "") > (b.id ?? "")) return 1;
    if ((b.id ?? "") > (a.id ?? "")) return -1;
    return 0;
};

export class StatsEditorBase extends React.Component<StatsEditorProps> {
    private onDisplayStatsChange = (e: React.FormEvent<HTMLInputElement>) => {
        this.props.editStyle({
            [e.currentTarget.name]: e.currentTarget.checked,
        });
    };

    private onStatsOptionChange = (e: React.FormEvent<HTMLInputElement>) => {
        const stats = this.props.style?.statsOptions;
        this.props.editStyle({
            statsOptions: {
                ...stats,
                [e.currentTarget.name]: e.currentTarget.checked,
            },
        });
    };

    private onStatsOptionValueChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const stats = this.props.style?.statsOptions;
        this.props.editStyle({
            statsOptions: {
                ...stats,
                [e.currentTarget.name]: e.currentTarget.value,
            },
        });
    };

    private onChange =
        (stat: State["stats"][number], use: "key" | "value") =>
        (e: React.ChangeEvent<HTMLInputElement>) => {
            const { editStat } = this.props;
            //if (!stat?.id || !stat?.key || !stat?.value) return;
            if (use === "key") {
                if (stat?.id) {
                    editStat(stat.id, e.target.value, stat.value ?? "");
                }
            } else {
                if (stat?.id) {
                    editStat(stat.id, stat.key ?? "", e.target.value);
                }
            }
        };

    public render() {
        const { style } = this.props;
        const { addStat, deleteStat } = this.props;
        const stats = style?.statsOptions;
        const customStats = [...(this.props.stats ?? [])].sort(sortById);

        return (
            <BaseEditor
                icon="chart"
                name="Stats"
                action={
                    <Checkbox
                        checked={style.displayStats}
                        name="displayStats"
                        label="Display Stats"
                        onChange={this.onDisplayStatsChange}
                    />
                }
            >
                {style.displayStats && (
                    <ErrorBoundary>
                        <ul className="stat-options">
                            <li>
                                <Switch
                                    checked={stats?.averageLevel}
                                    name="averageLevel"
                                    label="Average Level"
                                    onChange={this.onStatsOptionChange}
                                />
                            </li>

                            <li>
                                <Switch
                                    checked={stats?.averageLevelDetailed}
                                    name="averageLevelDetailed"
                                    label="Average Level (Detailed)"
                                    onChange={this.onStatsOptionChange}
                                />
                            </li>

                            <li className="level-cap-option">
                                <Switch
                                    checked={stats?.levelCap}
                                    name="levelCap"
                                    label="Level Cap"
                                    onChange={this.onStatsOptionChange}
                                />
                                <input
                                    aria-label="Level Cap Value"
                                    className={Classes.INPUT}
                                    disabled={!stats?.levelCap}
                                    min="1"
                                    name="levelCapValue"
                                    onChange={this.onStatsOptionValueChange}
                                    placeholder="cap"
                                    type="number"
                                    value={stats?.levelCapValue ?? ""}
                                />
                            </li>

                            <li>
                                <Switch
                                    checked={stats?.mostCommonKillers}
                                    name="mostCommonKillers"
                                    label="Most Common Killers"
                                    onChange={this.onStatsOptionChange}
                                />
                            </li>

                            <li>
                                <Switch
                                    checked={stats?.mostCommonTypes}
                                    name="mostCommonTypes"
                                    label="Most Common Types"
                                    onChange={this.onStatsOptionChange}
                                />
                            </li>

                            <li>
                                <Switch
                                    checked={stats?.shiniesCaught}
                                    name="shiniesCaught"
                                    label="Shinies Caught"
                                    onChange={this.onStatsOptionChange}
                                />
                            </li>

                            {customStats.map((stat) => (
                                <li className="custom-stat" key={stat.id}>
                                    <input
                                        onChange={this.onChange(stat, "key")}
                                        className={Classes.INPUT}
                                        type="text"
                                        aria-label="custom stat label"
                                        placeholder="custom label"
                                        value={stat.key ?? ""}
                                    />
                                    <input
                                        onChange={this.onChange(stat, "value")}
                                        className={Classes.INPUT}
                                        type="text"
                                        aria-label="custom stat value"
                                        placeholder="custom value"
                                        value={stat.value ?? ""}
                                    />
                                    <Button
                                        icon="trash"
                                        intent={Intent.DANGER}
                                        aria-label="Remove custom stat"
                                        minimal
                                        onClick={() => stat?.id && deleteStat(stat?.id)}
                                    />
                                </li>
                            ))}

                            <li className="add-custom-stat">
                                <Button
                                    icon="plus"
                                    fill
                                    onClick={() => addStat({ key: "", value: "" })}
                                    intent={Intent.SUCCESS}
                                >
                                    Add Custom Stat
                                </Button>
                            </li>
                        </ul>
                    </ErrorBoundary>
                )}
            </BaseEditor>
        );
    }
}

export const StatsEditor = connect(
    (state: State) => ({
        pokemon: state.pokemon,
        style: state.style,
        stats: state.stats,
    }),
    {
        editStyle,
        addStat,
        deleteStat,
        editStat,
    },
)(StatsEditorBase);
