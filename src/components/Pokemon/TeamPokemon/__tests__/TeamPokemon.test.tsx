import { vi } from "vitest";

vi.mock("utils", async () => {
    const actual = await vi.importActual<typeof import("utils")>("utils");
    return {
        ...actual,
        getPokemonImage: vi.fn().mockResolvedValue("mock-pokemon-image"),
    };
});

vi.mock("components/Common/Shared/PokemonImage", () => ({
    PokemonImage: ({ children }) => (
        <div data-testid="pokemon-image">
            {typeof children === "function" ? children("mock-image") : null}
        </div>
    ),
}));

vi.mock("../Moves", () => ({
    Moves: ({ moves }) => (
        <div data-testid="moves">{moves?.join(",") ?? ""}</div>
    ),
}));

vi.mock("../PokemonItem", () => ({
    PokemonItem: () => <div data-testid="pokemon-item" />,
}));

vi.mock("../PokemonPokeball", () => ({
    PokemonPokeball: () => <div data-testid="pokemon-pokeball" />,
}));

vi.mock("../PokemonFriendship", () => ({
    PokemonFriendship: ({ friendship }) => (
        <div data-testid="pokemon-friendship">{friendship}</div>
    ),
}));

vi.mock("../getMetLocationString", () => ({
    getMetLocationString: () => "Met at Pallet Town",
}));

vi.mock("components/Features/Result/TrainerResult", () => ({
    CheckpointsDisplay: ({ className }) => (
        <div data-testid="checkpoints-display" className={className}>
            Checkpoints
        </div>
    ),
}));

vi.mock("components/Pokemon/PokemonIcon/PokemonIcon", () => ({
    PokemonIcon: (props: { className?: string }) => (
        <div data-testid="pokemon-icon" className={props.className} />
    ),
}));

import * as React from "react";
import { fireEvent, render, screen } from "utils/testUtils";
import { styleDefaults } from "utils/styleDefaults";
import { Game as GameName, Generation, Types } from "utils";
import { Editor, Game, Pokemon } from "models";
import { TeamPokemonBase, TeamPokemonInfo } from "../TeamPokemon";

const baseStyle = { ...styleDefaults };
const baseGame: Game = { name: "Red", customName: "" };
const baseEditor: Editor = { minimized: false };

const basePokemon: Pokemon = {
    id: "poke-1",
    species: "Bulbasaur",
    nickname: "Bulby",
    level: 10,
    types: [Types.Grass, Types.Poison],
    ability: "Overgrow",
    characteristic: "Alert to sounds",
    moves: ["Tackle", "Growl"],
};

