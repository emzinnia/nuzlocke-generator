import {
    getLocationSuggestions,
    listOfLocations,
    locations,
} from "utils/data/listOfLocations";
import { getEncounterMap } from "utils/getters/getEncounterMap";
import { listOfGames } from "utils/data/listOfGames";

describe("location data", () => {
    it("suggests Battle Frontier once, even for runs with a custom entry", () => {
        for (const areas of [listOfLocations, getLocationSuggestions(["Battle Frontier"])]) {
            expect(areas.filter((area) => area === "Battle Frontier")).toHaveLength(1);
        }
    });

    it("only lists Battle Frontier as an encounter in Emerald", () => {
        const games = listOfGames.filter((game) =>
            getEncounterMap(game).includes("Battle Frontier"),
        );
        expect(games).toEqual(["Emerald"]);
    });

    it("uses Sevault Canyon in suggestions and both Sevii Island checklists", () => {
        for (const areas of [
            listOfLocations,
            getEncounterMap("FireRed"),
            getEncounterMap("LeafGreen"),
        ]) {
            expect(areas).toContain("Sevault Canyon");
            expect(areas).not.toContain("Seavault Canyon");
        }
    });

    it("keeps one Sevault Canyon suggestion alongside other custom areas", () => {
        const areas = getLocationSuggestions([
            "Sevault Canyon",
            "Seavault Canyon",
            "Canyon Camp",
        ]);
        expect(areas.filter((name) => /vault canyon/i.test(name))).toEqual(["Sevault Canyon"]);
        expect(areas).toContain("Canyon Camp");
    });

    it("includes requested Sinnoh and Renegade Platinum encounter locations", () => {
        expect(locations.Sinnoh).toEqual(
            expect.arrayContaining([
                "Sandgem Town",
                "Jubilife City",
                "Trainers' School",
                "Floaroma Town",
                "T.G. Eterna Bldg",
                "Pokémon Mansion",
                "Veilstone City",
            ]),
        );
    });

    it("includes requested Scarlet and Violet encounter locations", () => {
        expect(locations.Paldea).toEqual(
            expect.arrayContaining([
                "Poco Path",
                "Socarrat Trail",
                "Alfornada Cavern",
                "Inlet Grotto",
            ]),
        );
    });
});
