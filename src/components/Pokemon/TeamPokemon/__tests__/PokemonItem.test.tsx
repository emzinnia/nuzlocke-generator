import * as React from "react";
import { render, screen } from "utils/testUtils";
import { Pokemon } from "models";
import { styleDefaults } from "utils/styleDefaults";
import { TemplateName, Types, styleDefaults } from "utils";
import { PokemonItem, getCustomItemImageScale } from "../PokemonItem";

const pokemon: Pokemon = {
    id: "poke-item-test",
    species: "Pikachu",
    item: "Leftovers",
    types: [Types.Electric, Types.Electric],
};

describe("PokemonItem", () => {
    it("lifts cards item icons above horizontal moves", () => {
        render(
            <PokemonItem
                pokemon={pokemon}
                style={{
                    ...styleDefaults,
                    template: TemplateName.Cards,
                    showPokemonMoves: true,
                    movesPosition: "horizontal",
                }}
                customTypes={[]}
            />,
        );

        const item = screen.getByAltText("Leftovers").parentElement;
        expect(item?.className).toContain(
            "pokemon-item--cards-with-horizontal-moves",
        );
    });

    it("keeps the default item position when cards moves are not horizontal", () => {
        render(
            <PokemonItem
                pokemon={pokemon}
                style={{
                    ...styleDefaults,
                    template: TemplateName.Cards,
                    showPokemonMoves: true,
                    movesPosition: "vertical",
                }}
                customTypes={[]}
            />,
        );

        const item = screen.getByAltText("Leftovers").parentElement;
        expect(item?.className).not.toContain(
            "pokemon-item--cards-with-horizontal-moves",
        );
    });

    it("keeps the default item position when cards moves are hidden", () => {
        render(
            <PokemonItem
                pokemon={pokemon}
                style={{
                    ...styleDefaults,
                    template: TemplateName.Cards,
                    showPokemonMoves: false,
                    movesPosition: "horizontal",
                }}
                customTypes={[]}
            />,
        );

        const item = screen.getByAltText("Leftovers").parentElement;
        expect(item?.className).not.toContain(
            "pokemon-item--cards-with-horizontal-moves",
        );
    });
});

import { describe, expect, it, vi } from "vitest";


import { render, screen } from "@testing-library/react";



vi.mock("components/Common/Shared/PokemonImage", () => ({
    PokemonImage: ({ children }) => children("custom-item.png"),
}));



const basePokemon: Pokemon = {
    id: "item-test",
    species: "Pikachu",
    item: "Lucky Egg",
    customItemImage: "custom-lucky-egg",
    types: [Types.Electric, Types.Electric],
};



describe(getCustomItemImageScale.name, () => {
    it("defaults blank or invalid scales and clamps out-of-range values", () => {
        expect(getCustomItemImageScale(undefined)).toBe(100);
        expect(getCustomItemImageScale("")).toBe(100);
        expect(getCustomItemImageScale("not a number")).toBe(100);
        expect(getCustomItemImageScale(-10)).toBe(1);
        expect(getCustomItemImageScale(250)).toBe(200);
    });
});

