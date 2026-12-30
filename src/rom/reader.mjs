// Standalone, read-only cartridge table reader. No file access, network calls,
// dependencies or generated code. Callers choose the byte buffer explicitly.
// See docs/rom-data.md for layout sources and supported records.
const MiB = 1024 * 1024;
export const layouts = [
  { code: "BPEE", revision: 0, game: "emerald", name: "Emerald", levels: 0x32937c, evolutions: 0x32531c },
  { code: "BPRE", revision: 0, game: "firered", name: "FireRed", levels: 0x25d7b4, evolutions: 0x259754 },
  { code: "BPRE", revision: 1, game: "firered", name: "FireRed", levels: 0x25d824, evolutions: 0x2597c4 },
  { code: "BPGE", revision: 0, game: "leafgreen", name: "LeafGreen", levels: 0x25d794, evolutions: 0x259734 },
  { code: "BPGE", revision: 1, game: "leafgreen", name: "LeafGreen", levels: 0x25d804, evolutions: 0x2597a4 },
];
for (const item of layouts) Object.freeze(item);
Object.freeze(layouts);
const types = ["Normal", "Fighting", "Flying", "Poison", "Ground", "Rock", "Bug", "Ghost", "Steel", "",
  "Fire", "Water", "Grass", "Electric", "Psychic", "Ice", "Dragon", "Dark"];
const signs = new Map([[0, " "], [0x1b, "é"], [0xab, "!"], [0xac, "?"], [0xad, "."], [0xae, "-"],
  [0xb4, "'"], [0xb5, "♂"], [0xb6, "♀"], [0xb8, ","], [0xba, "/"], [0xf0, ":"]]);
const ascii = (code) => code >= 0xbb && code <= 0xd4 ? String.fromCharCode(code - 0xbb + 65)
  : code >= 0xd5 && code <= 0xee ? String.fromCharCode(code - 0xd5 + 97)
  : code >= 0xa1 && code <= 0xaa ? String(code - 0xa1) : signs.get(code);
const key = s => s.normalize("NFD").toLowerCase().replaceAll("♀", "f").replaceAll("♂", "m").replace(/[^a-z0-9]/g, "");
const words = s => s.toLowerCase().replace(/(^|[ -])([a-z])/g, (_, divider, letter) => divider + letter.toUpperCase());
const index = names => new Map(names.map(n => [key(n), n]));
const hex = n => "0x" + n.toString(16).toUpperCase();
function requireValue(test, message) {
  if (!test) throw Object.assign(new Error(message), { status: 422 });
}

// The source of each public file fingerprint is listed in docs/rom-data.md.
// A game file can identify the exact build but several modes can share it.
export const gameBuilds = Object.freeze([
  Object.freeze({
    fingerprint: "679d112cdfe699c2793d82c7e7999ac9dfca9e222ad5a85d4f8f1e457cd0283f",
    games: Object.freeze(["radical-red", "radical-red-hardcore"]),
  }),
]);
export const maxBuildBytes = 256 * MiB;

export function gamesForFingerprint(fingerprint) {
  requireValue(typeof fingerprint === "string" && /^[a-f0-9]{64}$/.test(fingerprint), "Expected a lowercase SHA-256 fingerprint.");
  return [...(gameBuilds.find(b => b.fingerprint === fingerprint)?.games ?? [])];
}

async function sha256(bytes) {
  requireValue(globalThis.crypto?.subtle, "Use HTTPS or localhost to check this file locally.");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, n => n.toString(16).padStart(2, "0")).join("");
}

export async function matchGameBuild(bytes) {
  requireValue(bytes instanceof Uint8Array && bytes.length && bytes.length <= maxBuildBytes,
    "Choose a nonempty ROM or patch up to 256 MiB.");
  const fingerprint = await sha256(bytes);
  return { fingerprint, games: gamesForFingerprint(fingerprint) };
}

