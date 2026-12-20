import { Icon, IconName } from "@blueprintjs/core";
import * as React from "react";

export interface BaseEditorState {
    isOpen: boolean;
}

export interface BaseEditorProps {
    name: string;
    icon?: IconName;
    className?: string;
    defaultOpen?: boolean;
    action?: React.ReactNode;
    children?: React.ReactNode;
}

export class BaseEditor extends React.Component<
    BaseEditorProps,
    BaseEditorState
> {
    public static defaultProps = {
        defaultOpen: true,
    };

    public state = {
        isOpen: this.props.defaultOpen ?? BaseEditor.defaultProps.defaultOpen,
    };

    private toggleEditor = () => {
        this.setState({ isOpen: !this.state.isOpen });
    };

    public render() {
        const className =
            this.props.className ??
            `${this.props.name.toLowerCase().replace(/\s/g, "-")}-editor`;

        return (
            <div
                data-testid="base-editor"
                className={`${className} base-editor`}
            >
                <div className="editor-section-header">
                    <h4>
                        <button
                            type="button"
                            aria-expanded={this.state.isOpen}
                            onClick={this.toggleEditor}
                        >
                            <Icon icon={this.state.isOpen ? "chevron-down" : "chevron-right"} size={14} />
                            {this.props.name}
                        </button>
                    </h4>
                    {this.state.isOpen && this.props.action}
                </div>
                {this.state.isOpen ? this.props.children : null}
            </div>
        );
    }
}
