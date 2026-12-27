import * as React from "react";

import { Move, MovesBase } from "../Moves";
import { TeamPokemonInfo } from "../TeamPokemon";
import { render, screen } from "utils/testUtils";
import { Generation, Types, styleDefaults } from "utils";
import type { Pokemon } from "models";

describe(Move.name, () => {
    it("renders its contents", () => {
        const move = "Bug Bite";
        const { container } = render(
            <Move
                index={0}
                type={Types.Bug}
                move={move}
                customTypes={[]}
                style={styleDefaults}
                stripClasses={false}
            />,
        );

        const { outerHTML } = container;
        expect(outerHTML).toContain(move);
        expect(outerHTML).toContain("move-bug-bite");
    });
});

const teamCard = (
    types: Pokemon["types"],
    moves: string[],
    source: "type" | "accent" | "game-origin" = "type",
) => render(
    <TeamPokemonInfo
        pokemon={{ id: "test", species: "Sunkern", gameOfOrigin: "Crystal", types, moves }}
        game={{ name: "Crystal", customName: "" }}
        style={{ ...styleDefaults, showPokemonMoves: true, pokemonBackgroundSource: source }}
        customTypes={[]}
        generation={Generation.Gen2}
    />,
);

describe("move contrast on type backgrounds", () => {
    it("outlines Mega Drain on Sunkern without changing the fill or outlining other moves", () => {
        teamCard([Types.Grass, Types.Grass], ["Mega Drain", "Growth"]);
        const same = screen.getByText("Mega Drain");
        expect(same.style.backgroundColor).toBe("rgb(57, 191, 60)");
        expect(same.style.outline).toContain("1px");
        expect(same.style.outlineOffset).toBe("-1px");
        expect(same.classList.contains("move-matching-background")).toBe(true);
        expect(screen.getByText("Growth").style.outline).toBe("");
    });

    it("checks both gradient colors and the historical move type", () => {
        teamCard([Types.Normal, Types.Flying], ["Charm", "Fly", "Bite"]);
        expect(screen.getByText("Charm").style.outline).toContain("1px");
        expect(screen.getByText("Fly").style.outline).toContain("1px");
        expect(screen.getByText("Bite").style.outline).toBe("");
    });

    it("renders a single-entry imported monotype and gives its move a light edge", () => {
        const { container } = teamCard(JSON.parse('["Water"]'), ["Water Gun"]);
        const info = container.querySelector(".pokemon-info") as HTMLElement;
        expect(info.style.backgroundImage).toContain("#5B64DE");
        expect(screen.getByText("Water Gun").style.outline).toContain("255");
    });

    it.each(["accent", "game-origin"] as const)("leaves %s backgrounds alone", (source) => {
        teamCard([Types.Grass, Types.Grass], ["Absorb"], source);
        expect(screen.getByText("Absorb").style.outline).toBe("");
    });

    it("checks custom move colors even when the two type names differ", () => {
        render(
            <MovesBase
                backgroundTypes={[Types.Grass]}
                generation={Generation.Gen2}
                moves={["My Move"]}
                style={styleDefaults}
                customMoveMap={[{ id: "move", move: "My Move", type: "Leaf" }]}
                customTypes={[{ id: "type", type: "Leaf", color: "#39bf3c" }]}
            />,
        );
        expect(screen.getByText("My Move").style.outline).toContain("1px");
    });
});
