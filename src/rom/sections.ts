// One coherent CFRU generation. Each logical section can move to any sector
// in its slot. Combining the newest sectors individually mixes two saves.
const sector = 0x1000;
const sizes = [0xf24, 0xff0, 0xff0, 0xff0, 0xd98, 0xff0, 0xff0, 0xff0, 0xff0, 0xff0, 0xff0, 0xff0, 0xff0, 0x450];
const newer = (a: number, b: number) => a !== b && ((a - b) >>> 0) < 0x80000000;
export const pageSize = 0x20000;
export function half(b: Uint8Array, i: number) {
  return b[i] + b[i + 1] * 256;
}
export function word(b: Uint8Array, i: number) {
  return half(b, i) + half(b, i + 2) * 65536;
}
function valid(b: Uint8Array, length: number) {
  let sum = 0;
  for (let at = 0; at < length; at += 4) sum = (sum + word(b, at)) >>> 0;
  return ((sum + (sum >>> 16)) & 65535) === half(b, 0xff6);
}

export function cfruSections(b: Uint8Array) {
  if (b.length !== pageSize) return;
  const counters: number[] = [];
  let best: { sections: Uint8Array[]; index: number } | undefined;
  for (const start of [0, 14]) {
    const sections: Uint8Array[] = [];
    let index: number | undefined;
    let complete = true;
    for (let i = start; i < start + 14; i++) {
      const area = b.subarray(i * sector, (i + 1) * sector);
      if (word(area, 0xff8) !== 0x08012025) {
        complete = false;
        continue;
      }
      const counter = word(area, 0xffc);
      const id = half(area, 0xff4);
      counters.push(counter);
      index ??= counter;
      if (index !== counter || id >= sizes.length || sections[id] || !valid(area, sizes[id])) {
        complete = false;
        continue;
      }
      sections[id] = area.subarray(0, sizes[id]);
    }
    if (complete && index !== undefined && (!best || newer(index, best.index))) best = { sections, index };
  }
  if (!best) return;
  const { sections, index } = best;
  return { sections, recovered: counters.some(n => newer(n, index)) };
}

export type SectionSet = NonNullable<ReturnType<typeof cfruSections>>;

// Shortened sections have their own lengths. Cartridge PC records straddle
// boundaries, so only split the stream into slots after joining the fragments.
export function stream(parts: Uint8Array[], size: number) {
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  if (at !== size) throw Error("The PC data is incomplete.");
  return bytes;
}

export function redBoxes(b: Uint8Array, { sections: s, recovered }: SectionSet) {
  const row = 30 * 58;
  const first = stream([s[5].subarray(4), ...s.slice(6, 13), s[13].subarray(0, 424)], 19 * row);
  // 20–22 live in physical sectors shared by both slots. A backup cannot
  // authenticate their historical contents. Never pair it with newer boxes.
  const shared = recovered ? undefined : stream([
    b.subarray(30 * sector + 2828, 30 * sector + 4080), b.subarray(31 * sector, 31 * sector + 3968),
  ], 3 * row);
  const last = stream([s[2].subarray(3864), s[3].subarray(0, 3264), s[0].subarray(176, 1916)], 3 * row);
  return [first, shared, last].flatMap((bytes, i) => bytes ? Array.from({ length: bytes.length / row }, (_, n) => ({
    number: [1, 20, 23][i] + n,
    bytes: bytes.subarray(n * row, (n + 1) * row),
  })) : []);
}

// Odyssey keeps all 14 boxes in the ordinary storage stream. Each
// 80-byte record can straddle two sections, including the short final one.
export function odysseyBoxes({ sections: s }: SectionSet) {
  const row = 30 * 80;
  const bytes = stream([s[5].subarray(4), ...s.slice(6, 13), s[13].subarray(0, 964)], 14 * row);
  return Array.from({ length: 14 }, (_, n) => ({
    number: n + 1, bytes: bytes.subarray(n * row, (n + 1) * row),
  }));
}
