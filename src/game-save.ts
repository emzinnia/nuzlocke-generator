import { parseSave, levelFor } from "../vendor/game-saves/index.mjs";
import { EditionRequired, chooseEdition, gbaEditions, looksModified, readGbaHack, recoveryNote } from "./rom/cfru.ts";
import { editionNote, platinumHacks, platinumMember } from "./hack-save.ts";
import { dexNumber } from "./dex.ts";
import { games, type Game } from "./games.ts";
import { badgeNotes } from "./journey.ts";
import { gymBadges } from "./save-gyms.ts";
import { searchKey } from "./utils/pokemon.ts";
import { convert, type Converted } from "./v1-save.ts";

// Retail formats use the original generator’s parsers. Modified GBA layouts
// have a dedicated reader and share the same preview, box and tracking code.
const formats = {
  RBY: ["red", "blue", "yellow"],
  GS: ["gold", "silver"],
  Crystal: ["crystal"],
  RS: ["ruby", "sapphire"],
  FRLG: ["firered", "leafgreen"],
  Emerald: ["emerald"],
  DP: ["diamond", "pearl"],
  Platinum: ["platinum"],
  HGSS: ["heartgold", "soulsilver"],
  BW: ["black", "white"],
  B2W2: ["black-2", "white-2"],
} as const satisfies Record<string, readonly Game[]>;
export type Format = keyof typeof formats;
export const saveGames: Game[] = [...Object.values(formats).flat(), ...platinumHacks, ...gbaEditions];
export const gymTeamNote = (leader: string) => `The timeline will show this party against ${leader}.`;
const formatOf = (game: Game) => (Object.keys(formats) as Format[]).find((f) => (formats[f] as readonly Game[]).includes(game));

// Where a box in the game's PC goes: one of the usual boxes, a box of its own, or nowhere.
export const places = ["Boxed", "Dead", "Champs", "own", "skip"] as const;
export type Place = (typeof places)[number];
export type SavedBox = { number: number; count: number; names: string[] };
export type SaveSignal = { id: string; box?: number; key?: string; hp?: number; maxHp?: number; egg?: boolean };
export type GameSave = {
  game: Game;
  trainer: string;
  trainerId: string;
  warnings?: string[];
  badgesRead?: false;
  importOnly?: string;
  boxes: SavedBox[];
  read: (to?: Record<number, Place>) => Converted;
  observe: (to?: Record<number, Place>) => { change: Converted["change"]; signals: SaveSignal[] };
};

const smallSave = 0x8000;
// Emulators add a clock or a footer after the save itself.
const sizes = [smallSave, 0x20000, 0x80000];
const trim = (bytes: Uint8Array) => new Uint8Array(bytes).slice(0, sizes.find((size) => bytes.length >= size && bytes.length < size + 0x1000));
const word = (b: Uint8Array, at: number) => (b[at] << 8) | b[at + 1];
const wordLE = (b: Uint8Array, at: number) => b[at] | (b[at + 1] << 8);
const sum = (b: Uint8Array, from: number, to: number) => b.subarray(from, to).reduce((total, byte) => total + byte, 0);

// The first two generations look alike by size, but each checks its own data differently.
function smallFormat(b: Uint8Array): Format | undefined {
  if ((~sum(b, 0x2598, 0x3523) & 0xff) === b[0x3523] && b[0x2598]) return "RBY";
  if (!sum(b, 0x2009, 0x2d69)) return;
  if ((sum(b, 0x2009, 0x2d69) & 0xffff) === wordLE(b, 0x2d69)) return "GS";
  if ((sum(b, 0x2009, 0x2b83) & 0xffff) === wordLE(b, 0x2d0d)) return "Crystal";
}
const time = (hours: number, minutes: number, seconds: number) =>
  [hours, minutes, seconds].map((n, i) => (i ? String(n).padStart(2, "0") : n)).join(":");
function smallTrainer(b: Uint8Array, format: Format) {
  const id = (at: number) => String(word(b, at)).padStart(5, "0");
  // Money is kept in decimal digits in the first generation only.
  if (format === "RBY")
    return {
      id: id(0x2605),
      money: Number([...b.subarray(0x25f3, 0x25f6)].map((n) => n.toString(16).padStart(2, "0")).join("")),
      time: time(b[0x2ced], b[0x2cef], b[0x2cf0]),
    };
  const crystal = format === "Crystal" ? 1 : 0;
  const money = 0x23db + crystal;
  const played = 0x2053 - crystal;
  return {
    id: id(0x2009),
    money: (b[money] << 16) | word(b, money + 1),
    time: time(word(b, played), b[played + 2], b[played + 3]),
  };
}
// Names end at a marker, and whatever an older name left after it isn't part of them.
function endNames(b: Uint8Array, format: Format) {
  const at = format === "RBY" ? 0x2598 : 0x200b;
  const end = b.subarray(at, at + 11).indexOf(0x50);
  if (end >= 0) b[at + end] = 0xff;
}

