import { Tag } from "@blueprintjs/core";
import { PokemonIcon } from "components";
import * as React from "react";
import { State } from "state";
import { Game, gameOfOriginToColor } from "utils";

export interface NuzlockeGameTagsProps {
    isCurrent?: boolean;
    darkMode?: boolean;
    game: Game;
    data: Partial<State>;
    color: string;
    isCopy: boolean;
    /* size in kilobytes */
    size: string;
}

export function NuzlockeGameTags({
    isCurrent,
    darkMode,
    game,
    data,
    color,
    isCopy,
    size,
}: NuzlockeGameTagsProps) {
    const name = data.trainer?.title || data.trainer?.name || data.game?.customName;
    return (
        <div className="save-summary">
            <div className="save-team">
                {data.pokemon
                    ?.filter((p) => p.status === "Team")
                    .map((poke) => <PokemonIcon key={poke.id} {...poke} />)}
            </div>
            <div className="save-details">
                {name && <strong>{name}</strong>}
                <div className="save-tags">
                    <Tag
                        round
                        style={{
                            background: gameOfOriginToColor(game),
                            color: !darkMode && game === "None" ? "#000" : color,
                        }}
                    >
                        {game}
                    </Tag>
                    {isCurrent && <Tag round minimal>Current</Tag>}
                    {isCopy && <Tag round minimal>Copy</Tag>}
                    {size && <Tag round minimal>{size} KB</Tag>}
                </div>
            </div>
        </div>
    );
}
