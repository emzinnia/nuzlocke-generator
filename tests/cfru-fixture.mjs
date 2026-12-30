// Synthetic save sectors, with the two slots rotated by different amounts.
// No player data, game files or executable content.
const put16 = (b, i, n) => new DataView(b.buffer, b.byteOffset).setUint16(i, n, true);
const put32 = (b, i, n) => new DataView(b.buffer, b.byteOffset).setUint32(i, n, true);
const string = (b, i, n, name) => {
  b.fill(255, i, i + n);
  for (const ch of name) b[i++] = ch.charCodeAt(0) + 0xbb - 65;
};
const sizes = [3876, 4080, 4080, 4080, 3480, 4080, 4080, 4080, 4080, 4080, 4080, 4080, 4080, 1104];

export function seal(b, i, id) {
  const view = new DataView(b.buffer, b.byteOffset + i, 4096);
  let total = 0;
  for (let j = 0; j < sizes[id]; j += 4) total += view.getUint32(j, true);
  const truncated = total % 2 ** 32;
  put16(b, i + 4086, truncated % 65536 + Math.floor(truncated / 65536));
}

export function party(b, start, {
  id, pid, nickname = "FROST", level = 12, hp = 20, moves = [33, 85, 95, 991], item = 13, hidden = false,
}, pc = false) {
  put32(b, start, pid);
  put32(b, start + 4, 0x01720007);
  string(b, start + 8, 10, nickname);
  b[start + 18] = 2;
  b[start + 19] = 2;
  string(b, start + 20, 7, "LEAF");
  const compact = pc ? 4 : 0;
  put16(b, start + 32 - compact, id);
  put16(b, start + 34 - compact, item);
  put32(b, start + 36 - compact, level ** 3);
  b[start + 41 - compact] = 135;
  b[start + 42 - compact] = 4;
  if (pc) {
    let packed = moves.reduceRight((n, id) => n * 1024 + id, 0);
    for (let i = 0; i < 5; i++) {
      b[start + 39 + i] = packed % 256;
      packed = Math.floor(packed / 256);
    }
  } else {
    moves.forEach((n, i) => put16(b, start + 44 + i * 2, n));
    b[start + 84] = level;
    put16(b, start + 86, hp);
    [37, 20, 23, 25, 29, 26].forEach((n, i) => put16(b, start + 88 + i * 2, n));
  }
  b.set([0, 4, 8, 12, 16, 20], start + (pc ? 44 : 56));
  b[start + (pc ? 51 : 69)] = 101; // Route 1
  put16(b, start + (pc ? 52 : 70), 3 | (4 << 7));
  put32(b, start + (pc ? 54 : 72), 0x3fffffff + (hidden ? 2 ** 31 : 0));
}

export const sectorAt = (id, slot = 1) => (slot * 14 + (id + 7 + 3 * slot) % 14) * 4096;
export function redFixture({
  id = 1375, level = 12, hp = 20, count = 2, pc = true, index = 21, trainer = 7, boxId = 1025,
  slots = [70, 569, 591, 663, 749], badMove = false, minutes = 12,
} = {}) {
  const bytes = new Uint8Array(131072);
  for (let slot = 0; slot < 2; slot++) {
    const s = Array.from({ length: 14 }, () => new Uint8Array(4096));
    string(s[0], 0, 7, "LEAF");
    put16(s[0], 10, trainer);
    put16(s[0], 14, 6);
    s[0][16] = minutes;
    s[0][17] = 34;
    put32(s[0], 172, 1);
    put32(s[1], 52, count);
    party(s[1], 56, { id, pid: 10100, level: slot ? level : 7, hp, ...(badMove && { moves: [2020] }) });
    if (count > 1) party(s[1], 156, { id: 1, pid: 33321, nickname: "BULBASAUR", level: 8, moves: [33], hidden: true });
    if (pc) {
      const records = new Uint8Array(43500);
      for (const n of slots) party(records, n * 58, {
        id: boxId, pid: 40000 + n, nickname: "ICE" + String.fromCharCode(65 + Math.floor(n / 30)), level: 10,
        hidden: true,
      }, true);
      s[5].set(records.slice(0, 4076), 4);
      for (let k = 6; k <= 12; k++) {
        const i = (k - 5) * 4080 - 4;
        s[k].set(records.slice(i, i + 4080));
      }
      s[13].set(records.slice(32636, 33060));
      bytes.set(records.slice(33060, 34312), 30 * 4096 + 2828);
      bytes.set(records.slice(34312, 38280), 31 * 4096);
      s[2].set(records.slice(38280, 38496), 3864);
      s[3].set(records.slice(38496, 41760));
      s[0].set(records.slice(41760), 176);
    }
    for (const [id, block] of s.entries()) {
      const position = sectorAt(id, slot);
      bytes.set(block, position);
      put16(bytes, position + 4084, id);
      put32(bytes, position + 4088, 0x08012025);
      put32(bytes, position + 4092, index - 1 + slot);
      seal(bytes, position, id);
    }
  }
  return bytes;
}

export function odysseyFixture({ hp = 20, level = 8, slots = [50, 101, 419], id = 350, secondAbility = true, reverse = false } = {}) {
  const bytes = redFixture({ pc: false, count: 3 });
  for (let slot = 0; slot < 2; slot++) {
    const at = id => sectorAt(id, slot);
    const start = at(1) + 56;
    bytes.fill(0, start, start + 300);
    for (const [i, id] of (reverse ? [354, 353] : [353, 354]).entries()) {
      const pos = start + i * 100;
      party(bytes, pos, { id, pid: id - 313, level: 5, nickname: id === 354 ? "MINUN" : "PLUSLE", moves: [33] });
      bytes[pos + 69] = 89;
      put16(bytes, pos + 70, 5 | (4 << 7));
    }
    party(bytes, start + 200, { id, pid: 196, nickname: "GROVE", level: slot ? level : 6, hp,
      moves: [33, 85, 95, 475], hidden: secondAbility });
    const pc = new Uint8Array(33744);
    for (const n of slots) {
      const record = new Uint8Array(100);
      const id = n === 50 ? 144 : n === 101 ? 249 : 269;
      party(record, 0, { id, pid: 451 + n, nickname: "BOX", level: 10, moves: [33], hidden: id === 269 });
      pc.set(record.subarray(0, 80), 4 + n * 80);
    }
    for (let k = 0; k < 9; k++) bytes.set(pc.slice(k * 4080, (k + 1) * 4080), at(k + 5));
    for (let id = 0; id < 14; id++) seal(bytes, at(id), id);
  }
  return bytes;
}
