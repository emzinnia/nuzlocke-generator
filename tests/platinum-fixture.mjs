import { crc16, gameFile } from "./gym-save.mjs";

// A synthetic Platinum container. Retain the existing Gen IV test file’s
// trainer and six unmodified PK4 records. No ROM or player save required.
export function platinumFixture(map = 0) {
  const source = gameFile("heartgold");
  const file = Buffer.alloc(0x80000);
  const general = file.subarray(0, 0xcf2c);
  const pc = file.subarray(0xcf2c, 0xcf2c + 0x121e4);
  source.copy(general, 0x68, 0x64, 0x8c);
  general.writeUInt32LE(4, 0x9c);
  general.writeUInt16LE(map, 0x1280);
  source.copy(general, 0xa0, 0x98, 0x98 + 236 * 4);
  for (let i = 0; i < 2; i++) {
    const start = 0x98 + 236 * (i + 4);
    source.copy(pc, 4 + 136 * i, start, start + 136);
  }
  for (const block of [general, pc]) {
    block.writeUInt32LE(1, block.length - 20);
    block.writeUInt32LE(1, block.length - 16);
    block.writeUInt32LE(block.length, block.length - 12);
    block.writeUInt16LE(crc16(block.subarray(0, -20)), block.length - 2);
  }
  return new Uint8Array(file);
}
