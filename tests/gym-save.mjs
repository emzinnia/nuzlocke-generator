import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

export const gameFile = (name) => gunzipSync(readFileSync(new URL(`./game-saves/${name}.sav.gz`, import.meta.url)));

// The Gold fixture has an unhatched Magikarp in party slot five. Exercise
// both the species marker and the independent nickname and HP fields.
export function goldEggSave({ hatched = false, nickname, hp = 0, boxed = false } = {}) {
  const bytes = gameFile("gold");
  const party = 0x288a;
  bytes[party + 5] = hatched ? 129 : 0xfd;
  bytes.writeUInt16BE(hp, party + 8 + 4 * 48 + 0x22);
  if (nickname) bytes.set([...nickname].map(c => 0x80 + c.charCodeAt(0) - 65).concat(0x50), party + 8 + 6 * 48 + 10 * 11);
  if (boxed) {
    bytes[0x2d6c + 1] = 0xfd; // First Pokémon in the open box.
    bytes[0x6000 + 2] = 0xfd; // Second Pokémon in box eight.
  }
  bytes.writeUInt16LE(bytes.subarray(0x2009, 0x2d69).reduce((s, b) => s + b, 0) & 0xffff, 0x2d69);
  return bytes;
}

export function crc16(bytes) {
  let crc = 0xffff;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 0xffff;
  }
  return crc;
}

// Keep the first slot outside the Gym. Put the new save in the second slot,
// with valid position and badge blocks, mirrors, footer and a later counter.
export function unovaSave({ map = 114, badges = 0x7f, sequel = false } = {}) {
  const bytes = gameFile(sequel ? "black-2" : "black");
  const size = sequel ? 0x26000 : 0x24000;
  const slot = bytes.subarray(size, 2 * size);
  const footer = size - 0x100;
  const counter = footer + (sequel ? 0x94 : 0x8c);
  const misc = sequel ? 0x21100 : 0x21200;
  function check(start, length, mirror) {
    const crc = crc16(slot.subarray(start, start + length));
    slot.writeUInt16LE(crc, start + length + 2);
    slot.writeUInt16LE(crc, footer + mirror);
  }
  slot.writeUInt16LE(map, 0x19580);
  slot[misc + 4] = badges;
  check(0x19500, sequel ? 0xa8 : 0x9c, 0x38);
  check(misc, sequel ? 0xf0 : 0xec, 0x68);
  slot.writeUInt32LE(bytes.readUInt32LE(counter) + 1, counter);
  slot.writeUInt16LE(crc16(slot.subarray(footer, counter)), counter + 14);
  return bytes;
}
