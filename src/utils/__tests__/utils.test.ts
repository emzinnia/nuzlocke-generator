import {
    addForme,
    choose,
    styleDefaults,
    matchSpeciesToTypes,
    listOfPokemon,
    speciesToNumber,
    Forme,
    mapTrainerImage,
    Generation,
    typeToColor,
    isEmpty,
    getIconFormeSuffix,
    formatBallText,
    normalizePokeballName,
} from "utils";
import * as React from "react";
import * as Color from "color";
import { DeepSet } from "../DeepSet";
import { Types } from "../Types";
import { handleMovesGenerationsExceptions } from "utils/handleMovesGenerationExceptions";
import { getGameGeneration } from "utils";
import { gameOfOriginToColor } from "utils/formatters/gameOfOriginToColor";
import { getDeepObject } from "utils";
import { getEncounterMap } from "utils";
import { getMoveType } from "utils";
import { getDisplayNameForTest } from "utils";
import { getGameRegion, Region } from "utils";
import { numberToSpecies } from "utils/formatters/numberToSpecies";
import { capitalize } from "utils/formatters/capitalize";
import { matchNatureToToxtricityForme } from "utils/matchNatureToToxtricityForme";
import { Nature } from "utils/Nature";
import { getAdditionalFormes } from "utils/getters/getAdditionalFormes";
import { getEvolutionLine } from "utils";
import { EvolutionTree } from "utils";

const objectPropertiesWhere = (
    obj: object,
    filter: (value: unknown) => boolean,
) =>
    Array.from(Object.values(obj)).filter(filter).length;

describe("addForme", () => {
    it("returns an alolan species", () => {
        const forme = addForme("diglett", "Alolan");
        expect(forme).toEqual("alolan-diglett");
    });
    it("returns a mega forme", () => {
        const forme = addForme("alakazam", "Mega");
        expect(forme).toEqual("alakazam-mega");
    });
    it("returns a hisuian species", () => {
        const forme = addForme("arcanine", "Hisuian");
        expect(forme).toEqual("hisuian-arcanine");
    });
    it("returns a hisuian species from a normalized forme value", () => {
        const forme = addForme("arcanine", Forme.Hisuian);
        expect(forme).toEqual("hisuian-arcanine");
    });

    it("returns Castform weather formes", () => {
        expect(addForme("castform", "Sunny")).toEqual("castform-sunny");
        expect(addForme("castform", "Rainy")).toEqual("castform-rainy");
        expect(addForme("castform", "Snowy")).toEqual("castform-snowy");
    });

    it("returns paldean Tauros formes", () => {
        expect(addForme("tauros", "Paldean")).toEqual("paldean-tauros");
        expect(addForme("tauros", "Paldean-Aqua")).toEqual(
            "paldean-aqua-tauros",
        );
        expect(addForme("tauros", "Paldean-Blaze")).toEqual(
            "paldean-blaze-tauros",
        );
    });

});

describe(getIconFormeSuffix.name, () => {
    it("returns Hisuian icon suffixes from forme names and normalized values", () => {
        expect(getIconFormeSuffix("Hisuian")).toEqual("-hisui");
        expect(getIconFormeSuffix(Forme.Hisuian)).toEqual("-hisui");
    });

    it("keeps Spring as the default icon suffix from forme names and normalized values", () => {
        expect(getIconFormeSuffix("Spring")).toEqual("");
        expect(getIconFormeSuffix(Forme.Spring)).toEqual("");
    });
});

describe("choose", () => {
    it("returns a result in the array", () => {
        const dice = [1, 2, 3, 4, 5, 6];
        const chosenDice = choose<number>(dice);
        for (let i = 0; i < 10; i++) {
            expect(dice).toContain(chosenDice);
        }
    });
});

describe("isEmpty", () => {
    it("works with nulls or undefineds", () => {
        expect(isEmpty(null)).toBe(true);
        expect(isEmpty(undefined)).toBe(true);
    });

    it("works with empty strings", () => {
        expect(isEmpty("")).toBe(true);
    });

    it("works with empty arrays", () => {
        expect(isEmpty([])).toBe(true);
    });
});

describe("styleDefaults", () => {
    it("is an object with expected values", () => {
        expect(styleDefaults).toHaveProperty("backgroundImage");
        expect(styleDefaults).toHaveProperty("topHeaderColor");
        expect(styleDefaults.editorDarkMode).toBe(false);
        expect(typeof styleDefaults).toBe("object");
        expect(styleDefaults.imageStyle).toBe("round");
        expect(objectPropertiesWhere(styleDefaults, (p) => p === "round")).toBe(
            1,
        );
        expect(objectPropertiesWhere(styleDefaults, (p) => Boolean(p))).toBe(29);
    });
});

