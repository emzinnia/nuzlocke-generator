import {
    getLocationSuggestions,
    listOfLocations,
    locations,
} from "utils/data/listOfLocations";
import { getEncounterMap } from "utils/getters/getEncounterMap";

describe("location data", () => {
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