describe("TeamPokemonBase", () => {
    it("renders nickname, species, and level", () => {
        render(
            <TeamPokemonBase
                pokemon={basePokemon}
                style={baseStyle}
                game={baseGame}
                selectPokemon={vi.fn()}
                editor={baseEditor}
                customTypes={[]}
            />,
        );

        expect(screen.getByText("Bulby")).toBeTruthy();
        expect(screen.getByText("Bulbasaur")).toBeTruthy();
        expect(screen.getByText(/lv\. 10/i)).toBeTruthy();
        expect(screen.getByText("Alert to sounds")).toBeTruthy();
    });

    it("invokes selectPokemon when the image wrapper is clicked", () => {
        const selectPokemon = vi.fn();

        render(
            <TeamPokemonBase
                pokemon={basePokemon}
                style={baseStyle}
                game={baseGame}
                selectPokemon={selectPokemon}
                editor={baseEditor}
                customTypes={[]}
            />,
        );

        fireEvent.click(screen.getByRole("presentation"));
        expect(selectPokemon).toHaveBeenCalledWith(basePokemon.id);
    });

    it("shows MVP label when pokemon is marked as MVP", () => {
        render(
            <TeamPokemonBase
                pokemon={{ ...basePokemon, mvp: true }}
                style={baseStyle}
                game={baseGame}
                selectPokemon={vi.fn()}
                editor={baseEditor}
                customTypes={[]}
            />,
        );

        expect(screen.getByText("MVP")).toBeTruthy();
    });

    it("renders linked pokemon information", () => {
        const linked = { ...basePokemon, nickname: "Partner" };

        render(
            <TeamPokemonBase
                pokemon={basePokemon}
                linkedPokemon={linked}
                style={baseStyle}
                game={baseGame}
                selectPokemon={vi.fn()}
                editor={baseEditor}
                customTypes={[]}
            />,
        );

        expect(screen.getByText(/Linked To\s+Partner/i)).toBeTruthy();
        expect(screen.getByTestId("pokemon-icon")).toBeTruthy();
    });

    it("renders tera and alpha indicators when provided", () => {
        render(
            <TeamPokemonBase
                pokemon={{
                    ...basePokemon,
                    teraType: Types.Fire,
                    alpha: true,
                }}
                style={baseStyle}
                game={baseGame}
                selectPokemon={vi.fn()}
                editor={baseEditor}
                customTypes={[]}
            />,
        );

        expect(screen.getByAltText("alpha")).toBeTruthy();
        expect(screen.getByAltText("Tera: Fire")).toBeTruthy();
    });

    const minimalLayoutCases = [
        {
            label: "issue #417 saved Platinum team with sprite mode",
            pokemon: {
                ...basePokemon,
                id: "issue-417",
                species: "Venusaur",
                nickname: "",
                level: undefined,
                position: 11,
                moves: [
                    "synthesis",
                    "leaf blade",
                    "earth power",
                    "sleep powder",
                ],
            },
            style: {
                ...baseStyle,
                minimalTeamLayout: true,
                spritesMode: true,
                scaleSprites: true,
                showPokemonMoves: true,
                usePokemonGBAFont: true,
            },
            game: { name: "Platinum", customName: "" } as Game,
            expectedText: "Venusaur",
        },
        {
            label: "issue #493 LeafGreen team with minimal layout enabled",
            pokemon: {
                ...basePokemon,
                id: "issue-493",
                species: "Charmander",
                nickname: "Cinna",
                level: 5,
                gameOfOrigin: "LeafGreen" as GameName,
            },
            style: {
                ...baseStyle,
                minimalTeamLayout: true,
                minimalBoxedLayout: true,
                minimalDeadLayout: true,
                spritesMode: true,
                showPokemonMoves: false,
                teamPokemonBorder: false,
            },
            game: { name: "LeafGreen", customName: "Genlocke" } as Game,
            expectedText: "Cinna",
        },
        {
            label: "issue #509 newly added FireRed Pokemon",
            pokemon: {
                ...basePokemon,
                id: "issue-509",
                species: "Charmander",
                nickname: "",
                level: undefined,
                gameOfOrigin: "FireRed" as GameName,
            },
            style: {
                ...baseStyle,
                minimalTeamLayout: true,
                minimalBoxedLayout: true,
                grayScaleDeadPokemon: true,
                showPokemonMoves: false,
                oldMetLocationFormat: true,
                resultWidth: "800",
            },
            game: { name: "FireRed", customName: "" } as Game,
            expectedText: "Charmander",
        },
    ];

    minimalLayoutCases.forEach(({ label, pokemon, style, game, expectedText }) => {
        it(`uses minimal layout without blanking for ${label}`, () => {
            render(
                <TeamPokemonBase
                    pokemon={pokemon}
                    style={style}
                    game={game}
                    selectPokemon={vi.fn()}
                    editor={baseEditor}
                    customTypes={[]}
                />,
            );

            const wrapper = screen.getByRole("presentation").parentElement;
            expect(wrapper?.className ?? "").toContain("pokemon-container");
            expect(wrapper?.className ?? "").toContain("minimal");
            expect(screen.getByText(expectedText)).toBeTruthy();
            expect(
                screen.queryByText("A Pokémon could not be rendered."),
            ).toBeNull();
            expect(screen.queryByTestId("moves")).toBeNull();
        });
    });


    it("renders a shiny indicator next to the pokemon name when shiny", () => {
        render(
            <TeamPokemonInfo
                generation={Generation.Gen3}
                style={baseStyle}
                pokemon={{ ...basePokemon, shiny: true }}
                customTypes={[]}
                linkedPokemon={undefined}
                game={baseGame}
            />,
        );

        expect(screen.getByAltText("Shiny")).toBeTruthy();
    });



    it("omits the shiny indicator for non-shiny pokemon", () => {
        render(
            <TeamPokemonInfo
                generation={Generation.Gen3}
                style={baseStyle}
                pokemon={{ ...basePokemon, shiny: false }}
                customTypes={[]}
                linkedPokemon={undefined}
                game={baseGame}
            />,
        );

        expect(screen.queryByAltText("Shiny")).toBeNull();
    });

});

