import { describe, expect, it, beforeAll } from "vitest";

import { Gen1PokemonObject, transformPokemon, parseGen1Save } from "../gen1";

const duplicateIvPokemon: Gen1PokemonObject = {
    entriesUsed: 2,
    speciesList: ["Beedrill", "Beedrill"],
    pokemonList: [
        {
            species: "Beedrill",
            level: 65,
            type1: "Bug",
            type2: "Poison",
            moves: ["Twineedle"],
            id: "4242",
        },
        {
            species: "Beedrill",
            level: 18,
            type1: "Bug",
            type2: "Poison",
            moves: ["Fury Attack"],
            id: "4242",
        },
    ],
    pokemonNames: ["Buzz", "Buzz Jr"],
};

describe("Gen 1 parser Pokemon IDs", () => {
    it("deduplicates repeated IV-derived IDs in one imported list", () => {
        const pokemon = transformPokemon(duplicateIvPokemon, "Team");

        expect(pokemon.map((poke) => poke.id)).toEqual([
            "4242-sav",
            "4242-sav-1",
        ]);
    });

    it("keeps IDs unique across party and box imports", () => {
        const idTracker = new Map<string, number>();
        const partyPokemon = transformPokemon(
            {
                ...duplicateIvPokemon,
                pokemonList: [duplicateIvPokemon.pokemonList[0]],
                pokemonNames: [duplicateIvPokemon.pokemonNames[0]],
            },
            "Team",
            1,
            idTracker,
        );
        const boxedPokemon = transformPokemon(
            {
                ...duplicateIvPokemon,
                pokemonList: [duplicateIvPokemon.pokemonList[1]],
                pokemonNames: [duplicateIvPokemon.pokemonNames[1]],
            },
            "Boxed",
            2,
            idTracker,
        );

        expect([...partyPokemon, ...boxedPokemon].map((poke) => poke.id)).toEqual([
            "4242-sav",
            "4242-sav-1",
        ]);
    });
});

import { readFileSync } from "fs";


import { fileURLToPath } from "url";


import { dirname, join } from "node:path";


import { Buffer } from "buffer";



const __filename = fileURLToPath(import.meta.url);


const __dirname = dirname(__filename);



const boxMappings = Array.from({ length: 12 }, (_, i) => ({
    key: i + 1,
    name: `Box ${i + 1}`,
    status: "Boxed",
}));



describe("Gen 1 Save Parser", () => {
    describe("Red Save File", () => {
        let saveData: Buffer;

        beforeAll(() => {
            const savePath = join(__dirname, "../red.sav");
            saveData = Buffer.from(readFileSync(savePath));
        });

        it("should parse the save file without errors", async () => {
            const result = await parseGen1Save(saveData, {
                boxMappings,
                selectedGame: "Red",
            });

            expect(result).toBeDefined();
            expect(result.pokemon).toBeDefined();
            expect(result.pokemon.length).toBeGreaterThan(0);
        });

        it("should assign unique positions across boxed Pokemon", async () => {
            const result = await parseGen1Save(saveData, {
                boxMappings,
                selectedGame: "Red",
            });

            const boxedPokemon = result.pokemon.filter(
                (p) => p.status === "Boxed",
            );
            const positions = boxedPokemon.map((p) => p.position);

            expect(boxedPokemon.length).toBeGreaterThan(20);
            expect(new Set(positions).size).toBe(positions.length);
            expect(boxedPokemon[0].position).toBe(1);
            // Second box starts at BOX_CAPACITY + 1.
            expect(boxedPokemon[20]?.position).toBe(21);
        });
    });
});

