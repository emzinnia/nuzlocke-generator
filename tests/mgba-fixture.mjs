import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

// Use party blocks from the existing parser fixtures. Never load a player's files.
export const cartridge = (game) =>
  gunzipSync(readFileSync(new URL("./game-saves/" + game + ".sav.gz", import.meta.url)));
export function packet(game) {
  const save = cartridge(game);
  const small = { red: [0x2f2c, 404], yellow: [0x2f2c, 404], gold: [0x288a, 428], crystal: [0x2865, 428] }[game];
  let offset = small?.[0];
  if (!small) {
    const section = [0, 0xe000].flatMap((base) => Array.from({ length: 14 }, (_, i) => base + i * 4096))
      .filter((o) => save.readUInt16LE(o + 0xff4) === 1)
      .sort((a, b) => save.readUInt32LE(b + 0xffc) - save.readUInt32LE(a + 0xffc))[0];
    offset = section + (game === "firered" ? 0x34 : 0x234);
  }
  const count = save[offset];
  const start = offset + (small ? 0 : 4);
  const length = small?.[1] ?? count * 100;
  return { game, count, trainerId: 123, badges: 5, data: save.subarray(start, start + length).toString("hex") };
}
