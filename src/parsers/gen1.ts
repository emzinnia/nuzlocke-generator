import * as fs from "fs";
import {
    splitUp,
    GEN_1_POKEMON_MAP,
    GEN_1_CHARACTER_MAP,
    MOVES_ARRAY,
} from "./utils";
import { Buffer } from "buffer";
import { ParserOptions } from "./utils/parserOptions";
import { v4 as uuid } from "uuid";

const OFFSETS = {
    PLAYER_NAME: 0x2598,
    POKEDEX_OWNED: 0x25a3,
    POKEDEX_SEEN: 0x25b6,
    ITEM_BAG: 0x25c9,
    MONEY: 0x25f3,
    RIVAL_NAME: 0x25f6,
    OPTIONS: 0x2601,
    BADGES: 0x2602,
    PLAYER_ID: 0x2605,
    PIKACHU_FRIENDSHIP: 0x271c,
    ITEM_PC: 0x27e6,
    CURRENT_POKEMON_BOX_NUM: 0x284c,
    CURRENT_BOX: 0x30c0,
    CASINO_COINS: 0x2850,
    TIME_PLAYED: 0x2ced,
    POKEMON_PARTY: 0x2f2c,
    CURRENT_POKEMON_BOX: 0x30c0,
    CHECKSUM: 0x3523,
    POKEMON_PC_FIRST_HALF: 0x4000,
    POKEMON_PC_SECOND_HALF: 0x6000,
};

const BOX_OFFSETS = [
    0x4000, 0x4462, 0x48c4, 0x4d26, 0x5188, 0x55ea, 0x6000, 0x6462, 0x68c4,
    0x6d26, 0x7188, 0x75ea,
];
const PARTY_CAPACITY = 6;
const PARTY_POKEMON_SIZE = 44;
const BOX_CAPACITY = 20;
const BOX_POKEMON_SIZE = 33;
const POKEMON_NAME_SIZE = 11;

/** Gen 1 badge flags are LSB-first: bit 0 = Boulder … bit 7 = Earth. */
const GEN1_BADGES = [
    { name: "Boulder Badge", image: "boulder-badge" },
    { name: "Cascade Badge", image: "cascade-badge" },
    { name: "Thunder Badge", image: "thunder-badge" },
    { name: "Rainbow Badge", image: "rainbow-badge" },
    { name: "Soul Badge", image: "soul-badge" },
    { name: "Marsh Badge", image: "marsh-badge" },
    { name: "Volcano Badge", image: "volcano-badge" },
    { name: "Earth Badge", image: "earth-badge" },
] as const;

/**
 * Decode the Gen 1 obtained-badges bitfield.
 * Must use bit tests (not an unpadded binary string): `2.toString(2)` is `"10"`,
 * which previously mapped Cascade-only saves to Boulder.
 */
export const parseGen1Badges = (badgesByte: number) =>
    GEN1_BADGES.filter((_, index) => (badgesByte & (1 << index)) !== 0).map(
        (badge) => ({ ...badge }),
    );


const checksum = (data: Uint8Array) => {
    let checksumN = 255;
    for (let i = 0x2598; i < OFFSETS.CHECKSUM; ++i) {
        checksumN -= data[i];
    }
    return checksumN;
};

const TYPE = {
    0x00: "Normal",
    0x01: "Fighting",
    0x02: "Flying",
    0x03: "Poison",
    0x04: "Ground",
    0x05: "Rock",
    0x07: "Bug",
    0x08: "Ghost",
    0x14: "Fire",
    0x15: "Water",
    0x16: "Grass",
    0x17: "Electric",
    0x18: "Psychic",
    0x19: "Ice",
    0x1a: "Dragon",
};

interface ParsedGen1Pokemon {
    species: string;
    level: number;
    type1: string;
    type2: string;
    moves: string[];
    id: string;
    extraData?: object;
}

interface PartyPokemon {
    count: number;
    species: number[];
    nicknames: number[][];
}

const convertWithCharMap = (buf: Buffer, nickname = false) => {
    const str: string[] = [];
    // tslint:disable-next-line:prefer-for-of
    for (let i = 0; i < buf.length; i++) {
        // tslint:disable-next-line:triple-equals
        if (buf[i] === 0xff || (nickname && buf[i] === 0x50)) break;
        str.push(GEN_1_CHARACTER_MAP[buf[i]] || "");
    }
    return str.join("");
};

const getSpeciesList = (buf: Buffer) => {
    const str: string[] = [];
    // tslint:disable-next-line:prefer-for-of
    for (let i = 0; i < buf.length; i++) {
        if (buf[i] === 0xff) {
            break;
        } else {
            str.push(GEN_1_POKEMON_MAP[buf[i]] || "MISSINGNO");
        }
    }
    return str;
};

