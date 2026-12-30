import { cfruSections, half, odysseyBoxes, pageSize, redBoxes, word } from "./sections.ts";
import type { Game } from "../games.ts";
import odyssey from "../../data/save-ids/odyssey.json" with { type: "json" };
import radicalRed from "../../data/save-ids/radical-red.json" with { type: "json" };

export const gbaEditions: Game[] = ["radical-red", "radical-red-hardcore", "odyssey", "odyssey-hard", "odyssey-picnic"];
export class EditionRequired extends Error {}
export const chooseEdition = "This looks like a modified FireRed save. Choose the hack and mode you played. The save alone can’t identify them.";
const odysseyNote = "Experimental Odyssey 4.1.1 import. Check the mode, team, abilities and PC. Set gender and progress manually.";
const redNote = "Experimental Radical Red 4.1 import. Check the mode, team and PC. Set badges manually.";
export const recoveryNote = "The newest save is incomplete. Only the previous complete save can be imported as a new run. Finish saving in the game before updating.";
const auxiliary = "Boxes 20–22 share storage across both saves and have no independent checksum. Check those Pokémon before importing.";
const natures = [
  "Hardy", "Lonely", "Brave", "Adamant", "Naughty", "Bold", "Docile", "Relaxed", "Impish", "Lax",
  "Timid", "Hasty", "Serious", "Jolly", "Naive", "Modest", "Mild", "Quiet", "Bashful", "Rash",
  "Calm", "Gentle", "Sassy", "Careful", "Quirky",
];
const chars: Record<number, string> = {
  0: " ", 0x1b: "é", 0xab: "!", 0xac: "?", 0xad: ".", 0xae: "-", 0xb0: "…", 0xb1: "“", 0xb2: "”",
  0xb3: "‘", 0xb4: "'", 0xb5: "♂", 0xb6: "♀", 0xb8: ",", 0xba: "/", 0xf0: ":",
};
function text(bytes: Uint8Array, at: number, n: number) {
  let out = "";
  for (const c of bytes.subarray(at, at + n)) {
    if (c === 0xff) break;
    out += c >= 0xbb && c <= 0xd4 ? String.fromCharCode(c - 0xbb + 65)
      : c >= 0xd5 && c <= 0xee ? String.fromCharCode(c - 0xd5 + 97)
      : c >= 0xa1 && c <= 0xaa ? String(c - 0xa1) : chars[c] ?? "�";
  }
  return out.trim();
}

// Experience thresholds use integer rounding inside some of the growth curves.
function threshold(curve: number, n: number) {
  const cube = n ** 3, floor = Math.floor;
  if (n === 1) return 0;
  switch (curve) {
    case 0: return cube;
    case 1: return floor(n <= 50 ? cube * (100 - n) / 50 : n <= 68 ? cube * (150 - n) / 100 :
      n <= 98 ? cube * floor((1911 - 10 * n) / 3) / 500 : cube * (160 - n) / 100);
    case 2: return floor(cube * (n <= 15 ? floor((n + 1) / 3) + 24 : n <= 36 ? n + 14 : floor(n / 2) + 32) / 50);
    case 3: return floor(cube * 6 / 5) - 15 * n ** 2 + 100 * n - 140;
    case 4: return floor(cube * 4 / 5);
    case 5: return floor(cube * 5 / 4);
    default: throw Error("Unknown experience curve.");
  }
}
export function levelAt(curve: number, exp: number) {
  let level = 1;
  while (level < 100 && threshold(curve, level + 1) <= exp) level++;
  return level;
}

type Tables = {
  species: ((string | number)[] | null)[];
  moves: (string | null)[];
  items: (string | null)[];
  locations: string[];
};
const stats = (value: (n: number) => number) =>
  ({ hp: value(0), atk: value(1), def: value(2), spe: value(3), spa: value(4), spd: value(5) });

function compactMoves(b: Uint8Array) {
  // Four 10-bit IDs in five bytes. Avoid truncating the top byte to 32 bits.
  const packed = word(b, 39) + b[43] * 2 ** 32;
  return Array.from({ length: 4 }, (_, i) => Math.floor(packed / 2 ** (10 * i)) % 1024);
}

