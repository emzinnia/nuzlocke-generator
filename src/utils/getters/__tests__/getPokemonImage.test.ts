import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Hoisted mocks so they are available inside vi.mock factories (Vitest hoists vi.mock).
const mocks = vi.hoisted(() => {
    return {
        getImages: vi.fn(() => Promise.resolve([] as Array<{ name: string; image: string }>)),
        wrapImageInCORS: vi.fn(async (url: string) => `cors(${url})`),
        speciesToNumber: vi.fn((species: string) => {
            const map: Record<string, number> = {
                Ditto: 132,
                Pikachu: 25,
                Bulbasaur: 1,
                Growlithe: 58,
                Sneasel: 215,
                Basculin: 550,
                Decidueye: 724,
                Chikorita: 152,
                Treecko: 252,
                Torchic: 255,
                Shaymin: 492,
                Turtwig: 387,
                Unfezant: 521,
                Gyarados: 130,
                Dugtrio: 51,
                Obstagoon: 862,
                Slowpoke: 79,
                Indeedee: 876,
                Kleavor: 900,
                Basculegion: 902,
                "Mime Jr.": 439,
                "Mr. Mime": 122,
            };
            return map[species] ?? 0;
        }),
        getForme: vi.fn((forme?: string) => (forme ? `-${forme}` : "")),
        addForme: vi.fn((species: string, forme?: string) => {
            if (!species || forme === "Normal") {
                return species;
            }

            return `${species}${forme ? `-${forme}` : ""}`;
        }),
        normalizeSpeciesName: vi.fn((species: string) =>
            species
                .trim()
                .toLowerCase()
                .replace(/\s+/g, "-")
                .replace(/\./g, "")
                .replace(/'/g, ""),
        ),
        capitalize: vi.fn((s: string) => s),
    };
});

vi.mock("components", () => ({
    // Runtime placeholder: this import is only used for typing in many places,
    // but the file imports it as a value.
    GenderElementProps: {},
}));

vi.mock("models", () => ({
    // Runtime placeholders for value imports that are used as types.
    Editor: {},
    Pokemon: {},
}));

vi.mock("components/Common/Shared/ImagesDrawer", () => ({
    getImages: mocks.getImages,
}));

vi.mock("utils", () => ({
    // Runtime placeholders and shared helpers used by getPokemonImage.
    Forme: {
        Normal: "normal",
        Alolan: "alolan",
        Galarian: "galarian",
    },
    significantGenderDifferenceList: ["Frillish", "Jellicent", "Unfezant"],
    speciesToNumber: mocks.speciesToNumber,
    getForme: mocks.getForme,
    addForme: mocks.addForme,
    wrapImageInCORS: mocks.wrapImageInCORS,
    normalizeSpeciesName: mocks.normalizeSpeciesName,
    capitalize: mocks.capitalize,
}));

import { getPokemonImage, stripURLCSS } from "../getPokemonImage";
import type { GetPokemonImage } from "../getPokemonImage";

type ImageStyle = NonNullable<GetPokemonImage["style"]>;
type ImageGame = NonNullable<GetPokemonImage["name"]>;
type ImageForme = NonNullable<GetPokemonImage["forme"]>;
type ImageGender = NonNullable<GetPokemonImage["gender"]>;
type ImageEditor = NonNullable<GetPokemonImage["editor"]>;

const imageStyle = (style: Partial<ImageStyle>): ImageStyle =>
    style as ImageStyle;
const imageGame = (name: ImageGame): ImageGame => name;
const imageForme = (forme: ImageForme): ImageForme => forme;
const imageGender = (gender: ImageGender): ImageGender => gender;
const imageEditor = (editor: Partial<ImageEditor>): ImageEditor =>
    editor as ImageEditor;

describe("@src/utils/getters/getPokemonImage.ts", () => {
    let consoleLogSpy: ReturnType<typeof vi.spyOn> | undefined;

    beforeEach(() => {
        vi.stubEnv("VITE_STATIC_ASSETS_BASE_URL", "");
        vi.stubEnv("VITE_ASSET_BASE_URL", "");

        // Some utility imports still log feature flags; silence for deterministic tests.
        consoleLogSpy = vi.spyOn(console, "log").mockImplementation(() => {});

        mocks.getImages.mockReset();
        mocks.wrapImageInCORS.mockClear();
        mocks.speciesToNumber.mockClear();
        mocks.getForme.mockClear();
        mocks.addForme.mockClear();
        mocks.normalizeSpeciesName.mockClear();
        mocks.capitalize.mockClear();
    });

    afterEach(() => {
        vi.unstubAllEnvs();
        consoleLogSpy?.mockRestore();
    });

    describe("customImage handling", () => {
        it("returns a stored image when customImage matches an image drawer entry", async () => {
            mocks.getImages.mockResolvedValueOnce([
                { name: "my-image", image: "data:image/png;base64,abc" },
            ]);

            const result = await getPokemonImage({
                customImage: "my-image",
                species: "Pikachu",
            });

            expect(result).toBe("url(data:image/png;base64,abc)");
            expect(mocks.wrapImageInCORS).not.toHaveBeenCalled();
        });

        it("wraps remote URLs (http*) with CORS helper", async () => {
            mocks.getImages.mockResolvedValueOnce([]);

            const result = await getPokemonImage({
                customImage: "http://example.com/image.png",
                species: "Pikachu",
            });

            expect(mocks.wrapImageInCORS).toHaveBeenCalledWith(
                "http://example.com/image.png",
            );
            expect(result).toBe("cors(http://example.com/image.png)");
        });

        it("returns raw url(...) for non-http custom images", async () => {
            mocks.getImages.mockResolvedValueOnce([]);

            const result = await getPokemonImage({
                customImage: "img/custom.png",
                species: "Pikachu",
            });

            expect(result).toBe("url(img/custom.png)");
            expect(mocks.wrapImageInCORS).not.toHaveBeenCalled();
        });
    });

    it("returns temtem sprites when temtemMode is enabled", async () => {
        const result = await getPokemonImage({
            editor: imageEditor({ temtemMode: true }),
            species: "  Platypet  ",
        });

        expect(result).toBe("url(img/temtem/Platypet.png)");
    });

    it("returns egg image when egg is true", async () => {
        const result = await getPokemonImage({
            egg: true,
            species: "Pikachu",
        });

        expect(result).toBe("url(img/egg.jpg)");
    });

    describe("spritesMode (remote sprite URLs)", () => {
        it("builds serebii non-shiny sprite URL for BW-era games and wraps it", async () => {
            const result = await getPokemonImage({
                species: "Pikachu",
                forme: imageForme("Alolan"),
                name: imageGame("Black"),
                style: imageStyle({ spritesMode: true }),
                shiny: false,
            });

            const expectedUrl =
                "https://www.serebii.net/blackwhite/pokemon/025-Alolan.png";
            expect(mocks.wrapImageInCORS).toHaveBeenCalledWith(expectedUrl);
            expect(result).toBe(`cors(${expectedUrl})`);
        });

        it("builds serebii shiny sprite URL for BW-era games and wraps it", async () => {
            const result = await getPokemonImage({
                species: "Pikachu",
                name: imageGame("Black"),
                style: imageStyle({ spritesMode: true }),
                shiny: true,
            });

            const expectedUrl = "https://www.serebii.net/Shiny/BW/025.png";
            expect(mocks.wrapImageInCORS).toHaveBeenCalledWith(expectedUrl);
            expect(result).toBe(`cors(${expectedUrl})`);
        });

        it("builds PokeAPI sprite URLs for generation one games and wraps them", async () => {
            const red = await getPokemonImage({
                species: "Pikachu",
                name: imageGame("Red"),
                style: imageStyle({ spritesMode: true }),
            });
            const yellow = await getPokemonImage({
                species: "Pikachu",
                name: imageGame("Yellow"),
                style: imageStyle({ spritesMode: true }),
            });

            expect(red).toBe(
                "cors(https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-i/red-blue/transparent/25.png)",
            );
            expect(yellow).toBe(
                "cors(https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-i/yellow/transparent/25.png)",
            );
        });

        it("builds Scarlet/Violet sprite URLs and wraps them", async () => {
            const nonShiny = await getPokemonImage({
                species: "Pikachu",
                name: imageGame("Scarlet"),
                style: imageStyle({ spritesMode: true }),
                shiny: false,
            });
            const shiny = await getPokemonImage({
                species: "Pikachu",
                name: imageGame("Violet"),
                style: imageStyle({ spritesMode: true }),
                shiny: true,
            });

            expect(nonShiny).toBe(
                "cors(https://serebii.net/scarletviolet/pokemon/new/025.png)",
            );
            expect(shiny).toBe(
                "cors(https://serebii.net/Shiny/SV/new/025.png)",
            );
        });

        it("uses PokemonDB Emerald sprite assets for Ruby/Sapphire/Emerald sprite mode", async () => {
            const normal = await getPokemonImage({
                species: "Treecko",
                name: imageGame("Ruby"),
                style: imageStyle({ spritesMode: true }),
                shiny: false,
            });
            const shiny = await getPokemonImage({
                species: "Treecko",
                name: imageGame("Emerald"),
                style: imageStyle({ spritesMode: true }),
                shiny: true,
            });

            expect(normal).toBe(
                "cors(https://img.pokemondb.net/sprites/emerald/normal/treecko.png)",
            );
            expect(shiny).toBe(
                "cors(https://img.pokemondb.net/sprites/emerald/shiny/treecko.png)",
            );
        });

        it("builds DP/HGSS sprite URLs and wraps them", async () => {
            mocks.getForme.mockReturnValueOnce("").mockReturnValueOnce("");

            const nonShiny = await getPokemonImage({
                species: "Pikachu",
                name: imageGame("Diamond"),
                style: imageStyle({ spritesMode: true }),
                shiny: false,
            });
            const shiny = await getPokemonImage({
                species: "Pikachu",
                name: imageGame("HeartGold"),
                style: imageStyle({ spritesMode: true }),
                shiny: true,
            });

            expect(nonShiny).toBe(
                "cors(https://www.serebii.net/pokearth/sprites/dp/025.png)",
            );
            expect(shiny).toBe("cors(https://www.serebii.net/Shiny/DP/025.png)");
        });

        it("includes the East Sea Shellos forme in DP/HGSS sprite URLs", async () => {
            mocks.speciesToNumber
                .mockReturnValueOnce(422)
                .mockReturnValueOnce(422)
                .mockReturnValueOnce(422)
                .mockReturnValueOnce(422);
            mocks.getForme.mockReturnValueOnce("-e").mockReturnValueOnce("-e");

            const nonShiny = await getPokemonImage({
                species: "Shellos",
                name: imageGame("SoulSilver"),
                style: imageStyle({ spritesMode: true }),
                forme: imageForme("East Sea"),
                shiny: false,
            });
            const shiny = await getPokemonImage({
                species: "Shellos",
                name: imageGame("Pearl"),
                style: imageStyle({ spritesMode: true }),
                forme: imageForme("East Sea"),
                shiny: true,
            });

            expect(nonShiny).toBe(
                "cors(https://www.serebii.net/pokearth/sprites/dp/422-e.png)",
            );
            expect(shiny).toBe(
                "cors(https://www.serebii.net/Shiny/DP/422-e.png)",
            );
        });

        it("builds FRLG sprite URLs via pokemondb and wraps them", async () => {
            const nonShiny = await getPokemonImage({
                species: "Pikachu",
                name: imageGame("FireRed"),
                style: imageStyle({ spritesMode: true }),
                shiny: false,
            });
            const shiny = await getPokemonImage({
                species: "Pikachu",
                name: imageGame("LeafGreen"),
                style: imageStyle({ spritesMode: true }),
                shiny: true,
            });

            expect(mocks.normalizeSpeciesName).toHaveBeenCalledWith("Pikachu");
            expect(nonShiny).toBe(
                "cors(https://img.pokemondb.net/sprites/firered-leafgreen/normal/pikachu.png)",
            );
            expect(shiny).toBe(
                "cors(https://img.pokemondb.net/sprites/firered-leafgreen/shiny/pikachu.png)",
            );
        });

        it("uses Emerald sprite assets for Gen 2 and Gen 3 Pokemon in FRLG sprite mode", async () => {
            const gen2 = await getPokemonImage({
                species: "Chikorita",
                name: imageGame("FireRed"),
                style: imageStyle({ spritesMode: true }),
                shiny: false,
            });
            const gen3 = await getPokemonImage({
                species: "Torchic",
                name: imageGame("LeafGreen"),
                style: imageStyle({ spritesMode: true }),
                shiny: true,
            });

            expect(gen2).toBe(
                "cors(https://img.pokemondb.net/sprites/emerald/normal/chikorita.png)",
            );
            expect(gen3).toBe(
                "cors(https://img.pokemondb.net/sprites/emerald/shiny/torchic.png)",
            );
        });

        it("builds Sword/Shield sprite URLs and wraps them", async () => {
            const nonShiny = await getPokemonImage({
                species: "Pikachu",
                forme: imageForme("Alolan"),
                name: imageGame("Sword"),
                style: imageStyle({ spritesMode: true }),
                shiny: false,
            });
            const shiny = await getPokemonImage({
                species: "Pikachu",
                name: imageGame("Shield"),
                style: imageStyle({ spritesMode: true }),
                shiny: true,
            });

            expect(nonShiny).toBe(
                "cors(https://www.serebii.net/swordshield/pokemon/025-Alolan.png)",
            );
            expect(shiny).toBe(
                "cors(https://www.serebii.net/Shiny/SWSH/025.png)",
            );
        });

        it("uses the SWSH sprite table for BDSP and Legends: Arceus sprite mode", async () => {
            const bdsp = await getPokemonImage({
                species: "Turtwig",
                name: imageGame("Shining Pearl"),
                style: imageStyle({ spritesMode: true }),
                shiny: false,
            });
            const legendsArceus = await getPokemonImage({
                species: "Kleavor",
                name: imageGame("Legends: Arceus"),
                style: imageStyle({ spritesMode: true }),
                shiny: true,
            });

            expect(bdsp).toBe(
                "cors(https://www.serebii.net/swordshield/pokemon/387.png)",
            );
            expect(legendsArceus).toBe(
                "cors(https://www.serebii.net/Shiny/SWSH/900.png)",
            );
        });

        it("keeps forme suffixes when building shiny Sword/Shield sprite URLs", async () => {
            const result = await getPokemonImage({
                species: "Slowpoke",
                forme: imageForme("Galarian"),
                name: imageGame("Sword"),
                style: imageStyle({ spritesMode: true }),
                shiny: true,
            });

            expect(result).toBe(
                "cors(https://www.serebii.net/Shiny/SWSH/079-Galarian.png)",
            );
        });

        it("omits the Galarian suffix for Obstagoon Sword/Shield sprites", async () => {
            const nonShiny = await getPokemonImage({
                species: "Obstagoon",
                forme: imageForme("Galarian"),
                name: imageGame("Sword"),
                style: imageStyle({ spritesMode: true }),
                shiny: false,
            });
            const shiny = await getPokemonImage({
                species: "Obstagoon",
                forme: imageForme("Galarian"),
                name: imageGame("Shield"),
                style: imageStyle({ spritesMode: true }),
                shiny: true,
            });

            expect(nonShiny).toBe(
                "cors(https://www.serebii.net/swordshield/pokemon/862.png)",
            );
            expect(shiny).toBe(
                "cors(https://www.serebii.net/Shiny/SWSH/862.png)",
            );
        });

        it("uses SWSH shiny assets for shiny Pokemon in Sword sprite mode", async () => {
            const result = await getPokemonImage({
                species: "Shaymin",
                name: imageGame("Sword"),
                style: imageStyle({ spritesMode: true }),
                shiny: true,
            });

            expect(result).toBe(
                "cors(https://www.serebii.net/Shiny/SWSH/492.png)",
            );
        });

        it("builds female Indeedee Sword/Shield sprite URLs", async () => {
            const nonShiny = await getPokemonImage({
                species: "Indeedee",
                gender: imageGender("Female"),
                name: imageGame("Sword"),
                style: imageStyle({ spritesMode: true }),
                shiny: false,
            });
            const shiny = await getPokemonImage({
                species: "Indeedee",
                gender: imageGender("f"),
                name: imageGame("Shield"),
                style: imageStyle({ spritesMode: true }),
                shiny: true,
            });

            expect(nonShiny).toBe(
                "cors(https://www.serebii.net/swordshield/pokemon/876-f.png)",
            );
            expect(shiny).toBe(
                "cors(https://www.serebii.net/Shiny/SWSH/876-f.png)",
            );
        });

        it("uses Pokéarth sprites for Green, Gold and Silver", async () => {
            const cases = [
                ["Green", "green"],
                ["Gold", "gold"],
                ["Silver", "silver"],
            ] as const;

            for (const [game, dir] of cases) {
                const result = await getPokemonImage({
                    species: "Pikachu",
                    name: imageGame(game),
                    style: imageStyle({ spritesMode: true }),
                    shiny: false,
                });

                expect(result).toBe(
                    `cors(https://www.serebii.net/pokearth/sprites/${dir}/025.png)`,
                );
            }
        });

        it("keeps Crystal on the working crystal/pokemon path", async () => {
            const result = await getPokemonImage({
                species: "Pikachu",
                name: imageGame("Crystal"),
                style: imageStyle({ spritesMode: true }),
                shiny: false,
            });

            expect(result).toBe(
                "cors(https://www.serebii.net/crystal/pokemon/025.png)",
            );
        });

        it("keeps Gold shiny sprites on the Shiny/Gold path", async () => {
            const result = await getPokemonImage({
                species: "Pikachu",
                name: imageGame("Gold"),
                style: imageStyle({ spritesMode: true }),
                shiny: true,
            });

            expect(result).toBe("cors(https://www.serebii.net/Shiny/Gold/025.png)");
        });

        it("builds Let's Go sprite URLs instead of the missing sm path", async () => {
            const nonShiny = await getPokemonImage({
                species: "Pikachu",
                name: imageGame("Let's Go Pikachu"),
                style: imageStyle({ spritesMode: true }),
                shiny: false,
            });
            const shiny = await getPokemonImage({
                species: "Pikachu",
                name: imageGame("Let's Go Eevee"),
                style: imageStyle({ spritesMode: true }),
                shiny: true,
            });

            const shinyBulbasaur = await getPokemonImage({
                species: "Bulbasaur",
                name: imageGame("Let's Go Eevee"),
                style: imageStyle({ spritesMode: true }),
                shiny: true,
            });

            expect(nonShiny).toBe(
                "cors(https://www.serebii.net/letsgopikachueevee/pokemon/025.png)",
            );
            // Shiny/LetsGo/025.png exists, but 001.png and most of the dex do not.
            expect(shiny).toBe("cors(https://www.serebii.net/Shiny/SM/025.png)");
            expect(shinyBulbasaur).toBe(
                "cors(https://www.serebii.net/Shiny/SM/001.png)",
            );
        });

        it("builds Legends: Arceus sprite URLs instead of the missing sm path", async () => {
            const result = await getPokemonImage({
                species: "Pikachu",
                name: imageGame("Legends: Arceus"),
                style: imageStyle({ spritesMode: true }),
                shiny: false,
            });

            expect(result).toBe(
                "cors(https://www.serebii.net/legendsarceus/pokemon/025.png)",
            );
        });

        it("uses the Hisui forme suffix when the plain legendsarceus file 404s", async () => {
            const decidueye = await getPokemonImage({
                species: "Decidueye",
                name: imageGame("Legends: Arceus"),
                style: imageStyle({ spritesMode: true }),
                shiny: false,
            });
            const growlithe = await getPokemonImage({
                species: "Growlithe",
                name: imageGame("Legends: Arceus"),
                style: imageStyle({ spritesMode: true }),
                forme: imageForme("Hisuian"),
                shiny: false,
            });
            const basculin = await getPokemonImage({
                species: "Basculin",
                name: imageGame("Legends: Arceus"),
                style: imageStyle({ spritesMode: true }),
                shiny: false,
            });

            expect(decidueye).toBe(
                "cors(https://www.serebii.net/legendsarceus/pokemon/724-h.png)",
            );
            expect(growlithe).toBe(
                "cors(https://www.serebii.net/legendsarceus/pokemon/058-h.png)",
            );
            expect(basculin).toBe(
                "cors(https://www.serebii.net/legendsarceus/pokemon/550-w.png)",
            );
        });

        it("keeps Johtonian Sneasel on 215.png and Hisuian Sneasel on 215-h.png", async () => {
            const normalSneasel = await getPokemonImage({
                species: "Sneasel",
                name: imageGame("Legends: Arceus"),
                style: imageStyle({ spritesMode: true }),
                forme: imageForme("Normal"),
                shiny: false,
            });
            const hisuian = await getPokemonImage({
                species: "Sneasel",
                name: imageGame("Legends: Arceus"),
                style: imageStyle({ spritesMode: true }),
                forme: "hisui" as GetPokemonImage["forme"],
                shiny: false,
            });

            expect(normalSneasel).toBe(
                "cors(https://www.serebii.net/legendsarceus/pokemon/215.png)",
            );
            expect(hisuian).toBe(
                "cors(https://www.serebii.net/legendsarceus/pokemon/215-h.png)",
            );
        });
    });

    describe("teamImages modes (local assets)", () => {
        it("prefixes local team image assets when external asset storage is configured", async () => {
            vi.stubEnv(
                "VITE_STATIC_ASSETS_BASE_URL",
                "https://assets.example.com/nuzlocke",
            );

            const result = await getPokemonImage({
                species: "Pikachu",
            });

            expect(result).toBe(
                "url(https://assets.example.com/nuzlocke/img/pikachu.jpg)",
            );
        });

        it("returns sugimori female folder for known gender-dimorphic species", async () => {
            const result = await getPokemonImage({
                species: "Unfezant",
                forme: imageForme("Galarian"),
                gender: imageGender("Female"),
                style: imageStyle({ teamImages: "sugimori" }),
            });

            expect(result).toBe("url(img/sugimori/female/521-galar.png)");
        });

        it("returns sugimori base folder for other species", async () => {
            const result = await getPokemonImage({
                species: "Pikachu",
                forme: imageForme("Galarian"),
                style: imageStyle({ teamImages: "sugimori" }),
            });

            expect(result).toBe("url(img/sugimori/25-galar.png)");
        });

        it("returns dream world SVGs (falls back to 1 when no number)", async () => {
            const result = await getPokemonImage({
                species: "DoesNotExist",
                style: imageStyle({ teamImages: "dream world" }),
            });

            expect(result).toBe("url(img/dw/1.svg)");
        });

        it("returns shuffle assets with Mime Jr. special-cased", async () => {
            const result = await getPokemonImage({
                species: "Mime Jr.",
                style: imageStyle({ teamImages: "shuffle" }),
            });

            expect(result).toBe("url(img/shuffle/mime-jr.png)");
        });

        it("returns shuffle assets with Mr. Mime special-cased", async () => {
            const result = await getPokemonImage({
                species: "Mr. Mime",
                style: imageStyle({ teamImages: "shuffle" }),
            });

            expect(result).toBe("url(img/shuffle/mr-mime.png)");
        });

        it("returns the Galarian Darumaka Sugimori override", async () => {
            const result = await getPokemonImage({
                species: "Darumaka",
                forme: imageForme("Galarian"),
                style: imageStyle({ teamImages: "sugimori" }),
            });

            expect(result).toBe("url(img/sugimori/554-galar.jpg)");
        });

        it("returns tcg assets, adding -f when a female asset exists", async () => {
            const result = await getPokemonImage({
                species: "Unfezant",
                gender: imageGender("Female"),
                style: imageStyle({ teamImages: "tcg" }),
            });

            expect(result).toBe("url(img/tcg/unfezant-f.jpg)");
        });

        it("returns base tcg assets for female Frillish and Jellicent", async () => {
            const frillish = await getPokemonImage({
                species: "Frillish",
                gender: imageGender("Female"),
                style: imageStyle({ teamImages: "tcg" }),
            });
            const jellicent = await getPokemonImage({
                species: "Jellicent",
                gender: imageGender("Female"),
                style: imageStyle({ teamImages: "tcg" }),
            });

            expect(frillish).toBe("url(img/tcg/frillish.jpg)");
            expect(jellicent).toBe("url(img/tcg/jellicent.jpg)");
        });

        it("keeps base Giratina on the Altered Forme TCG asset", async () => {
            const result = await getPokemonImage({
                species: "Giratina",
                style: imageStyle({ teamImages: "tcg" }),
            });

            expect(result).toBe("url(img/tcg/giratina.jpg)");
        });

        it("keeps Normal Giratina on the Altered Forme TCG asset", async () => {
            const result = await getPokemonImage({
                species: "Giratina",
                forme: imageForme("Normal"),
                style: imageStyle({ teamImages: "tcg" }),
            });

            expect(result).toBe("url(img/tcg/giratina.jpg)");
        });

        it("keeps Origin Giratina on the Origin Forme TCG asset", async () => {
            const result = await getPokemonImage({
                species: "Giratina",
                forme: imageForme("Origin"),
                style: imageStyle({ teamImages: "tcg" }),
            });

            expect(result).toBe("url(img/tcg/giratina-origin.jpg)");
        });
    });

    describe("stopgaps / edge cases", () => {
        it("uses explicit stopgap for shiny Alolan Dugtrio", async () => {
            const result = await getPokemonImage({
                species: "Dugtrio",
                forme: imageForme("Alolan"),
                shiny: true,
            });
            expect(result).toBe("url(img/alolan-dugtrio-shiny.jpg)");
        });

        it("uses explicit stopgap for shiny Gyarados", async () => {
            const result = await getPokemonImage({
                species: "Gyarados",
                shiny: true,
            });
            expect(result).toBe("url(img/gyarados-shiny.jpg)");
        });

        it("uses explicit stopgap for Indeedee male", async () => {
            const result = await getPokemonImage({
                species: "Indeedee",
                gender: imageGender("Male"),
            });
            expect(result).toBe("url(img/indeedee-m.jpg)");
        });

        it("uses explicit stopgap for Basculegion female", async () => {
            const result = await getPokemonImage({
                species: "Basculegion",
                gender: imageGender("Female"),
            });
            expect(result).toBe("url(img/basculegion-f.jpg)");
        });
    });

    describe("default local jpg fallback", () => {
        it("uses missingno when species is empty/undefined", async () => {
            const result = await getPokemonImage({});
            expect(result).toBe("url(img/missingno.jpg)");
        });

        it("normalizes species into img/<name>.jpg with forme applied via addForme", async () => {
            const result = await getPokemonImage({
                species: "Mr. Mime",
                forme: imageForme("Galarian"),
            });

            expect(mocks.addForme).not.toHaveBeenCalled();
            expect(result).toBe("url(img/galarian-mr.mime.jpg)");
        });
    });

    describe("stripURLCSS", () => {
        it("strips url(...) wrapper", () => {
            expect(stripURLCSS("url(img/pikachu.jpg)")).toBe("img/pikachu.jpg");
        });
    });
});
