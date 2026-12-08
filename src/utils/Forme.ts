// TODO: Refactor, this Forme enum is used for Icons
export enum Forme {
    // NOTE: Normal is not technically considered a "forme"
    Normal = "Normal",

    A = "a",
    B = "b",
    C = "c",
    D = "d",
    E = "e",
    F = "f",
    G = "g",
    H = "h",
    I = "i",
    J = "j",
    K = "k",
    L = "l",
    M = "m",
    N = "n",
    O = "o",
    P = "p",
    Q = "q",
    R = "r",
    S = "s",
    T = "t",
    U = "u",
    V = "v",
    W = "w",
    X = "x",
    Y = "y",
    Z = "z",
    "!" = "exclamation",
    "?" = "question",

    Mega = "mega",
    "Mega-X" = "mega-x",
    "Mega-Y" = "mega-y",
    "Mega-Z" = "mega-z",

    Alolan = "alola",
    Galarian = "galar",
    Hisuian = "hisui",
    Paldean = "paldea",
    Gigantamax = "gigantamax",

    "Paldean-Blaze" = "paldea-blaze",
    "Paldean-Aqua" = "paldea-aqua",

    GreenPlumage = "green-plumage",
    BluePlumage = "blue-plumage",
    YellowPlumage = "yellow-plumage",
    WhitePlumage = "white-plumage",

    "10%" = "10-percent",
    "50%" = "50-percent",
    Complete = "complete",

    Sunny = "sunny",
    Rainy = "rainy",
    Snowy = "snowy",

    Summer = "summer",
    Spring = "spring",
    Autumn = "autumn",
    Winter = "winter",

    Baile = "baile",
    "Pa'u" = "pa-u",
    "Pom-Pom" = "pom-pom",
    Sensu = "sensu",

    "Dawn Wings" = "dawn-wings",
    "Dusk Mane" = "dusk-mane",
    Ultra = "ultra",

    Plant = "plant",
    Sandy = "sandy",
    Trash = "trash",

    Sky = "sky",

    Origin = "origin",

    Attack = "attack",
    Defense = "defense",
    Speed = "speed",

    "East Sea" = "east",
    "West Sea" = "west",

    Midday = "midday",
    Midnight = "midnight",
    Dusk = "dusk",

    Lowkey = "lowkey",
    AmpedUp = "amped",

    Blue = "blue",
    Orange = "orange",
    White = "white",
    Yellow = "yellow",
    Black = "black",
    Zen = "zen",

    Mow = "mow",
    Wash = "wash",
    Frost = "frost",
    Fan = "fan",
    Heat = "heat",
    Hail = "hail",

    IceRider = "ice-rider",
    ShadowRider = "shadow-rider",

    School = "school",
    Pirouette = "pirouette",
    Resolute = "resolute",

    Therian = "therian",

    Wellspring = "wellspring",
    Heartflame = "heartflame",
    Cornerstone = "cornerstone",

    EternalFlower = "eternal-flower",
    "Single Strike Gigantamax" = "single-strike-gigantamax",
    "Rapid Strike Gigantamax" = "rapid-strike-gigantamax",
}

export type FormeKey = keyof typeof Forme;

export const normalizeFormeKey = (
    forme?: FormeKey | Forme | string,
): FormeKey | undefined => {
    if (forme == null || forme === "") return undefined;

    if (Object.prototype.hasOwnProperty.call(Forme, forme)) {
        return forme as FormeKey;
    }

    return (Object.entries(Forme) as Array<[FormeKey, string]>).find(
        ([, value]) => value === forme,
    )?.[0];
};
