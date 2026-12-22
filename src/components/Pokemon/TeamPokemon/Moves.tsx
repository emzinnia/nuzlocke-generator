import * as React from "react";
import {
    Generation,
    Styles,
    Types,
    getMoveType,
    typeToColor,
    getContrastColor,
} from "utils";
import { Pokemon } from "models";
import { connect } from "store/reactZustand";
import { State } from "state";
import * as ReactDOMServer from "react-dom/server";

export interface MovesProps {
    generation: Generation;
    moves: Pokemon["moves"];
    movesPosition?: Styles["movesPosition"];
    style: Styles;
    customMoveMap: State["customMoveMap"];
    customTypes: State["customTypes"];
    backgroundTypes?: Types[];
    stripClasses?: boolean;
}

interface MoveProps extends Pick<
    MovesProps, "style" | "customTypes" | "backgroundTypes" | "stripClasses"
> {
    index: number;
    type: string;
    move: string;
}

export const Move = ({
    index,
    style,
    type,
    move,
    customTypes,
    backgroundTypes,
    stripClasses = false,
}: MoveProps) => {
    if (!move) return null;
    const background = typeToColor(type as Types, customTypes);
    const color = getContrastColor(background);
    const matches = background && backgroundTypes?.some(
        t => t === type || typeToColor(t, customTypes)?.toLowerCase() === background.toLowerCase(),
    );
    const edge = color === "#FFFFFF" ? "rgba(255, 255, 255, 0.65)" : "rgba(0, 0, 0, 0.45)";
    return (
        <div
            key={index}
            style={{
                fontSize: style.usePokemonGBAFont ? "1rem" : undefined,
                background: background || "transparent",
                color,
                // Draw inside the pill so four moves still fit without wrapping.
                outline: matches ? `1px solid ${edge}` : undefined,
                outlineOffset: matches ? "-1px" : undefined,
            }}
            className={
                stripClasses
                    ? ""
                    : `move move-${move.replace(/\s/g, "-")?.toLowerCase()} move-${type.toLowerCase()} ${
                          move.length >= 10 ? "long-text-move" : ""
                      }${matches ? " move-matching-background" : ""}`
            }
        >
            {move}
        </div>
    );
};

export class MovesBase extends React.Component<MovesProps> {
    private generateMoves(moves: MovesProps["moves"]) {
        const {
            style,
            customMoveMap,
            customTypes,
            stripClasses = false,
        } = this.props;

        if (!moves) return null;

        return moves.map((move, index) => {
            move = move.trim();
            const type = getMoveType(move, this.props.generation, customMoveMap);
            return (
                <Move
                    key={index}
                    index={index}
                    style={style}
                    type={type}
                    move={move}
                    backgroundTypes={this.props.backgroundTypes}
                    stripClasses={stripClasses}
                    customTypes={customTypes}
                />
            );
        });
    }

    public renderToString() {
        const { moves } = this.props;
        return this.generateMoves(moves)?.map((m) =>
            ReactDOMServer.renderToString(m),
        );
    }

    public render() {
        const { moves, movesPosition, stripClasses = false } = this.props;
        if (moves == null) return null;
        return stripClasses ? (
            this.generateMoves(moves)
        ) : (
            <div className={`pokemon-moves ${movesPosition}`}>
                {this.generateMoves(moves)}
            </div>
        );
    }
}

export const Moves = connect((state: State) => ({
    style: state.style,
    customMoveMap: state.customMoveMap,
    customTypes: state.customTypes,
}))(MovesBase);
