import * as React from "react";
import { fireEvent, render, screen, within } from "utils/testUtils";
import { describe, expect, it, vi } from "vitest";
import { Pokemon } from "models";
import { styleDefaults, Types } from "utils";
import { PokemonLocationChecklist } from "../PokemonLocationChecklist";

vi.mock("components/Pokemon/PokemonIcon/PokemonIcon", () => ({
    PokemonIcon: (props: Pokemon) => (
        <span data-testid={`pokemon-icon-${props.species.toLowerCase()}`}>
            {props.nickname || props.species}
        </span>
    ),
}));

const boxes = [
    { id: 0, position: 0, name: "Team" },
    { id: 1, position: 1, name: "Boxed" },
    { id: 2, position: 2, name: "Dead" },
];

const defaultProps = {
    game: { name: "SoulSilver" as const, customName: "" },
    style: { ...styleDefaults, editorDarkMode: false },
    boxes,
    excludedAreas: [],
    customAreas: [],
};

const createPokemon = (overrides: Partial<Pokemon>): Pokemon => ({
    id: `poke-${overrides.species}-${overrides.met}`,
    species: "Pidgey",
    status: "Boxed",
    met: "Route 29",
    types: [Types.Normal, Types.Flying],
    ...overrides,
});

const locationRow = (location: string) => {
    const row = screen.getByText(location, { selector: "div" }).parentElement;
    if (!row) throw new Error(`Unable to find row for ${location}`);
    return row;
};

describe("<PokemonLocationChecklist /> game filter", () => {
    it("counts an old Seavault Canyon catch once on the corrected row", () => {
        const { container } = render(
            <PokemonLocationChecklist
                {...defaultProps}
                game={{ name: "FireRed", customName: "" }}
                pokemon={[createPokemon({ met: "Seavault Canyon", status: "Team" })]}
                customAreas={["Sevault Canyon"]}
            />,
        );

        expect(screen.queryByText("Seavault Canyon")).toBeNull();
        expect(
            within(locationRow("Sevault Canyon")).getByTestId("pokemon-icon-pidgey"),
        ).toBeDefined();
        const areaCount = screen.getAllByRole("menuitem").length;
        const team = container.querySelector<HTMLElement>(".checklist-progress div > div");
        expect(team?.style.width).toBe(`${(100 / areaCount).toFixed(1)}%`);
    });

    it("honors an older save's exclusion of Seavault Canyon", () => {
        render(
            <PokemonLocationChecklist
                {...defaultProps}
                game={{ name: "LeafGreen", customName: "" }}
                pokemon={[]}
                excludedAreas={["Seavault Canyon"]}
            />,
        );

        expect(screen.getByText("Tanoby Ruins")).toBeDefined();
        expect(screen.queryByText("Sevault Canyon")).toBeNull();
    });

    it("includes legacy current-run pokemon when filtering to the active game", () => {
        render(
            <PokemonLocationChecklist
                {...defaultProps}
                pokemon={[
                    createPokemon({
                        species: "Pidgey",
                        nickname: "Patrick",
                        status: "Dead",
                        met: "Route 29",
                        gameOfOrigin: "None",
                    }),
                    createPokemon({
                        species: "Zubat",
                        status: "Got Away",
                        met: "Slowpoke Well",
                        gameOfOrigin: "None",
                        hidden: true,
                        types: [Types.Poison, Types.Flying],
                    }),
                ]}
            />,
        );

        fireEvent.change(screen.getByRole("combobox", { name: /Filter by Game/ }), {
            target: { value: "SoulSilver" },
        });

        expect(
            within(locationRow("Route 29")).getByTestId("pokemon-icon-pidgey"),
        ).toBeDefined();
        expect(
            within(locationRow("Slowpoke Well")).getByTestId(
                "pokemon-icon-zubat",
            ),
        ).toBeDefined();
    });

    it("defaults to the active game and excludes pokemon from explicit other games", () => {
        render(
            <PokemonLocationChecklist
                {...defaultProps}
                pokemon={[
                    createPokemon({
                        species: "Pidgey",
                        met: "Route 30",
                        gameOfOrigin: "HeartGold",
                    }),
                ]}
            />,
        );

        expect((screen.getByRole("combobox", { name: /Filter by Game/ }) as HTMLSelectElement).value).toBe(
            "SoulSilver",
        );

        expect(
            within(locationRow("Route 30")).queryByTestId(
                "pokemon-icon-pidgey",
            ),
        ).toBeNull();
    });
});