// Gold, Silver and Crystal store $fd in the species list for an egg. The
// Pokémon's own structure has the hatchling species. "EGG" can be a nickname.
function johtoEgg(b: Uint8Array, crystal: boolean, p: Record<string, unknown>) {
  const box = Number(/^PC (\d+)$/.exec(String(p.status))?.[1] ?? 0);
  // The reader multiplies the one-based slot by the box number. The first
  // byte of each list is the count. The active box has a newer working copy.
  const slot = Number(p.position) / (box || 1);
  const current = b[crystal ? 0x2700 : 0x2724] & 15;
  const bank = box - 1;
  const start = !box ? (crystal ? 0x2865 : 0x288a)
    : bank === current ? (crystal ? 0x2d10 : 0x2d6c)
    : (bank < 7 ? 0x4000 : 0x6000) + (bank % 7) * 0x450;
  const marker = b[start + slot];
  if (marker === 0xfd) return true;
  if (marker >= 1 && marker <= 251) return false;
  return p.egg;
}

// Five big-endian stat experience values precede the two bytes of DVs.
const boxStarts = [0x4000, 0x4462, 0x48c4, 0x4d26, 0x5188, 0x55ea, 0x6000, 0x6462, 0x68c4, 0x6d26, 0x7188, 0x75ea];
function smallStats(b: Uint8Array, format: Format, p: Record<string, unknown>) {
  let data: Uint8Array;
  if (format === "RBY") {
    // Its place in the party or box says where it's stored. The open box has a newer copy.
    const box = Number(/^PC (\d+)$/.exec(String(p.status))?.[1] ?? 0);
    const index = Number(p.position) / (box || 1) - 1;
    const start = !box ? 0x2f34 : (box - 1 === (b[0x284c] & 15) ? 0x30c0 : boxStarts[box - 1]) + 0x16;
    const at = start + index * (box ? 33 : 44) + 0x11;
    data = b.subarray(at, at + 12);
  } else {
    // The parser uses the Pokémon's own bytes as its ID.
    data = Uint8Array.from(String(p.id).slice(0x0b, 0x17), (c) => c.charCodeAt(0));
  }
  if (data.length !== 12) return;
  const [first, second] = [data[10], data[11]];
  const [attack, defense, speed, special] = [first >> 4, first & 15, second >> 4, second & 15];
  // HP comes from the other DVs' last bits. Both Special stats share one value.
  const hp = ((attack & 1) << 3) | ((defense & 1) << 2) | ((speed & 1) << 1) | (special & 1);
  return {
    dvs: { hp, attack, defense, speed, special },
    statExp: { hp: word(data, 0), attack: word(data, 2), defense: word(data, 4), speed: word(data, 6), special: word(data, 8) },
  };
}

const kanto = ["Boulder", "Cascade", "Thunder", "Rainbow", "Soul", "Marsh", "Volcano", "Earth"];
const hoenn = ["Stone", "Knuckle", "Dynamo", "Heat", "Balance", "Feather", "Mind", "Rain"];
function part3(b: Uint8Array, id: number, base: number | undefined) {
  if (base === undefined || base + 0xe000 > b.length) return;
  return Array.from({ length: 14 }, (_, i) => base + i * 0x1000).find((at) => wordLE(b, at + 0xff4) === id);
}
// Where Emerald keeps a changing key, Ruby and FireRed keep a fixed number.
function format3(b: Uint8Array): Format | undefined {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  // Guess the format from the newer copy. Once parsed, use the validated
  // party slot for both badge flags and location, even on a backup recovery.
  const [slot] = [0, 0xe000]
    .filter((at) => at + 0xe000 <= b.length)
    .map((at) => ({ at, count: view.getUint32(at + 0xffc, true) }))
    .filter(({ count }) => count !== 0xffffffff)
    .sort((x, y) => y.count - x.count);
  const part = part3(b, 0, slot?.at);
  if (part === undefined) return;
  const code = wordLE(b, part + 0xac) + wordLE(b, part + 0xae) * 0x10000;
  return code === 0 ? "RS" : code === 1 ? "FRLG" : "Emerald";
}
function badges3(b: Uint8Array, format: Format, base?: number) {
  const part = part3(b, 2, base);
  if (part === undefined) return [];
  const flags = format === "FRLG" ? b[part + 0x64] : wordLE(b, part + (format === "RS" ? 0x3a0 : 0x3fc)) >> 7;
  return (format === "FRLG" ? kanto : hoenn).filter((_, i) => flags & (1 << i)).map((name) => name + " Badge");
}

