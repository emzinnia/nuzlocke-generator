import * as React from "react";
import {
    Button,
    Intent,
    Popover,
    Icon,
    PopoverInteractionKind,
    Classes,
    HTMLSelect,
} from "@blueprintjs/core";
import { State } from "state";
import { connect } from "store/reactZustand";
import { addBox, AddBoxArgs } from "actions";
import { wallpapers } from "./Box";
import { showToast } from "components/Common/Shared/appToaster";

export interface NewBox {
    name: string;
    background: string;
    inheritFrom?: string;
}

export interface BoxFormProps {
    boxes: State["box"];
    addBox: addBox;
    style: State["style"];
}

export interface BoxFormState {
    isBoxFormOpen: boolean;
    newBox: NewBox;
}

const baseBox = {
    name: "",
    background: "grass-meadow",
    inheritFrom: "Team",
};

export class BoxFormBase extends React.Component<BoxFormProps, BoxFormState> {
    public state = {
        isBoxFormOpen: false,
        newBox: baseBox,
    };

    private toggleBoxForm = (e) => {
        this.setState({ isBoxFormOpen: !this.state.isBoxFormOpen });
    };

    private confirmNewBox = (e) => {
        try {
            this.props.addBox(this.state.newBox as AddBoxArgs);
            this.setState({ newBox: baseBox });
        } catch (e) {
            showToast({
                message: "Cannot name a box the same as a current one.",
                intent: Intent.DANGER,
            });
        }
    };

    private editFormInput = (e) => {
        const name = e.target.name;
        const value = e.target.value;
        this.setState({
            newBox: {
                ...this.state.newBox,
                [name]: value,
            },
        });
    };

    public render() {
        const { isBoxFormOpen } = this.state;

        return (
            <>
                <Button
                    onClick={this.toggleBoxForm}
                    icon={isBoxFormOpen ? "cross" : "plus"}
                    title={isBoxFormOpen ? "Close Add Box" : "Add Box"}
                    aria-label="Add Box"
                    aria-expanded={isBoxFormOpen}
                    className="add-box"
                    intent={Intent.SUCCESS}
                />
                {isBoxFormOpen && (
                    <div className="box-form">
                        <div className="editor-field">
                            <label htmlFor="new-box-name">
                                Name
                            </label>
                            <input
                                required
                                className={Classes.INPUT}
                                autoComplete="off"
                                onInput={this.editFormInput}
                                value={this.state.newBox.name}
                                id="new-box-name"
                                name="name"
                                placeholder="Box Name"
                            />
                        </div>
                        <div className="editor-field">
                            <label htmlFor="new-box-background">
                                Background{" "}
                                <Popover
                                    minimal
                                    interactionKind={
                                        PopoverInteractionKind.HOVER
                                    }
                                    content={
                                        <div
                                            style={{
                                                width: "160px",
                                                padding: "0.25rem",
                                            }}
                                        >
                                            Can be a URL or{" "}
                                            {wallpapers
                                                .map((w) => w.background)
                                                .join(", ")}
                                        </div>
                                    }
                                >
                                    <Icon style={{ marginLeft: ".25rem", verticalAlign: "top" }} size={12} icon="info-sign" />
                                </Popover>
                            </label>
                            <input
                                className={Classes.INPUT}
                                onInput={this.editFormInput}
                                value={this.state.newBox.background}
                                id="new-box-background"
                                name="background"
                                placeholder="Box Background"
                            />
                        </div>

                        <div className="editor-field">
                            <label htmlFor="new-box-inheritFrom">
                                Inherit From...
                            </label>
                            <HTMLSelect
                                onChange={this.editFormInput}
                                value={this.state.newBox.inheritFrom}
                                id="new-box-inheritFrom"
                                name="inheritFrom"
                            >
                                {["Team", "Boxed", "Dead", "Champs"].map(
                                    (box, idx) => (
                                        <option key={idx} value={box}>
                                            {box}
                                        </option>
                                    ),
                                )}
                            </HTMLSelect>
                        </div>
                        <div className="box-form-actions">
                            <Button
                                onClick={this.toggleBoxForm}
                                intent={Intent.DANGER}
                                minimal
                            >
                                Cancel
                            </Button>
                            <Button
                                onClick={this.confirmNewBox}
                                intent={Intent.SUCCESS}
                                disabled={!this.state.newBox.name}
                            >
                                Confirm
                            </Button>
                        </div>
                    </div>
                )}
            </>
        );
    }
}

export const BoxForm = connect(
    (state: State) => ({
        style: state.style,
    }),
    {
        addBox,
    },
)(BoxFormBase);
