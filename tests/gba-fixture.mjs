// A synthetic, non-playable buffer with just the header fields and tables
// exercised by the reader. All other bytes, including executable code, are zero.
export const offsets = {
  names: 0x8000, abilities: 0xa000, moveNames: 0xc000, moveStats: 0xe000, stats: 0x10000,
  levels: 0x32937c, evolutions: 0x32531c, learn: 0x18000,
};

export function cartridge(code = "BPEE", revision = 0, size = 16 * 1024 * 1024) {
  const b = new Uint8Array(size);
  const view = new DataView(b.buffer);
  const half = (at, value) => view.setUint16(at, value, true);
  const ptr = (at, value) => view.setUint32(at, 0x08000000 + value, true);
  const word = (at, s) => {
    for (const c of s) b[at++] = c === " " ? 0 : c === "♀" ? 0xb6 :
      c >= "0" && c <= "9" ? 0xa1 + Number(c) : c.charCodeAt(0) - 65 + 0xbb;
    b[at] = 0xff;
  };
  b.set(new TextEncoder().encode(code), 0xac);
  b[0xb2] = 0x96;
  b[0xbc] = revision;
  b[0xbd] = b.slice(0xa0, 0xbd).reduce((n, v) => n - v, -0x19) & 0xff;
  const t = offsets;
  ptr(0x144, t.names);
  ptr(0x148, t.moveNames);
  ptr(0x1bc, t.stats);
  ptr(0x1c0, t.abilities);
  ptr(0x1cc, t.moveStats);
  word(t.abilities + 13, "SWIFT SWIM");
  for (let i = 1; i <= 411; i++) {
    if (i >= 252 && i <= 276) continue;
    word(t.names + i * 11, i === 1 ? "MUDKIP" : i === 2 ? "NIDORAN♀" : "TESTMON" + i);
    const s = t.stats + i * 28;
    b.set([51, 52, 53, 54, 55, 56, 11, 15], s);
    b[s + 22] = 1;
    ptr(t.levels + 4 * i, t.learn);
  }
  half(t.learn, 1 << 9 | 1);
  half(t.learn + 2, 5 << 9 | 2);
  half(t.learn + 4, 0xffff);
  half(t.evolutions + 40, 4);
  half(t.evolutions + 42, 16);
  half(t.evolutions + 44, 3);
  for (let i = 1; i <= 354; i++) {
    word(t.moveNames + i * 13, i === 1 ? "TACKLE" : i === 2 ? "ICE BEAM" : i === 174 ? "CURSE" : "TESTMOVE" + i);
    b.set(i === 174 ? [0, 0, 9, 0, 10] : [0, 60, i === 2 ? 15 : 0, 100, 10], t.moveStats + i * 12);
  }
  return b;
}