// Read the player's saved position, not the entrance warp or last Pokémon Center.
function savedGym(b: Uint8Array, format: Format, base?: number) {
  const gyms = gymBadges[format];
  if (format === "RBY") return gyms[b[0x260a]];
  if (format === "GS" || format === "Crystal") return gyms[word(b, format === "GS" ? 0x2868 : 0x2843)];
  if (base === undefined) return;
  if (format === "RS" || format === "FRLG" || format === "Emerald") {
    const part = part3(b, 1, base);
    return part === undefined ? undefined : gyms[word(b, part + 4)];
  }
  const position = { DP: 0x1238, Platinum: 0x1280, HGSS: 0x1234, BW: 0x19580, B2W2: 0x19580 };
  return gyms[wordLE(b, base + position[format])];
}

// The parsers name the third generation's games one place too early in the list.
const origins3: Record<string, string> = {
  Sapphire: "Sapphire",
  Emerald: "Ruby",
  FireRed: "Emerald",
  LeafGreen: "FireRed",
  "Colosseum/XD": "LeafGreen",
};

const letters = (name: string) => name.toUpperCase().replace(/[^A-Z]/g, "");
const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object";

export async function openGameSave(source: Uint8Array, { game, fileName = "" }: { game?: Game; fileName?: string } = {}): Promise<GameSave> {
  const bytes = trim(source);
  const platinum = game !== undefined && platinumHacks.includes(game);
  const modified = game !== undefined && gbaEditions.includes(game);
  if (!game && looksModified(bytes)) throw new EditionRequired(chooseEdition);
  const gba = modified ? readGbaHack(source, game!) : undefined;
  const chosen = platinum ? "Platinum" : gba ? "FRLG" : game && formatOf(game);
  if (game && !chosen) throw Error(games[game].name + " saves can’t be read yet. Red to White 2 can.");
  if (bytes.length < smallSave) throw Error("This file is too small to be a game save.");
  const small = bytes.length < 0x10000;
  const format = chosen ?? (small ? smallFormat(bytes) : bytes.length < 0x24000 ? format3(bytes) : undefined);
  if (small && !format) throw Error("This doesn’t look like a save from a game that can be read. If you know which game it’s from, choose it.");
  if (small !== (format === "RBY" || format === "GS" || format === "Crystal")) throw Error(`This file isn’t the right size for ${games[game!].name}.`);
  if (format && small) endNames(bytes, format);
  const all = Array.from({ length: 32 }, (_, i) => ({ key: i + 1, status: "PC " + (i + 1) }));
  // The reader can force a format for damaged retail saves. Requiring a
  // detected layout here prevents a manual hack choice from reinterpreting
  // unrelated DS data. File names are never proof of a ROM hack or edition.
  if (platinum && bytes.length !== 0x80000)
    throw Error("Choose a 512 KiB Platinum save for this edition.");
  const found: Awaited<ReturnType<typeof parseSave>> = gba ?? await parseSave(bytes, platinum ? undefined : format, platinum ? "" : fileName, all);
  if (platinum && found.detectedSaveFormat !== "Platinum")
    throw Error("This edition requires a Platinum save. Check the game and save file.");
  if (found.error) throw Error("This save couldn’t be read. " + (game ? `It may not be from ${games[game].name}.` : "If you know which game it’s from, choose it."));
  const actual = format ?? (found.detectedSaveFormat as Format);
  const options: readonly Game[] = formats[actual];
  // Paired versions save alike, so a name in the file's own is the best hint.
  const named = options.find((id) => searchKey(fileName).includes(searchKey(games[id].name)));
  const detected = options.find((id) => games[id].name === found.detectedGame?.name);
  const gen = games[options[0]].gen;
  const origin = (p: Record<string, unknown>) => {
    if (gba) return games[game!].name;
    if (gen !== 3) return p.gameOfOrigin;
    const label = isObject(p.extraData) ? p.extraData.originGame : undefined;
    return label ? origins3[String(label)] : "Colosseum or XD";
  };
  // Otherwise the version most of its Pokémon were met in is likely the one played.
  const met = (id: Game) => found.pokemon.filter((p) => origin(p) === games[id].name).length;
  const likely = gen === 3 ? options.toSorted((a, b) => met(b) - met(a))[0] : detected;
  const from = game ?? named ?? likely ?? options[0];

  const pokemon = found.pokemon.map((source, position) => {
    const p = platinum ? platinumMember(from, source) : source;
    const species = String(p.species);
    const extra = isObject(p.extraData) ? p.extraData : {};
    const nickname = String(p.nickname ?? "");
    // Boxed Pokémon keep only their experience from here on, not their level.
    const level =
      !gba && (gen === 3 || gen === 4) && p.status !== "Team" && typeof extra.exp === "number"
        ? levelFor(Number(dexNumber(species).slice(1)), extra.exp)
        : undefined;
    return {
      ...p,
      ...(gen === 2 && { egg: johtoEgg(bytes, actual === "Crystal", p) }),
      ...(small && { extraData: { ...extra, ...smallStats(bytes, actual, p) } }),
      position,
      gameOfOrigin: origin(p),
      // They're the species' own, which v2 already knows.
      types: undefined,
      ...(level && { level }),
      // Without a nickname, older games store the species in capitals.
      nickname: nickname === nickname.toUpperCase() && letters(nickname) === letters(species) ? species : nickname,
    } as Record<string, unknown>;
  });
  const trainer: Record<string, unknown> = {
    ...found.trainer,
    ...(small && smallTrainer(bytes, actual)),
    ...(gen === 3 && !gba && { badges: badges3(bytes, actual, found.activeBase) }),
  };
  const gym = gba ? undefined : savedGym(bytes, actual, found.activeBase);
  if (typeof trainer.id === "string") trainer.id = trainer.id.padStart(5, "0");
  // An empty or mismatched file still parses, into nothing.
  if (!pokemon.length && !trainer.name) throw Error("This save is empty" + (game ? `, or isn’t from ${games[game].name}.` : "."));
  const boxes: SavedBox[] = [];
  for (const { status, species } of pokemon) {
    const number = Number(/^PC (\d+)$/.exec(String(status))?.[1]);
    if (!number) continue;
    let box = boxes.find((b) => b.number === number);
    if (!box) boxes.push((box = { number, count: 0, names: [] }));
    box.count++;
    if (box.names.length < 3) box.names.push(String(species));
  }
  boxes.sort((a, b) => a.number - b.number);

  function read(to: Record<number, Place> = {}, signals?: SaveSignal[]) {
    const skipped = { boxes: 0, members: 0 };
    const status = (number: number) => {
      const place = to[number] ?? "Boxed";
      return place === "own" ? "Box " + number : place;
    };
    for (const { number, count } of boxes)
      if (status(number) === "skip") {
        skipped.boxes++;
        skipped.members += count;
      }
    const placed = pokemon.flatMap((p) => {
      const number = Number(/^PC (\d+)$/.exec(String(p.status))?.[1]);
      if (!number) return [p];
      return status(number) === "skip" ? [] : [{ ...p, status: status(number) }];
    });
    const own = boxes.map(({ number }) => status(number)).filter((name) => name.startsWith("Box "));
    const names = ["Team", "Boxed", "Dead", ...(Object.values(to).includes("Champs") ? ["Champs"] : []), ...own];
    const converted = convert(
      { game: { name: games[from].name }, trainer, pokemon: placed, box: names.map((name, position) => ({ name, position })) },
      badgeNotes.game,
      gym,
    );
    // Keep volatile HP and cartridge identifiers out of the portable save. The converter
    // retains position order. Refuse to pair by position if it dropped a damaged row.
    if (signals) {
      const rows = converted.change.copy!.members;
      if (rows.length !== placed.length) throw Error("This save has incomplete Pokémon data. Try the next save.");
      placed.forEach((p, index) => {
        const box = Number(/^PC (\d+)$/.exec(String(pokemon[Number(p.position)].status))?.[1]);
        const extra = isObject(p.extraData) ? p.extraData : {};
        const stats = isObject(extra.stats) ? extra.stats : extra;
        const hp = stats.currentHp;
        const maxHp = stats.maxHp;
        const id = rows[index].id!;
        const key = gen >= 3 && typeof p.id === "string" ? p.id : undefined;
        signals.push({ id, ...(box && { box }), ...(key && { key }),
          ...(gen >= 2 && typeof p.egg === "boolean" && { egg: p.egg }),
          ...(!box && !p.egg && typeof maxHp === "number" && maxHp > 0 && typeof hp === "number" && hp >= 0 && hp <= maxHp && { hp, maxHp }),
        });
      });
    }
    const victory = converted.change.copy?.journal?.find((e) => e.team);
    if (victory) converted.notes.unshift(gymTeamNote(victory.step));
    if (gba) converted.notes.unshift(...gba.notes);
    if (actual === "Platinum") converted.notes.unshift(editionNote);
    if (skipped.boxes) converted.notes.unshift(`${skipped.members} Pokémon left out with ${skipped.boxes === 1 ? "1 box" : skipped.boxes + " boxes"}.`);
    return converted;
  }
  function observe(to?: Record<number, Place>) {
    const signals: SaveSignal[] = [];
    return { change: read(to, signals).change, signals };
  }
  return {
    game: from, trainer: String(trainer.name ?? ""), trainerId: String(trainer.id ?? ""), boxes, read, observe,
    ...(gba && { badgesRead: false, warnings: gba.notes, ...(gba.recovered && { importOnly: recoveryNote }) }),
  };
}
