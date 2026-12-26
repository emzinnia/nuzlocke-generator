import { describe, expect, it } from "vitest";
import { Generation, Types } from "utils";
import { Pokemon } from "models";
import { getFormeInputConfig } from "../CurrentPokemonEdit";
import { createEdit } from "../CurrentPokemonInput";

describe("custom Pokemon formes", () => {
    it("uses the run's generation when changing appliances", () => {
        const edit = {
            inputName: "forme", value: "Wash", edit: { forme: "Wash" },
            pokemon: { id: "rotom", species: "Rotom", typesOverridden: true },
        };
        expect(createEdit({ ...edit, generation: Generation.Gen4 })).toEqual({
            forme: "Wash", types: ["Electric", "Ghost"], typesOverridden: undefined,
        });
        expect(createEdit({ ...edit, generation: Generation.Gen5 })).toMatchObject({
            types: ["Electric", "Water"],
        });
    });

    it("remembers an explicit type choice until the user selects the game's defaults", () => {
        const typesFor = (type: Types) => createEdit({
            inputName: "types",
            edit: { types: [type, type] },
            generation: Generation.Gen2,
            pokemon: { id: "dog", species: "Snubbull" },
        });
        expect(typesFor(Types.Fairy)).toMatchObject({ typesOverridden: true });
        expect(typesFor(Types.Normal)).toHaveProperty("typesOverridden", undefined);
    });

    it("uses a text input for custom species formes", () => {
        expect(getFormeInputConfig("zinunas")).toEqual({
            type: "text",
            options: undefined,
        });
    });

    it("keeps canonical species on the forme select", () => {
        expect(getFormeInputConfig("Tauros")).toMatchObject({
            type: "select",
            options: ["Normal", "Paldean", "Paldean-Aqua", "Paldean-Blaze"],
        });
    });

    it("does not reset custom species types when editing a custom forme", () => {
        const pokemon = {
            species: "zinunas",
            types: [Types.Shadow, "None" as Types],
        } as Pokemon;

        expect(
            createEdit({
                inputName: "forme",
                value: "Speed",
                pokemon,
                edit: { forme: "Speed" },
            }),
        ).toEqual({ forme: "Speed" });
    });
});
