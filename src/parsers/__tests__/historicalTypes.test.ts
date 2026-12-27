import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Pokemon } from "models";
import { parseGen2Save } from "../gen2";
import { parseGen3Save } from "../gen3";
import { parseGen4Save } from "../gen4";
import { parseGen5Save } from "../gen5";

const fixture = (file: string) => readFileSync(join(process.cwd(), "src", "parsers", file));
const boxMappings = Array.from({ length: 24 }, (_, i) => ({ key: i + 1, status: "Boxed" }));

function checkTypes(roster: Pokemon[], expected: Record<string, string[]>) {
    for (const [species, types] of Object.entries(expected)) {
        const matches = roster.filter(p => p.species === species);
        expect(matches.length, species).toBeGreaterThan(0);
        for (const member of matches) expect(member.types, species).toEqual(types);
    }
}

describe("save files use their game's species types", () => {
    it("uses Normal Snubbull and pure Water Marill in Crystal", async () => {
        const { pokemon } = await parseGen2Save(fixture("crystal2.sav"), {
            boxMappings, isCrystal: true,
        });
        checkTypes(pokemon, {
            Snubbull: ["Normal", "Normal"],
            Marill: ["Water", "Water"],
            Magneton: ["Electric", "Steel"],
        });
    });

    it("keeps the original monotypes in Emerald", async () => {
        const { pokemon } = await parseGen3Save(fixture("emerald2.sav"), {
            boxMappings, selectedGame: "Emerald",
        });
        checkTypes(pokemon, { Granbull: ["Normal"], Gardevoir: ["Psychic"], Mawile: ["Steel"] });
    });

    it("keeps Normal/Flying Togekiss in Diamond", async () => {
        const { pokemon } = await parseGen4Save(fixture("diamond.sav"), {
            boxMappings, selectedGame: "DP",
        });
        checkTypes(pokemon, { Togekiss: ["Normal", "Flying"], "Mime Jr.": ["Psychic"], Azurill: ["Normal"] });
    });

    it("uses the save generation for native and transferred Pokémon in Black 2", async () => {
        const { pokemon } = await parseGen5Save(fixture("black2.sav"), {
            boxMappings, selectedGame: "B2W2",
        });
        checkTypes(pokemon, { Whimsicott: ["Grass"], Snubbull: ["Normal"], Azumarill: ["Water"] });
    });
});