describe("TeamPokemonInfo", () => {
    it("renders moves when enabled", () => {
        render(
            <TeamPokemonInfo
                generation={Generation.Gen3}
                style={baseStyle}
                pokemon={basePokemon}
                customTypes={[]}
                linkedPokemon={undefined}
                game={baseGame}
            />,
        );

        expect(screen.getByTestId("moves")).toBeTruthy();
    });

    it("omits moves when disabled", () => {
        const styleWithoutMoves = { ...baseStyle, showPokemonMoves: false };

        render(
            <TeamPokemonInfo
                generation={Generation.Gen3}
                style={styleWithoutMoves}
                pokemon={basePokemon}
                customTypes={[]}
                linkedPokemon={undefined}
                game={baseGame}
            />,
        );

        expect(screen.queryByTestId("moves")).toBeNull();
    });

    it("uses type-colored backgrounds when selected", () => {
        const { container } = render(
            <TeamPokemonInfo
                generation={Generation.Gen3}
                style={{ ...baseStyle, pokemonBackgroundSource: "type" }}
                pokemon={basePokemon}
                customTypes={[]}
                linkedPokemon={undefined}
                game={baseGame}
            />,
        );

        const pokemonInfo = container.querySelector(
            ".pokemon-info",
        ) as HTMLElement;
        expect(pokemonInfo.style.backgroundImage).toContain("#39BF3C");
        expect(pokemonInfo.style.backgroundImage).toContain("#75226B");
    });

    it("shows Gen 1 special stat label", () => {
        const pokemonWithStats: Pokemon = {
            ...basePokemon,
            extraData: {
                currentHp: 10,
                attack: 20,
                defense: 30,
                special: 40,
                speed: 50,
            },
        };

        render(
            <TeamPokemonInfo
                generation={Generation.Gen1}
                style={baseStyle}
                pokemon={pokemonWithStats}
                customTypes={[]}
                linkedPokemon={undefined}
                game={baseGame}
            />,
        );

        expect(screen.getByText("SPC")).toBeTruthy();
        expect(screen.queryByText("SPATK")).toBeNull();
    });

    it("shows split special stats for later generations", () => {
        const pokemonWithSplitStats: Pokemon = {
            ...basePokemon,
            extraData: {
                currentHp: 10,
                attack: 20,
                defense: 30,
                specialAttack: 40,
                specialDefense: 50,
                speed: 60,
            },
        };

        render(
            <TeamPokemonInfo
                generation={Generation.Gen3}
                style={baseStyle}
                pokemon={pokemonWithSplitStats}
                customTypes={[]}
                linkedPokemon={undefined}
                game={baseGame}
            />,
        );

        expect(screen.getByText("SPATK")).toBeTruthy();
        expect(screen.getByText("SPDEF")).toBeTruthy();
    });

    for (const generation of [Generation.Gen4, Generation.Gen5]) {
        it(`shows Gen ${generation} save stats from nested extra data`, () => {
            const pokemonWithSaveStats: Pokemon = {
                ...basePokemon,
                extraData: {
                    friendship: 255,
                    stats: {
                        currentHp: 269,
                        maxHp: 269,
                        attack: 139,
                        defense: 165,
                        speed: 317,
                        specialAttack: 305,
                        specialDefense: 194,
                    },
                },
            };

            render(
                <TeamPokemonInfo
                    generation={generation}
                    style={baseStyle}
                    pokemon={pokemonWithSaveStats}
                    customTypes={[]}
                    linkedPokemon={undefined}
                    game={baseGame}
                />,
            );

            expect(screen.getByText("269")).toBeTruthy();
            expect(screen.getByText("139")).toBeTruthy();
            expect(screen.getByText("305")).toBeTruthy();
            expect(screen.getByText("194")).toBeTruthy();
            expect(screen.getByTestId("pokemon-friendship").textContent).toBe(
                "255",
            );
        });
    }

    it("shows game of origin when enabled", () => {
        const styleWithGameOrigin = {
            ...baseStyle,
            displayGameOriginForBoxedAndDead: true,
        };

        render(
            <TeamPokemonInfo
                generation={Generation.Gen5}
                style={styleWithGameOrigin}
                pokemon={{ ...basePokemon, gameOfOrigin: "White 2" }}
                customTypes={[]}
                linkedPokemon={undefined}
                game={baseGame}
            />,
        );

        expect(screen.getByTestId("pokemon-gameoforigin").textContent).toBe(
            "White 2",
        );
    });


    it("renders primary and extra notes as separate multiline blocks", () => {
        const { container } = render(
            <TeamPokemonInfo
                generation={Generation.Gen3}
                style={baseStyle}
                pokemon={{
                    ...basePokemon,
                    notes: "EVs: 252 HP\n252 Defense",
                    extraNotes: "Keep for Rival",
                }}
                customTypes={[]}
                linkedPokemon={undefined}
                game={baseGame}
            />,
        );

        const noteBlocks = container.querySelectorAll(".pokemon-notes");
        expect(noteBlocks).toHaveLength(2);
        expect(noteBlocks[0].textContent).toBe("EVs: 252 HP\n252 Defense");
        expect((noteBlocks[0] as HTMLElement).style.whiteSpace).toBe("pre-wrap");
        expect(noteBlocks[1].textContent).toBe("Keep for Rival");
        expect(noteBlocks[1].className).toContain("pokemon-extra-notes");
    });


    it("keeps team game origin as a badge when only boxed background is enabled", () => {
        const styleWithBoxedBackground = {
            ...baseStyle,
            displayGameOriginForBoxedAndDead: true,
            displayBackgroundInsteadOfBadge: true,
        };

        render(
            <TeamPokemonInfo
                generation={Generation.Gen5}
                style={styleWithBoxedBackground}
                pokemon={{
                    ...basePokemon,
                    status: "Team",
                    gameOfOrigin: "White 2",
                }}
                customTypes={[]}
                linkedPokemon={undefined}
                game={baseGame}
            />,
        );

        expect(screen.getByTestId("pokemon-gameoforigin").textContent).toBe(
            "White 2",
        );
    });



    it("uses game origin background for boxed pokemon when boxed background is enabled", () => {
        const styleWithBoxedBackground = {
            ...baseStyle,
            displayGameOriginForBoxedAndDead: true,
            displayBackgroundInsteadOfBadge: true,
        };
        const { container } = render(
            <TeamPokemonInfo
                generation={Generation.Gen5}
                style={styleWithBoxedBackground}
                pokemon={{
                    ...basePokemon,
                    status: "Boxed",
                    gameOfOrigin: "White 2",
                }}
                customTypes={[]}
                linkedPokemon={undefined}
                game={baseGame}
            />,
        );

        expect(screen.queryByTestId("pokemon-gameoforigin")).toBeNull();
        expect(
            (container.querySelector(".pokemon-info") as HTMLElement).style
                .backgroundColor,
        ).toBe("rgb(242, 232, 232)");
    });



    it("uses game origin background for team pokemon only when team background is enabled", () => {
        const styleWithTeamBackground = {
            ...baseStyle,
            displayGameOriginForBoxedAndDead: true,
            displayBackgroundInsteadOfBadge: true,
            displayTeamBackgroundInsteadOfBadge: true,
        };
        const { container } = render(
            <TeamPokemonInfo
                generation={Generation.Gen5}
                style={styleWithTeamBackground}
                pokemon={{
                    ...basePokemon,
                    status: "Team",
                    gameOfOrigin: "White 2",
                }}
                customTypes={[]}
                linkedPokemon={undefined}
                game={baseGame}
            />,
        );

        expect(screen.queryByTestId("pokemon-gameoforigin")).toBeNull();
        expect(
            (container.querySelector(".pokemon-info") as HTMLElement).style
                .backgroundColor,
        ).toBe("rgb(242, 232, 232)");
    });


});
