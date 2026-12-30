import type { Format } from "./game-save.ts";

// Only Gym interiors, including the other rooms of multi-map Gyms. A city
// name or the last badge in guide order doesn't identify where a save was made.
// In generations II and III the high byte is the map group, the low byte the map.
const johto = {
  0x0a07: "Zephyr", 0x0805: "Hive", 0x0b03: "Plain", 0x0407: "Fog",
  0x1605: "Storm", 0x0102: "Mineral", 0x0202: "Glacier", 0x0501: "Rising", 0x0502: "Rising",
  0x0e04: "Boulder", 0x0706: "Cascade", 0x0c0b: "Thunder", 0x1515: "Rainbow",
  0x1108: "Soul", 0x1904: "Marsh", 0x0604: "Volcano", 0x1704: "Earth",
};
const hoenn = {
  0x0b03: "Stone", 0x0303: "Knuckle", 0x0a00: "Dynamo", 0x0401: "Heat", 0x0402: "Heat",
  0x0801: "Balance", 0x0c01: "Feather", 0x0e00: "Mind", 0x0f00: "Rain", 0x0f01: "Rain",
};
const sinnoh = {
  47: "Coal", 67: "Forest", 133: "Cobble", 122: "Fen", 35: "Mine", 167: "Icicle",
  88: "Relic", 89: "Relic", 90: "Relic", 91: "Relic", 154: "Beacon", 155: "Beacon", 156: "Beacon",
};
const unova = { 29: "Insect", 63: "Bolt", 97: "Quake", 98: "Quake", 108: "Jet", 121: "Legend" };

export const gymBadges: Record<Format, Partial<Record<number, string>>> = {
  RBY: {
    0x36: "Boulder", 0x41: "Cascade", 0x5c: "Thunder", 0x86: "Rainbow",
    0x9d: "Soul", 0xb2: "Marsh", 0xa6: "Volcano", 0x2d: "Earth",
  },
  GS: johto,
  Crystal: johto,
  RS: hoenn,
  Emerald: hoenn,
  FRLG: {
    0x0602: "Boulder", 0x0705: "Cascade", 0x0906: "Thunder", 0x0a10: "Rainbow",
    0x0b03: "Soul", 0x0e03: "Marsh", 0x0c00: "Volcano", 0x0501: "Earth",
  },
  DP: {
    ...sinnoh, 68: "Forest", 92: "Relic", 93: "Relic", 94: "Relic", 95: "Relic",
    96: "Relic", 97: "Relic", 98: "Relic", 99: "Relic", 100: "Relic",
  },
  Platinum: sinnoh,
  HGSS: {
    135: "Zephyr", 136: "Hive", 180: "Hive", 137: "Plain", 80: "Fog", 139: "Storm",
    138: "Mineral", 140: "Glacier", 396: "Glacier", 397: "Glacier", 141: "Rising",
    473: "Boulder", 427: "Cascade", 365: "Thunder", 395: "Rainbow",
    480: "Soul", 410: "Marsh", 457: "Volcano", 496: "Earth",
  },
  BW: { ...unova, 7: "Trio", 18: "Basic", 19: "Basic", 114: "Freeze" },
  B2W2: { ...unova, 489: "Basic", 455: "Toxic", 502: "Toxic", 488: "Insect", 473: "Wave" },
};
