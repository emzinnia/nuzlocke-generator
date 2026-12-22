import type { State } from "state";
import { movesByType } from "../data/movesByType";
import { handleMovesGenerationsExceptions } from "../handleMovesGenerationExceptions";
import { Types } from "../Types";
import type { Generation } from "./getGameGeneration";

export const getMoveType = (
    move: string,
    generation?: Generation,
    customMoveMap?: State["customMoveMap"],
): Types => {
    const name = move.trim().toLowerCase();
    const override = Array.isArray(customMoveMap)
        ? customMoveMap.find(m => typeof m?.move === "string" && m.move.toLowerCase() === name)
        : undefined;
    if (override?.type) return override.type as Types;

    for (const type of Object.keys(movesByType) as Array<keyof typeof movesByType>) {
        const canonical = movesByType[type].find(value => value.toLowerCase() === name);
        if (!canonical) continue;
        return generation === undefined
            ? type
            : handleMovesGenerationsExceptions({ move: canonical, generation, originalType: type });
    }

    return Types.Normal;
};