describe("getAdditionalFormes", () => {
    it("includes every Gigantamax species option", () => {
        const gigantamaxSpecies = [
            "Venusaur",
            "Charizard",
            "Blastoise",
            "Butterfree",
            "Pikachu",
            "Meowth",
            "Machamp",
            "Gengar",
            "Kingler",
            "Lapras",
            "Eevee",
            "Snorlax",
            "Garbodor",
            "Melmetal",
            "Rillaboom",
            "Cinderace",
            "Inteleon",
            "Corviknight",
            "Orbeetle",
            "Drednaw",
            "Coalossal",
            "Flapple",
            "Appletun",
            "Sandaconda",
            "Toxtricity",
            "Centiskorch",
            "Hatterene",
            "Grimmsnarl",
            "Alcremie",
            "Copperajah",
            "Duraludon",
        ];

        const missing = gigantamaxSpecies.filter(
            (species) => !getAdditionalFormes(species).includes("Gigantamax"),
        );

        expect(missing).toEqual([]);

        expect(getAdditionalFormes("Urshifu")).toEqual(
            expect.arrayContaining([
                "Single Strike Gigantamax",
                "Rapid Strike Gigantamax",
            ]),
        );
    });

    it("includes every Hisuian regional form option", () => {
        const hisuianSpecies = [
            "Growlithe",
            "Arcanine",
            "Voltorb",
            "Electrode",
            "Typhlosion",
            "Qwilfish",
            "Sneasel",
            "Samurott",
            "Lilligant",
            "Zorua",
            "Zoroark",
            "Braviary",
            "Sliggoo",
            "Goodra",
            "Avalugg",
            "Decidueye",
        ];

        const missing = hisuianSpecies.filter(
            (species) => !getAdditionalFormes(species).includes("Hisuian"),
        );

        expect(missing).toEqual([]);
    });
});

describe("matchSpeciesToType", () => {
    it("returns a type for a Pokemon", () => {
        expect(matchSpeciesToTypes("Bulbasaur")).toEqual(["Grass", "Poison"]);
        expect(matchSpeciesToTypes("Charizard")).toEqual(["Fire", "Flying"]);
        expect(matchSpeciesToTypes("Raichu", "Alolan")).toEqual([
            "Electric",
            "Psychic",
        ]);
        expect(
            matchSpeciesToTypes("Rattata", "Alolan", Generation.Gen7),
        ).toEqual(["Dark", "Normal"]);
        expect(
            matchSpeciesToTypes("Clefairy", undefined, Generation.Gen1),
        ).toEqual(["Normal", "Normal"]);
        expect(
            matchSpeciesToTypes("Togetic", undefined, Generation.Gen1),
        ).toEqual(["Normal", "Flying"]);
        expect(matchSpeciesToTypes("Meowth", "Galarian")).toEqual([
            "Steel",
            "Steel",
        ]);
        expect(matchSpeciesToTypes("Muk", "Alolan")).toEqual([
            "Poison",
            "Dark",
        ]);
        expect(matchSpeciesToTypes("Shaymin", "Sky")).toEqual([
            "Grass",
            "Flying",
        ]);
        expect(matchSpeciesToTypes("Arcanine", "Hisuian")).toEqual([
            "Fire",
            "Rock",
        ]);
        expect(matchSpeciesToTypes("Electrode", "Hisuian")).toEqual([
            "Electric",
            "Grass",
        ]);
        expect(matchSpeciesToTypes("Typhlosion", "Hisuian")).toEqual([
            "Fire",
            "Ghost",
        ]);
        expect(matchSpeciesToTypes("Samurott", "Hisuian")).toEqual([
            "Water",
            "Dark",
        ]);
        expect(matchSpeciesToTypes("Lilligant", "Hisuian")).toEqual([
            "Grass",
            "Fighting",
        ]);
        expect(matchSpeciesToTypes("Goodra", "Hisuian")).toEqual([
            "Steel",
            "Dragon",
        ]);
        expect(matchSpeciesToTypes("Avalugg", "Hisuian")).toEqual([
            "Ice",
            "Rock",
        ]);
        expect(matchSpeciesToTypes("Decidueye", "Hisuian")).toEqual([
            "Grass",
            "Fighting",
        ]);
        listOfPokemon.map((pokemon, index) => {
            expect(matchSpeciesToTypes(pokemon).length).toBeGreaterThan(0);
        });
    });

    it.skip("works for every pokemon", () => {
        const noMatches = listOfPokemon.filter(
            (pokemon) => matchSpeciesToTypes(pokemon) == null,
        );
        console.log(noMatches.length);
        console.log(noMatches);
        expect(false).toBe(true);
    });
});

