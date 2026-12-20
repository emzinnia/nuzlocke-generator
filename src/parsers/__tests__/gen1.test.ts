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
    it("reads Blue trainer fields and levels from their cartridge offsets", async () => {
        const save = Buffer.from(readFileSync(join(__dirname, "../blue.sav")));
        const result = await parseGen1Save(save, { boxMappings });
        expect(result.trainer).toMatchObject({ id: "46715", money: 3000, time: "133:22" });
        expect(result.pokemon.filter(p => p.status === "Team").map(p => p.level))
            .toEqual([100, 100, 100, 100, 100]);
        expect(result.pokemon.filter(p => p.status === "Boxed")).toEqual([
            expect.objectContaining({ species: "Charmander", level: 5 }),
        ]);
    });

    it("ignores stale party slots and bank data before the first box switch", async () => {
        const save = Buffer.from(readFileSync(join(__dirname, "../blue.sav")));
        save[0x2f2c] = 1;
        save[0x2f2e] = 0xff; // End of the one-member party species list.
        save[0x2f2c + 8 + 3] = 255; // Stale boxed level on a party record.
        save.copy(save, 0x4462, 0x30c0, 0x30c0 + 0x462);
        save[0x4462 + 0x16 + 3] = 255; // Uninitialized bank contains a stale record.
        save.writeUInt16BE(42, 0x2605);
        save[0x2cef] = 4;
        const result = await parseGen1Save(save, { boxMappings });
        expect(result.trainer).toMatchObject({ id: "00042", time: "133:04" });
        expect(result.pokemon.map(p => [p.status, p.level])).toEqual([
            ["Team", 100], ["Boxed", 5],
        ]);
    });

    it("skips an erased box count but keeps occupied banks after a box switch", async () => {
        const save = Buffer.from(readFileSync(join(__dirname, "../blue.sav")));
        save[0x284c] = 0x80;
        save.copy(save, 0x4462, 0x30c0, 0x30c0 + 0x462);
        save.copy(save, 0x48c4, 0x30c0, 0x30c0 + 0x462);
        save[0x48c4] = 0xff;
        const result = await parseGen1Save(save, { boxMappings });
        expect(result.pokemon.filter(p => p.status === "Boxed").map(p => p.level))
            .toEqual([5, 5]);
    });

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