const parsePartyPokemon = (buf: Buffer, boxed = false) => {
    const pokemon = Buffer.from(buf);
    const species = GEN_1_POKEMON_MAP[pokemon[0x00]];
    const level = pokemon[boxed ? 0x03 : 0x21];
    const type1 = TYPE[pokemon[0x05]];
    const type2 = TYPE[pokemon[0x06]];
    const moves = [
        MOVES_ARRAY[pokemon[0x08]],
        MOVES_ARRAY[pokemon[0x09]],
        MOVES_ARRAY[pokemon[0x0a]],
        MOVES_ARRAY[pokemon[0x0b]],
    ];
    const extraData = boxed
        ? undefined
        : {
              currentHp: Buffer.from(pokemon.slice(0x01, 0x01 + 2)).readInt16BE(
                  0,
              ),
              maxHp: Buffer.from(pokemon.slice(0x22, 0x22 + 2)).readInt16BE(0),
              attack: Buffer.from(pokemon.slice(0x24, 0x24 + 2)).readInt16BE(0),
              defense: Buffer.from(pokemon.slice(0x26, 0x26 + 2)).readInt16BE(
                  0,
              ),
              speed: Buffer.from(pokemon.slice(0x28, 0x28 + 2)).readInt16BE(0),
              special: Buffer.from(pokemon.slice(0x2a, 0x2a + 2)).readInt16BE(
                  0,
              ),
          };
    if (extraData) console.log(extraData);
    // const evs = pokemon.slice(0x11, 0x11 + 10);
    let ivString = "";
    const ivs = pokemon.slice(0x1b, 0x1b + 2);
    for (const iv of ivs) {
        ivString += iv.toString();
    }
    const id = ivString;

    return {
        species,
        level,
        type1,
        type2,
        moves,
        id,
        extraData,
    };
};

const getPokemonListForParty = (
    buf: Buffer,
    entries: number = PARTY_CAPACITY,
) => {
    if (entries <= 0) return [];
    const party = splitUp(
        Buffer.from(buf).slice(0, entries * PARTY_POKEMON_SIZE),
        entries,
    );
    const pokes = party.map((box) => parsePartyPokemon(box));
    return pokes;
};

const getPokemonListForBox = (buf: Buffer, entries: number = BOX_CAPACITY) => {
    if (entries <= 0) return [];
    const box = splitUp(
        Buffer.from(buf).slice(0, entries * BOX_POKEMON_SIZE),
        entries,
    );

    const pokes = box.map((box) => parsePartyPokemon(box, true));

    return pokes;
};

const getPokemonNames = (buf: Buffer, entries: number = PARTY_CAPACITY) => {
    if (entries <= 0) return [];
    const pokes = splitUp(Buffer.from(buf), entries);
    const names = pokes.map((poke) => convertWithCharMap(poke, true));
    return names;
};

export interface Gen1PokemonObject {
    entriesUsed: number;
    speciesList: string[];
    pokemonList: ParsedGen1Pokemon[];
    pokemonNames: string[];
}

const removeLastEntries = (entries: number, arr: unknown[]) => {
    // tslint:disable
    const a = arr;
    const l = arr.length;
    while (entries) {
        delete a[entries];
        entries++;
    }
};

const parsePokemonParty = (buf: Buffer) => {
    const party = Buffer.from(buf);
    const entriesUsed = Math.min(party[0x0000], PARTY_CAPACITY);
    const rawSpeciesList = party.slice(0x0001, 0x0007);
    const speciesList = getSpeciesList(rawSpeciesList);
    const pokemonList = getPokemonListForParty(
        party.slice(0x0008, 0x0008 + PARTY_CAPACITY * PARTY_POKEMON_SIZE),
        entriesUsed,
    );
    const OTNames = party.slice(0x0110, 0x0110 + 66);
    const pokemonNames = getPokemonNames(
        party.slice(0x0152, 0x152 + entriesUsed * POKEMON_NAME_SIZE),
        entriesUsed,
    );

    return {
        entriesUsed,
        speciesList,
        pokemonList,
        // OTNames,
        pokemonNames,
    };
};

const parseBoxedPokemon = (buf: Buffer): Gen1PokemonObject => {
    const box = Buffer.from(buf);
    // Erased SRAM uses 0xff for the count. It has no occupied records.
    const entriesUsed = box[0] <= BOX_CAPACITY ? box[0] : 0;
    const rawSpeciesList = box.slice(0x0001, 0x0001 + 21);
    const speciesList = getSpeciesList(rawSpeciesList);
    const pokemonList = getPokemonListForBox(
        box.slice(0x0016, 0x0016 + BOX_CAPACITY * BOX_POKEMON_SIZE),
        entriesUsed,
    );
    const OTNames = box.slice(0x02aa, 0x02aa + 220);
    const pokemonNames = getPokemonNames(
        box.slice(0x0386, 0x0386 + entriesUsed * POKEMON_NAME_SIZE),
        entriesUsed,
    );

    return {
        entriesUsed,
        speciesList,
        pokemonList,
        // OTNames,
        pokemonNames,
    };
};

