import * as React from "react";
import { render, screen, waitFor } from "utils/testUtils";
import { PokemonIconPlain, getIconURL } from "../PokemonIcon";

const baseProps = {
    id: "pikachu",
    species: "Pikachu",
    onClick: vi.fn(),
    selectedId: null,
};

describe(PokemonIconPlain.name, () => {
    it("does not let the default icon image start a native browser drag", () => {
        render(<PokemonIconPlain {...baseProps} />);

        expect(screen.getByAltText("Pikachu").getAttribute("draggable")).toBe(
            "false",
        );
    });

    it("does not let a custom icon image start a native browser drag", async () => {
        render(
            <PokemonIconPlain
                {...baseProps}
                customIcon="data:image/png;base64,custom"
            />,
        );

        await waitFor(() =>
            expect(
                screen.getByAltText("Pikachu").getAttribute("draggable"),
            ).toBe("false"),
        );
    });
});
import { describe, expect, it } from "vitest";


import { Forme } from "utils";



describe("getIconURL", () => {
    it("builds Paldean Tauros icon URLs for each breed", () => {
        expect(
            getIconURL({
                id: "paldean",
                species: "Tauros",
                forme: Forme.Paldean,
            }),
        ).toEqual("icons/pokemon/regular/tauros-paldea.png");
        expect(
            getIconURL({
                id: "paldean-aqua",
                species: "Tauros",
                forme: Forme["Paldean-Aqua"],
            }),
        ).toEqual("icons/pokemon/regular/tauros-paldea-aqua.png");
        expect(
            getIconURL({
                id: "paldean-blaze",
                species: "Tauros",
                forme: Forme["Paldean-Blaze"],
            }),
        ).toEqual("icons/pokemon/regular/tauros-paldea-blaze.png");
    });
});