function romView(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const u16 = at => view.getUint16(at, true);
  const bounds = (at, size, label) => {
    requireValue(Number.isSafeInteger(at) && at >= 0x200 && at <= bytes.length - size,
      "The " + label + " table falls outside the game file.");
    return at;
  };
  const pointer = (at, size, label) => {
    const address = view.getUint32(at, true);
    requireValue(address >= 0x08000200 && address < 0x0a000000 && address % 2 === 0,
      "No supported " + label + " pointer at " + hex(at) + ".");
    return bounds(address - 0x08000000, size, label);
  };
  function name(at, length, label) {
    let s = "";
    for (let n = 0; n < length; n++) {
      const code = bytes[at + n];
      if (code === 0xff) {
        requireValue(key(s) && s === s.trim(), "Empty or invalid " + label + " at " + hex(at) + ".");
        return s;
      }
      const c = ascii(code);
      requireValue(c !== undefined, "Unsupported English " + label + " at " + hex(at) + ".");
      s += c;
    }
    throw Object.assign(new Error("Unterminated " + label + " at " + hex(at) + "."), { status: 422 });
  }
  return { bytes, u16, bounds, pointer, name };
}

function header(bytes) {
  requireValue(bytes instanceof Uint8Array && bytes.length >= 16 * MiB && bytes.length <= 32 * MiB,
    "Choose a 16–32 MiB .gba file. Patches, game saves and ZIP files need a different reader.");
  const code = String.fromCharCode(...bytes.subarray(0xac, 0xb0));
  const revision = bytes[0xbc];
  const layout = layouts.find(l => l.code === code && l.revision === revision);
  requireValue(layout, "This reader supports English Emerald, FireRed and LeafGreen with their original cartridge codes.");
  let sum = 0x19;
  for (let i = 0xa0; i <= 0xbd; i++) sum += bytes[i];
  requireValue(bytes[0xb2] === 0x96 && !(sum & 0xff), "The cartridge header check failed. Verify the file and patch.");
  return layout;
}

function readSpecies(rom, addresses, names) {
  const { bytes, pointer, name } = rom;
  const known = index(names.species);
  const abilities = index(names.abilities);
  const seen = new Set();
  const rows = new Map();
  const base = addresses.stats = pointer(0x1bc, 412 * 28, "base stats");
  const labels = addresses.species = pointer(0x144, 412 * 11, "Pokémon names");
  const abilityNames = addresses.abilities = pointer(0x1c0, 13 * 78, "abilities");
  const ability = id => {
    requireValue(id >= 1 && id <= 77, "The ability list uses a different layout at ID " + id + ".");
    const s = name(abilityNames + 13 * id, 13, "ability");
    return abilities.get(key(s)) ?? words(s);
  };
  for (let id = 1; id <= 411; id++) {
    if (id >= 252 && id <= 276) continue; // Unused letter slots in the original layout.
    const s = name(labels + 11 * id, 11, "species name");
    const slug = key(s);
    const mon = known.get(slug) ?? words(s);
    requireValue(!seen.has(slug), "Repeated species at slot " + id + ". This game may use a different form layout.");
    seen.add(slug);
    const at = base + 28 * id;
    const [hp, atk, def, spe, spa, spd, first, second] = bytes.subarray(at, at + 8);
    requireValue(hp && atk && def && spe && spa && spd && types[first] && types[second],
      "Unknown type or zero base stat for " + mon + " at " + hex(at) + ".");
    const slots = [...new Set([bytes[at + 22], bytes[at + 23]].filter(Boolean))];
    requireValue(slots.length, "No supported ability for " + mon + ".");
    rows.set(id, {
      name: mon, types: [...new Set([types[first], types[second]])],
      baseStats: { hp, atk, def, spa, spd, spe }, abilities: [...new Set(slots.map(ability))],
    });
  }
  return rows;
}

function readMoves(rom, addresses, names) {
  const { pointer, name, bytes } = rom;
  const known = index(names.moves);
  const seen = new Set();
  const rows = [];
  const labels = addresses.moveNames = pointer(0x148, 355 * 13, "move names");
  const base = addresses.moveStats = pointer(0x1cc, 355 * 12, "move stats");
  for (let id = 1; id <= 354; id++) {
    const s = name(labels + 13 * id, 13, "move name");
    const slug = key(s);
    const move = known.get(slug) ?? words(s);
    const at = base + id * 12;
    const [, power, type, accuracy, pp] = bytes.subarray(at, at + 5);
    const typeless = type === 9 && slug === "curse" && power === 0;
    requireValue(!seen.has(slug) && (types[type] || typeless) && accuracy <= 100 && pp > 0 && pp <= 64,
      "Unsupported move at slot " + id + " (" + move + ").");
    seen.add(slug);
    const category = !power ? "Status" : type < 9 ? "Physical" : "Special";
    rows.push({ name: move, power, type: types[type] || "???", accuracy, pp, category });
  }
  return rows;
}