const getUniqueSavePokemonId = (
    baseId: string,
    idTracker: Map<string, number>,
) => {
    const id = `${baseId}-sav`;
    const currentCount = idTracker.get(id) || 0;
    idTracker.set(id, currentCount + 1);

    return currentCount > 0 ? `${id}-${currentCount}` : id;
};

export const transformPokemon = (
    pokemonObject: Gen1PokemonObject,
    status: string,
    // 1-based box ordinal: party defaults to 1; PC boxes pass boxIndex+1.
    boxIndex = 1,
    idTracker = new Map<string, number>(),
) => {
    return pokemonObject.pokemonList
        .map((poke, index) => {
            return {
                // Linear positions keep entries unique across boxes. The old
                // (index+1)*boxIndex formula collided heavily (e.g. box0 slot1
                // and box1 slot0 both became position 2).
                position: (boxIndex - 1) * BOX_CAPACITY + (index + 1),
                species: poke.species,
                status: status,
                level: poke.level,
                types: [poke.type1, poke.type2],
                moves: poke.moves,
                nickname: pokemonObject.pokemonNames[index],
                id: getUniqueSavePokemonId(poke.id, idTracker),
                extraData: poke.extraData,
            };
        })
        .filter((poke) => poke.species);
};

export const parseGen1Save = async (file: Buffer, options: ParserOptions) => {
    const yellow = file[OFFSETS.PIKACHU_FRIENDSHIP] > 0;
    const trainerName = convertWithCharMap(
        file.slice(OFFSETS.PLAYER_NAME, OFFSETS.PLAYER_NAME + 11),
        true,
    );
    const trainerID = String(file.readUInt16BE(OFFSETS.PLAYER_ID)).padStart(5, "0");
    const rivalName = convertWithCharMap(
        file.slice(OFFSETS.RIVAL_NAME, OFFSETS.RIVAL_NAME + 11),
    );
    const badgesByte = file[OFFSETS.BADGES];
    // The intervening byte is the max-playtime flag.
    const hours = file[OFFSETS.TIME_PLAYED];
    const minutes = file[OFFSETS.TIME_PLAYED + 2];
    const timePlayed = `${hours}:${String(minutes).padStart(2, "0")}`;
    const pokedexOwned = file.slice(
        OFFSETS.POKEDEX_OWNED,
        OFFSETS.POKEDEX_OWNED + 19,
    );
    const pokedexSeen = file.slice(
        OFFSETS.POKEDEX_SEEN,
        OFFSETS.POKEDEX_SEEN + 19,
    );
    // Each nibble stores one decimal digit, including leading zeroes.
    const money = Number(file.subarray(OFFSETS.MONEY, OFFSETS.MONEY + 3).toString("hex"));
    const pokemonParty = parsePokemonParty(
        file.slice(OFFSETS.POKEMON_PARTY, OFFSETS.POKEMON_PARTY + 404),
    );
    const casinoCoins = parseInt(
        file
            .slice(OFFSETS.CASINO_COINS, OFFSETS.CASINO_COINS + 2)
            // @ts-expect-error Buffer matches this
            .map((d) => d.toString(16))
            .join(""),
    );

    // Deposits/withdrawals update the Current Box cache at 0x30C0. The matching
    // banked box in BOX_OFFSETS stays stale until the player switches boxes, so
    // imports must read the cache for the active box index.
    const boxFlags = file[OFFSETS.CURRENT_POKEMON_BOX_NUM];
    const currentBoxIndex = boxFlags & 0x0f;
    // Before the first box switch only the current-box cache belongs to this run.
    const hasSwitchedBoxes = (boxFlags & 0x80) !== 0 || currentBoxIndex !== 0;
    const idTracker = new Map<string, number>();
    const partyPokemon = transformPokemon(pokemonParty, "Team", 1, idTracker);
    const pokemonFromBoxes = BOX_OFFSETS.map((box, boxIndex) => {
        if (!hasSwitchedBoxes && boxIndex !== currentBoxIndex) return [];
        const boxData =
            boxIndex === currentBoxIndex
                ? file.slice(OFFSETS.CURRENT_BOX, OFFSETS.CURRENT_BOX + 0x462)
                : file.slice(box, box + 0x462);
        return transformPokemon(
            parseBoxedPokemon(boxData),
            options.boxMappings[boxIndex]?.["status"] ?? "Boxed",
            boxIndex + 1,
            idTracker,
        );
    }).flat();

    const badges = parseGen1Badges(badgesByte);

    const save = {
        isYellow: yellow,
        trainer: {
            name: trainerName,
            id: trainerID,
            time: timePlayed,
            money: money,
            badges: badges,
        },
        pokemon: [
            ...partyPokemon,
            ...pokemonFromBoxes,
        ],
    };

    return save;
};