describe(getIconFormeSuffix.name, () => {
    it("builds Lycanroc icon suffixes for each forme", () => {
        expect(getIconFormeSuffix("Midday")).toEqual("");
        expect(getIconFormeSuffix("Dusk")).toEqual("-dusk");
        expect(getIconFormeSuffix("Midnight")).toEqual("-midnight");
    });
});

describe("speciesToNumber", () => {
    it("returns a number", () => {
        expect(speciesToNumber("Bulbasaur")).toBe(1);
        expect(speciesToNumber("Zeraora")).toBe(807);
    });
});

describe("DeepSet", () => {
    it("returns an array", () => {
        const d = new DeepSet(["a", "b", "c", "d"]);
        expect(d.toArray()).toEqual(["a", "b", "c", "d"]);
    });

    it("#add", () => {
        const d = new DeepSet([
            { name: "kay" },
            { name: "bebe" },
            { name: "yellow" },
            { name: "bebe", type: "green" },
        ]);
        d.add({ name: "kay" });
        console.log(d);
        expect(d.toArray().length).toBe(4);
    });

    it("#has", () => {
        const d = new DeepSet([
            { name: "kay" },
            { name: "bebe" },
            { name: "yellow" },
            { name: "bebe", type: "green" },
        ]);
        expect(d.has({ name: "bebe", type: "green" })).toBe(true);
    });

    it("#delete", () => {
        const d = new DeepSet([
            { name: "kay" },
            { name: "bebe" },
            { name: "yellow" },
            { name: "bebe", type: "green" },
        ]);
        d.delete({ name: "kay" });
        expect(d.toArray().length).toBe(3);
    });

    it("#cheapCompare", () => {
        const k = { name: "kay" };
        const k2 = { name: "kay" };
        console.log(DeepSet.cheapCompare(k, k2));
        expect(DeepSet.cheapCompare(k, k2)).toBe(true);
    });
});

describe("MapTrainerToImage", () => {
    it("returns an image if it matches", () => {
        const t = mapTrainerImage("Ethan");
        expect(t).toContain("ethan");
        const u = mapTrainerImage("not gonna work");
        expect(u).toBe("not gonna work");
    });
});

describe("TypeToColor", () => {
    it("returns a color", () => {
        expect(typeToColor(Types.Bug)).toBe("#AEE359");
        expect(typeToColor("None")).toBe(null);
    });
});

describe("handleMoveGenerationExceptions", () => {
    it("works for Sand Attack - Gen 1", () => {
        const move = "Sand Attack";
        const generation = Generation.Gen1;
        const originalType = Types.Ground;
        expect(
            handleMovesGenerationsExceptions({
                move,
                generation,
                originalType,
            }),
        ).toBe(Types.Normal);
    });
    it("works for Charm - Gen 3", () => {
        const move = "Charm";
        const generation = Generation.Gen3;
        const originalType = Types.Fairy;
        expect(
            handleMovesGenerationsExceptions({
                move,
                generation,
                originalType,
            }),
        ).toBe(Types.Normal);
    });
    it("works for Ember - Gen 7", () => {
        const move = "Ember";
        const generation = Generation.Gen7;
        const originalType = Types.Fire;
        expect(
            handleMovesGenerationsExceptions({
                move,
                generation,
                originalType,
            }),
        ).toBe(originalType);
    });
});

describe(getGameGeneration.name, () => {
    it("do what it do", () => {
        expect(getGameGeneration("Red")).toBe(Generation.Gen1);
        expect(getGameGeneration("Emerald")).toBe(Generation.Gen3);
        // Yes it's Gen 7 now shut up
        expect(getGameGeneration("Let's Go Eevee")).toBe(Generation.Gen7);
        expect(getGameGeneration("Sword")).toBe(Generation.Gen8);
        expect(getGameGeneration("Platinum")).toBe(Generation.Gen4);
        // Assumes latest gen
        expect(
            getGameGeneration(
                "Fake Game" as unknown as Parameters<typeof getGameGeneration>[0],
            ),
        ).toBe(Generation.Gen8);
    });
});