type Source = { data: Tables; notes: Set<string>; odyssey: boolean };
function member(b: Uint8Array, index: number, { data, notes, odyssey }: Source, box?: number) {
  const compact = b.length === 58;
  const party = b.length === 100;
  const pos = (box ? "Box " + box + " · slot " : "Party slot ") + (index + 1);
  const speciesId = half(b, compact ? 28 : 32);
  if (!party && (!speciesId || (speciesId === 65535 && b.every(v => v === 255)))) return;
  const row = data.species[speciesId];
  if (!row) throw Error(pos + " has unknown species #" + speciesId + ". Check the game and version.");
  const [name, forme, growth, gender, standard, other, hidden] = row;
  const pid = word(b, 0), owner = word(b, 4);
  const xp = word(b, compact ? 32 : 36);
  const level = party ? b[84] : levelAt(Number(growth), xp);
  const maxHp = party ? half(b, 88) : undefined;
  const currentHp = party ? half(b, 86) : undefined;
  if (xp > 2000000 || !level || level > 100 || (party && (!maxHp || currentHp! > maxHp || maxHp > 9999)))
    throw Error(pos + " has invalid experience, level or HP. Check the game and version.");
  const slot = (id: number, field: "moves" | "items") => {
    if (!id) return "";
    const label = data[field][id];
    if (label && !label.startsWith("?") && label !== "None") return label;
    notes.add("Some moves or items could not be identified. Check those fields in the preview.");
    return "";
  };
  const moves = (compact ? compactMoves(b) : [44, 46, 48, 50].map(at => half(b, at)))
    .map(id => slot(id, "moves")).filter(Boolean);
  const item = slot(half(b, compact ? 30 : 34), "items");
  const flags = word(b, compact ? 54 : 72);
  const meet = half(b, compact ? 52 : 70);
  const where = b[compact ? 51 : 69];
  const met = data.locations[where - 88];
  // Odyssey uses the ability bit for its second ordinary slot.
  // Radical Red uses it for a hidden ability and checks parity otherwise.
  const ability = odyssey ? (flags >>> 31 && other ? other : standard) :
    flags >>> 31 ? hidden : (pid & 1) && other ? other : standard;
  const nickname = text(b, 8, 10);
  if (nickname.includes("�")) notes.add("Some nickname characters could not be read.");
  const shiny = ((pid ^ (pid >>> 16) ^ owner ^ (owner >>> 16)) & 65535) < 8;
  const status = party ? "Team" : "PC " + box;
  return {
    id: "gba-" + owner + "-" + pid, status, species: String(name), forme, level, nickname,
    gender: gender === -1 ? undefined : gender === 255 ? "neutral" : gender === 254 || (pid & 255) < Number(gender) ? "f" : "m",
    egg: !!(flags & 0x40000000), shiny, nature: natures[pid % 25], ability, moves, item,
    met, metLevel: (meet & 127) <= 100 ? meet & 127 : undefined,
    extraData: {
      friendship: b[compact ? 37 : 41],
      ivs: stats(i => (flags >>> (5 * i)) & 31),
      evs: stats(i => b[(compact ? 44 : 56) + i]),
      ...(party && { stats: { ...stats(i => half(b, 88 + i * 2)), currentHp, maxHp } }),
    },
  };
}

// The verified 4.1 party records have the same 100-byte format in RAM
// and in the save's party section. Empty or damaged observations must wait.
export function radicalParty(data: Uint8Array) {
  if (!data.length || data.length > 600 || data.length % 100) throw Error("Check the Radical Red party size.");
  const notes = new Set<string>();
  const source = { data: radicalRed, notes, odyssey: false };
  const rows = Array.from({ length: data.length / 100 }, (_, i) => member(data.subarray(i * 100, (i + 1) * 100), i, source)!);
  if (notes.size || new Set(rows.map(m => m.id)).size !== rows.length)
    throw Error("Check the Radical Red revision, item and move IDs, and party identities.");
  return rows.filter(m => !m.egg);
}

export function looksModified(bytes: Uint8Array) {
  const set = cfruSections(bytes);
  if (!set) return false;
  const team = set.sections[1];
  const count = word(team, 52);
  return count >= 1 && count <= 6 && half(team, 56 + 32) >= 1 && half(team, 56 + 32) <= 1375;
}

export function readGbaHack(source: Uint8Array, game: Game) {
  if (!gbaEditions.includes(game)) throw Error(chooseEdition);
  const talrega = game.startsWith("odyssey");
  const label = talrega ? "Odyssey 4.1.1" : "Radical Red 4.1";
  if (source.length !== pageSize && source.length !== pageSize + 16)
    throw Error("Choose a 128 KiB in-game " + label + " save. An optional 16-byte clock is supported.");
  const b = source.subarray(0, pageSize);
  const set = cfruSections(b);
  if (!set) throw Error("No complete " + label + " save passed all 14 section checks. Check the game or finish saving first.");
  const [player, team] = set.sections;
  const count = word(team, 52);
  const name = text(player, 0, 7);
  if (!count || count > 6 || !name || name.includes("�") || player[16] >= 60 || player[17] >= 60)
    throw Error("Check the game and save again with a Pokémon in your party.");
  const trainer = {
    name, id: String(half(player, 10)).padStart(5, "0"),
    time: [half(player, 14), player[16], player[17]].map((n, i) => i ? String(n).padStart(2, "0") : n).join(":"),
  };
  const notes = new Set<string>([talrega ? odysseyNote : redNote]);
  const input = { data: talrega ? odyssey : radicalRed, notes, odyssey: talrega };
  const pokemon: Record<string, unknown>[] = [];
  for (let i = 0; i < count; i++) {
    const start = 56 + i * 100;
    pokemon.push(member(team.subarray(start, start + 100), i, input)!);
  }
  if (set.recovered) {
    notes.add(recoveryNote);
    if (!talrega) notes.add("Boxes 20–22 are shared between saves and were left out of this backup.");
  }
  const size = talrega ? 80 : 58;
  for (const box of talrega ? odysseyBoxes(set) : redBoxes(b, set)) {
    for (let i = 0; i < 30; i++) {
      const row = member(box.bytes.subarray(size * i, size * (i + 1)), i, input, box.number);
      if (!row) continue;
      if (box.number >= 20 && box.number <= 22) notes.add(auxiliary);
      pokemon.push(row);
    }
  }
  return { pokemon, trainer, notes: [...notes], recovered: set.recovered };
}
