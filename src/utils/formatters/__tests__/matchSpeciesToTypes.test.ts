import { matchSpeciesToTypes } from "../matchSpeciesToTypes";
import { Types } from "../../Types";
import { Generation, getGameGeneration } from "../../getters/getGameGeneration";
import { listOfGames } from "../../data/listOfGames";

describe("historical Pokémon types", () => {
    const changes = [
        [["Magnemite", "Magneton"], Generation.Gen1, ["Electric", "Electric"], ["Electric", "Steel"]],
        [["Cleffa", "Clefairy", "Clefable", "Togepi", "Snubbull", "Granbull"],
            Generation.Gen5, ["Normal", "Normal"], ["Fairy", "Fairy"]],
        [["Igglybuff", "Jigglypuff", "Wigglytuff", "Azurill"],
            Generation.Gen5, ["Normal", "Normal"], ["Normal", "Fairy"]],
        [["Togetic", "Togekiss"], Generation.Gen5, ["Normal", "Flying"], ["Fairy", "Flying"]],
        [["Marill", "Azumarill"], Generation.Gen5, ["Water", "Water"], ["Water", "Fairy"]],
        [["Mr. Mime", "Mime Jr.", "Ralts", "Kirlia", "Gardevoir"],
            Generation.Gen5, ["Psychic", "Psychic"], ["Psychic", "Fairy"]],
        [["Mawile"], Generation.Gen5, ["Steel", "Steel"], ["Steel", "Fairy"]],
        [["Cottonee", "Whimsicott"], Generation.Gen5, ["Grass", "Grass"], ["Grass", "Fairy"]],
    ] as const;

    for (const [species, through, past, current] of changes) {
        for (const name of species) {
            it(`uses the selected game's types for ${name}`, () => {
                for (const game of listOfGames) {
                    const generation = getGameGeneration(game);
                    expect(matchSpeciesToTypes(name, "Normal", generation), game)
                        .toEqual(generation <= through ? past : current);
                }
                expect(matchSpeciesToTypes(name)).toEqual(current);
            });
        }
    }

    const appliances = [
        ["Heat", "Fire"], ["Wash", "Water"], ["Frost", "Ice"], ["Fan", "Flying"], ["Mow", "Grass"],
    ] as const;
    for (const [forme, secondary] of appliances) {
        it(`keeps ${forme} Rotom Electric/Ghost through Platinum and HGSS`, () => {
            expect(matchSpeciesToTypes("Rotom", forme, Generation.Gen4)).toEqual(["Electric", "Ghost"]);
            expect(matchSpeciesToTypes("Rotom", forme, Generation.Gen5)).toEqual(["Electric", secondary]);
            expect(matchSpeciesToTypes("Rotom", forme.toLowerCase(), Generation.Gen5))
                .toEqual(["Electric", secondary]);
            expect(matchSpeciesToTypes("Rotom", forme)).toEqual(["Electric", secondary]);
        });
    }

    it("keeps distinct forms and species without a past type intact", () => {
        expect(matchSpeciesToTypes("Rotom", "Normal", Generation.Gen9)).toEqual(["Electric", "Ghost"]);
        expect(matchSpeciesToTypes("Mr. Mime", "Galarian", Generation.Gen4)).toEqual(["Ice", "Psychic"]);
        expect(matchSpeciesToTypes("Gardevoir", "Mega", Generation.Gen5)).toEqual(["Psychic", "Fairy"]);
        expect(matchSpeciesToTypes("Sylveon", undefined, Generation.Gen5)).toEqual(["Fairy", "Fairy"]);
        expect(matchSpeciesToTypes("Sunkern", undefined, Generation.Gen2)).toEqual(["Grass", "Grass"]);
    });
});

describe(matchSpeciesToTypes.name, () => {
    it("returns the Aron line types in canonical order", () => {
        expect(matchSpeciesToTypes("Aron")).toEqual([
            Types.Steel,
            Types.Rock,
        ]);
        expect(matchSpeciesToTypes("Lairon")).toEqual([
            Types.Steel,
            Types.Rock,
        ]);
        expect(matchSpeciesToTypes("Aggron")).toEqual([
            Types.Steel,
            Types.Rock,
        ]);
    });

    it("returns Mega Lopunny's Fighting secondary type", () => {
        expect(matchSpeciesToTypes("Lopunny", "Mega")).toEqual([
            Types.Normal,
            Types.Fighting,
        ]);
    });
});