describe(getGameRegion.name, () => {
    it("returns a region based on game", () => {
        expect(getGameRegion("Red")).toBe(Region.Kanto);
        expect(getGameRegion("Diamond")).toBe(Region.Sinnoh);
        expect(getGameRegion("Sword")).toBe(Region.Galar);
        expect(getGameRegion("Let's Go Eevee")).toBe(Region.Kanto);
    });
});

describe(gameOfOriginToColor.name, () => {
    it("returns a color for games", () => {
        const colors = {
            Red: "rgb(243, 86, 58)",
            Blue: "#3675f8",
            Yellow: "#fdd33c",
        };
        expect(gameOfOriginToColor("Red")).toBe(colors.Red);
        expect(gameOfOriginToColor("Blue")).toBe(colors.Blue);
        expect(gameOfOriginToColor("Yellow")).toBe(colors.Yellow);
    });
    it("returns an empty string for non-games", () => {
        // @ts-expect-error - Testing with invalid game name
        expect(gameOfOriginToColor("Garbage")).toBe("");
    });
});

describe(getDeepObject.name, () => {
    it("returns an object deeply nested by key", () => {
        const subject = {
            pokemon: {
                abra: {
                    kadabra: {
                        alakazam: true,
                    },
                },
            },
        };
        expect(getDeepObject(subject, "alakazam")).toEqual({ alakazam: true });
    });

    it("returns null if the key does not exist", () => {
        const subject = {
            pokemon: {},
        };
        expect(getDeepObject(subject, "arcanine")).toEqual(null);
    });
});

describe(getEncounterMap.name, () => {
    it("returns a proper list of routes given a game", () => {
        const KantoGen1 = getEncounterMap("Red");
        const KantoGen3 = getEncounterMap("FireRed");
        const JohtoGen4 = getEncounterMap("HeartGold");
        expect(KantoGen3.length).toBeGreaterThan(KantoGen1.length);
        expect(JohtoGen4).toContain("Route 29");
    });
});

describe(getMoveType.name, () => {
    it("matches historical moves regardless of capitalization or surrounding spaces", () => {
        for (const move of ["Bite", "Karate Chop", "Gust", "Sand Attack", "Sand-Attack"]) {
            expect(getMoveType(move, Generation.Gen1)).toBe(Types.Normal);
            expect(getMoveType(move, Generation.Gen2)).not.toBe(Types.Normal);
        }
        for (const move of [" charm ", "SWEET KISS", "Moonlight"]) {
            expect(getMoveType(move, Generation.Gen5)).toBe(Types.Normal);
            expect(getMoveType(move, Generation.Gen6)).toBe(Types.Fairy);
        }
    });

    it("recognizes the original and modern spellings of Thunder Shock", () => {
        expect(getMoveType("ThunderShock", Generation.Gen2)).toBe(Types.Electric);
        expect(getMoveType("Thunder Shock", Generation.Gen6)).toBe(Types.Electric);
    });

    it("colors both spellings of Ancient Power as Rock across generations", () => {
        for (const move of ["AncientPower", "Ancient Power"]) {
            expect(getMoveType(move, Generation.Gen2)).toBe(Types.Rock);
            expect(getMoveType(move, Generation.Gen6)).toBe(Types.Rock);
            expect(getMoveType(move)).toBe(Types.Rock);
        }
    });

    it("preserves a custom move mapping even when its standard type changed", () => {
        const overrides = [{ id: "move", move: "Charm", type: "Electric" }];
        expect(getMoveType("Charm", Generation.Gen2, overrides)).toBe(Types.Electric);
    });

    it("works for moves that exist & do not", () => {
        const moveA = getMoveType("Fire Blast");
        const moveB = getMoveType("Move That Does Not Exist");
        expect(moveA).toBe(Types.Fire);
        expect(moveB).toBe(Types.Normal);
    });

    it("maps Hisui moves to their types", () => {
        const hisuiMoves: Array<[string, Types]> = [
            ["Barb Barrage", Types.Poison],
            ["Bitter Malice", Types.Ghost],
            ["Bleakwind Storm", Types.Flying],
            ["Ceaseless Edge", Types.Dark],
            ["Chloroblast", Types.Grass],
            ["Dire Claw", Types.Poison],
            ["Esper Wing", Types.Psychic],
            ["Headlong Rush", Types.Ground],
            ["Infernal Parade", Types.Ghost],
            ["Lunar Blessing", Types.Psychic],
            ["Mountain Gale", Types.Ice],
            ["Mystical Power", Types.Psychic],
            ["Power Shift", Types.Normal],
            ["Psyshield Bash", Types.Psychic],
            ["Raging Fury", Types.Fire],
            ["Sandsear Storm", Types.Ground],
            ["Shelter", Types.Steel],
            ["Springtide Storm", Types.Fairy],
            ["Stone Axe", Types.Rock],
            ["Take Heart", Types.Psychic],
            ["Triple Arrows", Types.Fighting],
            ["Victory Dance", Types.Fighting],
            ["Wave Crash", Types.Water],
            ["Wildbolt Storm", Types.Electric],
        ];

        hisuiMoves.forEach(([move, type]) => {
            expect(getMoveType(move)).toBe(type);
        });
    });
});