function levels(rom, base, species, moves) {
  const table = rom.bounds(base, 412 * 4, "level moves");
  const rows = new Map();
  for (const [id, mon] of species) {
    let pos = rom.pointer(table + 4 * id, 2, "level moves for " + mon.name);
    const learn = [];
    let last = 0;
    while (true) {
      requireValue(pos <= rom.bytes.length - 2 && learn.length <= 128, "Unterminated level moves for " + mon.name + ".");
      const item = rom.u16(pos);
      if (item === 0xffff) break;
      const move = moves[(item & 511) - 1]?.name;
      const level = item >> 9;
      requireValue(move && level >= last && level <= 100, "Unexpected level move for " + mon.name + ".");
      learn.push({ move, level });
      last = level;
      pos += 2;
    }
    rows.set(id, learn);
  }
  requireValue([...rows.values()].some(list => list.length > 0), "Empty level move table.");
  return rows;
}

const methods = ["", "Friendship", "Friendship by day", "Friendship at night", "Level", "Trade",
  "Trade holding item", "Use item", "Attack above Defense", "Attack equals Defense",
  "Attack below Defense", "Personality branch A", "Personality branch B", "Level", "Spare party slot", "Beauty"];

function evolutions(rom, base, species) {
  const start = rom.bounds(base, 412 * 40, "evolutions");
  const table = new Map();
  let count = 0;
  for (const [id, mon] of species) {
    const branches = [];
    for (let j = 0; j < 5; j++) {
      const pos = start + id * 40 + j * 8;
      const kind = rom.u16(pos);
      const value = rom.u16(pos + 2);
      const target = rom.u16(pos + 4);
      if (!kind && !value && !target) continue;
      const next = species.get(target);
      requireValue(methods[kind] && next && next !== mon, "Unknown evolution for " + mon.name + ".");
      if (branches.some(e => e.species === next.name)) continue;
      const method = methods[kind] + (value ? (kind === 6 || kind === 7 ? " #" : " ") + value : "");
      branches.push({ species: next.name, method });
      count++;
    }
    table.set(id, branches);
  }
  requireValue(count, "Empty evolution table.");
  return table;
}

// Optional tables have no standard header pointer. A relocated table must pass
// every structural check before any of its rows can be applied to the draft.
export async function readGameRom(bytes, dictionary, options = {}) {
  const layout = header(bytes);
  const rom = romView(bytes);
  requireValue(dictionary && ["species", "moves", "abilities"].every(key =>
    Array.isArray(dictionary[key]) && dictionary[key].every(s => typeof s === "string")),
    "Pass the game name lists from the catalog.");
  requireValue(options && typeof options === "object" && !Array.isArray(options) &&
    Object.keys(options).every(k => ["levels", "evolutions"].includes(k)), "Unknown game table setting.");
  const addresses = {};
  const species = readSpecies(rom, addresses, dictionary);
  const moves = readMoves(rom, addresses, dictionary);
  const warnings = [];
  for (const [table, label, read] of [["levels", "Level moves", levels], ["evolutions", "Evolutions", evolutions]]) {
    const value = options[table];
    if (value === false) continue;
    const offset = value === undefined ? layout[table] : value;
    requireValue(Number.isSafeInteger(offset) && offset >= 0x200 && offset < bytes.length && !(offset % 4),
      label + " need a four-byte aligned file offset inside this file.");
    try {
      const rows = read(rom, offset, species, moves);
      for (const [id, row] of rows) species.get(id)[table === "levels" ? "levelMoves" : "evolutions"] = row;
      addresses[table] = offset;
    } catch (e) {
      if (value !== undefined || e.status !== 422) throw e;
      warnings.push(label + " omitted. " + e.message);
    }
  }
  const fingerprint = await sha256(bytes);
  const { game: base, code, name, revision } = layout;
  const definition = {
    format: "nuzlocke.game", schema: 2, base, id: base + "-local",
    name: name + " custom game", version: "0-local", starters: [], steps: [],
    // Gen III Curse uses the typeless marker. Let the game supply its original special handling.
    dex: { mode: "only", species: [...species.values()], moves: moves.filter(m => m.type !== "???") },
  };
  return { base, code, revision, fingerprint, addresses, warnings, definition };
}
