import * as React from "react";
import { render, screen } from "@testing-library/react";

import { StatsBase } from "../Stats";
import { generateEmptyPokemon, styleDefaults, Types } from "utils";

vi.mock("components/Pokemon/PokemonIcon/PokemonIcon", () => ({
    PokemonIcon: ({ species }: { species: string }) => (
        <span data-testid="pokemon-icon">{species}</span>
    ),
}));

const box = [
    { id: 0, position: 0, name: "Team" },
    { id: 1, position: 1, name: "Boxed" },
    { id: 2, position: 2, name: "Dead" },
    { id: 3, position: 3, name: "Champs" },
];

describe("<StatsBase /> level cap", () => {
    it("lists non-hidden living Pokemon above the configured level cap", () => {
        render(
            <StatsBase
                box={box}
                color="#eee"
                pokemon={[
                    generateEmptyPokemon([], {
                        id: "1",
                        species: "Pikachu",
                        nickname: "Pika",
                        level: 13,
                        status: "Team",
                    }),
                    generateEmptyPokemon([], {
                        id: "2",
                        species: "Pidgey",
                        level: 5,
                        status: "Team",
                    }),
                    generateEmptyPokemon([], {
                        id: "3",
                        species: "Butterfree",
                        level: 20,
                        status: "Boxed",
                    }),
                    generateEmptyPokemon([], {
                        id: "4",
                        species: "Raticate",
                        level: 30,
                        status: "Dead",
                    }),
                    generateEmptyPokemon([], {
                        id: "5",
                        species: "Mew",
                        level: 100,
                        hidden: true,
                        status: "Team",
                    }),
                ]}
                stats={[]}
                style={{
                    ...styleDefaults,
                    statsOptions: {
                        ...styleDefaults.statsOptions,
                        levelCap: true,
                        levelCapValue: "12",
                    },
                }}
            />,
        );

        expect(screen.getByText("Level Cap: 12")).toBeTruthy();
        expect(
            screen.getByText("Over Level Cap: Pika (13), Butterfree (20)"),
        ).toBeTruthy();
        expect(screen.queryByText(/Raticate/)).toBeNull();
        expect(screen.queryByText(/Mew/)).toBeNull();
    });

    it("shows no over-level Pokemon when the team is within the cap", () => {
        render(
            <StatsBase
                box={box}
                pokemon={[
                    generateEmptyPokemon([], {
                        id: "1",
                        species: "Pidgey",
                        level: 5,
                        status: "Team",
                    }),
                ]}
                stats={[]}
                style={{
                    ...styleDefaults,
                    statsOptions: {
                        ...styleDefaults.statsOptions,
                        levelCap: true,
                        levelCapValue: "12",
                    },
                }}
            />,
        );

        expect(screen.getByText("Over Level Cap: None")).toBeTruthy();
    });

    it("renders a not-set message for invalid level caps", () => {
        render(
            <StatsBase
                box={box}
                pokemon={[]}
                stats={[]}
                style={{
                    ...styleDefaults,
                    statsOptions: {
                        ...styleDefaults.statsOptions,
                        levelCap: true,
                        levelCapValue: "",
                    },
                }}
            />,
        );

        expect(screen.getByText("Level Cap: Not Set")).toBeTruthy();
    });
});

import { render, screen } from "utils/testUtils";


import { Pokemon } from "models";


import { styleDefaults } from "utils/styleDefaults";



const pokemon = (overrides: Partial<Pokemon>): Pokemon => ({
    id: "pokemon-id",
    species: "Bulbasaur",
    types: [Types.Grass, Types.Poison],
    egg: false,
    ...overrides,
});



describe("StatsBase", () => {
    it("averages only visible pokemon with valid levels", () => {
        render(
            <StatsBase
                pokemon={[
                    pokemon({
                        id: "boxed-47",
                        status: "Boxed",
                        level: "47" as unknown as number,
                    }),
                    pokemon({ id: "blank", status: "Boxed" }),
                    pokemon({
                        id: "invalid",
                        status: "Boxed",
                        level: "not a level" as unknown as number,
                    }),
                    pokemon({ id: "dead-53", status: "Dead", level: 53 }),
                    pokemon({
                        id: "hidden-100",
                        status: "Dead",
                        level: 100,
                        hidden: true,
                    }),
                ]}
                style={{
                    ...styleDefaults,
                    statsOptions: {
                        ...styleDefaults.statsOptions,
                        averageLevel: true,
                    },
                }}
                box={[]}
            />,
        );

        expect(screen.getByText("Average Level: 50")).toBeTruthy();
    });

    it("averages custom status buckets using only valid levels", () => {
        render(
            <StatsBase
                pokemon={[
                    pokemon({
                        id: "champion-60",
                        status: "Champions",
                        level: "60" as unknown as number,
                    }),
                    pokemon({ id: "champion-empty", status: "Champions" }),
                    pokemon({ id: "champion-62", status: "Champions", level: 62 }),
                    pokemon({ id: "mvp-100", status: "MVP", level: 100 }),
                    pokemon({
                        id: "mvp-hidden",
                        status: "MVP",
                        level: 2,
                        hidden: true,
                    }),
                ]}
                style={{
                    ...styleDefaults,
                    statsOptions: {
                        ...styleDefaults.statsOptions,
                        averageLevelDetailed: true,
                    },
                }}
                box={[
                    { id: 6, name: "Champions", position: 4 },
                    { id: 8, name: "MVP", position: 6 },
                ]}
            />,
        );

        expect(screen.getByText(/Champions \(61\)/)).toBeTruthy();
        expect(screen.getByText(/MVP \(100\)/)).toBeTruthy();
    });
});


describe("<Stats />", () => {
    it("does not count missing secondary types as undefined", () => {
        render(
            <StatsBase
                pokemon={[
                    {
                        id: "rattata",
                        species: "Rattata",
                        status: "Team",
                        types: [Types.Normal] as unknown as [Types, Types],
                    },
                    {
                        id: "pidgey",
                        species: "Pidgey",
                        status: "Team",
                        types: [Types.Normal, Types.Flying],
                    },
                ]}
                style={{
                    ...styleDefaults,
                    statsOptions: {
                        ...styleDefaults.statsOptions,
                        mostCommonTypes: true,
                    },
                }}
                box={[]}
                stats={[]}
            />,
        );

        const mostCommonTypes = screen.getByText(/Most Common Types:/);

        expect(mostCommonTypes.textContent).toContain(
            "Normal (2 Pokémon), Flying (1 Pokémon)",
        );
        expect(mostCommonTypes.textContent).not.toContain("undefined");
    });
});