describe(getDisplayNameForTest.name, () => {
    it("returns a formatted string based on class", () => {
        class Component extends React.Component {
            public static displayName = "Component";
            public render() {
                return "Dave";
            }
        }
        expect(getDisplayNameForTest(Component)).toEqual("<Component />");
    });
});

describe(numberToSpecies.name, () => {
    it("returns a number", () => {
        const subject = numberToSpecies(-1);
        const subject2 = numberToSpecies("-1");
        expect(subject).toBe("Bulbasaur");
        expect(subject2).toBe("Bulbasaur");
    });
});

describe(capitalize.name, () => {
    it("returns a capitalized string", () => {
        const subject = capitalize("dog");
        expect(subject).toBe("Dog");
        const subject2 = capitalize("dOG");
        expect(subject2).toBe("DOG");
    });
});

describe(matchNatureToToxtricityForme.name, () => {
    it("returns amped correctly", () => {
        const subject = matchNatureToToxtricityForme(Nature.Adamant);
        expect(subject).toBe("AmpedUp");
    });

    it("returns lowkey correctly", () => {
        const subject = matchNatureToToxtricityForme(Nature.Docile);
        expect(subject).toBe("AmpedUp");
    });

    it("returns lowkey in null case", () => {
        // @ts-expect-error - Testing with undefined nature
        const subject = matchNatureToToxtricityForme(undefined);
        expect(subject).toBe("Lowkey");
    });
});

describe(getAdditionalFormes.name, () => {
    it("includes Hisuian Arcanine", () => {
        expect(getAdditionalFormes("Arcanine")).toEqual(["Hisuian"]);
    });

    it("maps Flabebe line flower colors to icon suffixes", () => {
        expect(getIconFormeSuffix("Yellow")).toBe("-yellow");
        expect(getIconFormeSuffix("Orange")).toBe("-orange");
        expect(getIconFormeSuffix("Blue")).toBe("-blue");
        expect(getIconFormeSuffix("White")).toBe("-white");
    });

    it("returns Gigantamax for Corviknight", () => {
        expect(getAdditionalFormes("Corviknight")).toEqual(["Gigantamax"]);
    });

});

describe("EvolutionTree", () => {
    it("includes Poltchageist evolving into Sinistcha", () => {
        expect(EvolutionTree.Poltchageist).toEqual(["Sinistcha"]);
    });
});

describe.skip(getEvolutionLine.name, () => {
    it("returns proper data for basic line", () => {
        const subject = getEvolutionLine("Bulbasaur");
        expect(subject).toEqual(["Bulbasaur", "Ivysaur", "Venusaur"]);
    });

    it("returns proper data for a split-evo line", () => {
        const subject = getEvolutionLine("Burmy");
        expect(subject).toEqual(["Burmy", "Wormadam", "Mothim"]);
    });

    it("returns proper data for a split-evo line, multiple lines", () => {
        const subject = getEvolutionLine("Oddish");
        expect(subject).toEqual(["Oddish", "Gloom", "Vileplume", "Bellossom"]);
    });

    it("returns proper data for a split-evo line, final evo", () => {
        const subject = getEvolutionLine("Politoed");
        expect(subject).toEqual([
            "Poliwag",
            "Poliwhirl",
            "Poliwrath",
            "Politoed",
        ]);
    });
});

describe("pokeball formatters", () => {
    it("uses official Poké Ball display text", () => {
        expect(normalizePokeballName("Poke Ball")).toBe("Poké Ball");
        expect(normalizePokeballName("Poké Ball")).toBe("Poké Ball");
    });

    it("keeps the Poké Ball icon key ASCII", () => {
        expect(formatBallText("Poké Ball")).toBe("poke");
        expect(formatBallText("Poke Ball")).toBe("poke");
    });
});
