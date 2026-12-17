// Portable snapshots contain gameplay data, never sync IDs, receipts or pending changes.
export type Save = {
  title: string;
  game?: string; // Absent in schema 1.
  members: { id: string; species: string; name: string; level: number; slot: number }[];
  activity: { id: string; text: string }[];
};
export const schema = 2;
export const maxBytes = 4 * 1024 * 1024;
const magic = 0x4e5a4c4b; // NZLK
const header = 20;
const utf8 = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function requireValid(ok: unknown): asserts ok {
  if (!ok) throw new Error("Invalid or damaged Nuzlocke file.");
}
function text(s: string, max: number) {
  return (
    typeof s === "string" &&
    !!s &&
    s.length <= max &&
    s === s.trim() &&
    !/[\x00-\x1f\uD800-\uDFFF]/u.test(s)
  );
}
export function validate(save: Save) {
  return checkFields(save, false, false);
}
// UUIDs reconstructed from fixed-width bytes are canonical by construction.
// All IDs, including packed UUIDs, must still be unique within a roster.
function checkFields(save: Save, memberUUIDs: boolean, activityUUIDs: boolean) {
  requireValid(
    text(save.title, 64) &&
      (save.game === undefined || (text(save.game, 48) && /^[a-z0-9-]+$/.test(save.game))) &&
      Array.isArray(save.members) &&
      save.members.length <= 8192 &&
      Array.isArray(save.activity) &&
      save.activity.length <= 12,
  );
  const ids = new Set<string>();
  let occupied = 0;
  for (const m of save.members) {
    requireValid(
      (memberUUIDs || text(m.id, 64)) &&
        !ids.has(m.id) &&
        text(m.species, 48) &&
        text(m.name, 16) &&
        Number.isInteger(m.level) &&
        m.level >= 1 &&
        m.level <= 100 &&
        Number.isInteger(m.slot) &&
        m.slot >= 0 &&
        m.slot <= 6 &&
        (!m.slot || !(occupied & (1 << m.slot))),
    );
    ids.add(m.id);
    occupied |= 1 << m.slot;
  }
  for (const item of save.activity)
    requireValid((activityUUIDs || /^[0-9a-f-]{36}$/.test(item.id)) && text(item.text, 100));
  return save;
}

const table = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let j = 0; j < 8; j++) i = (i >>> 1) ^ (i & 1 ? 0xedb88320 : 0);
  return i;
});
// Slicing-by-8 CRC-32. Each successive table advances a byte's contribution
// by one additional zero byte; the last 0–7 bytes use the standard recurrence.
const tables = [table];
for (let i = 1; i < 8; i++) {
  tables.push(tables[i - 1].map((c) => (c >>> 8) ^ table[c & 255]));
}
const [t0, t1, t2, t3, t4, t5, t6, t7] = tables;
function crc32(bytes: Uint8Array, view: DataView) {
  let crc = -1,
    i = 16;
  for (; i + 8 <= bytes.length; i += 8) {
    const word = crc ^ view.getUint32(i, true);
    crc =
      t7[word & 255] ^
      t6[(word >>> 8) & 255] ^
      t5[(word >>> 16) & 255] ^
      t4[word >>> 24] ^
      t3[bytes[i + 4]] ^
      t2[bytes[i + 5]] ^
      t1[bytes[i + 6]] ^
      t0[bytes[i + 7]];
  }
  for (; i < bytes.length; i++) crc = (crc >>> 8) ^ table[(crc ^ bytes[i]) & 255];
  return (crc ^ -1) >>> 0;
}

// The high bit on each count selects a packed UUID column. Mixed or
// human-readable keys keep their exact original text (e.g. the Red template).
const packed = 0x8000;
const canonical = (row: { id: string }) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(row.id);
const hex = utf8.encode("0123456789abcdef");
const digit = (n: number) => (n > 57 ? n - 87 : n - 48);
function writeId(out: Uint8Array, pos: number, id: string) {
  for (let i = 0; i < 36; ) {
    if (id[i] === "-") i++;
    out[pos++] = digit(id.charCodeAt(i++)) * 16 + digit(id.charCodeAt(i++));
  }
  return pos;
}
// Expand the entire UUID column as ASCII once. Slicing this string avoids
// building and flattening dozens of intermediate strings for every ID.
function readIds(bytes: Uint8Array, start: number, count: number) {
  if (!count) return "";
  const out = new Uint8Array(count * 36);
  let p = 0;
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < 16; j++) {
      if (j === 4 || j === 6 || j === 8 || j === 10) out[p++] = 45; // "-"
      const b = bytes[start++];
      out[p++] = hex[b >>> 4];
      out[p++] = hex[b & 15];
    }
  }
  return decoder.decode(out);
}

// One UTF-8 conversion for the entire text column. Validation reserves NUL as
// a delimiter. Numeric records are fixed width regardless of nickname length.
export function encodeSave(save: Save) {
  validate(save);
  const strings = [save.title];
  if (save.game !== undefined) strings.push(save.game);
  const members = save.members.every(canonical);
  const events = save.activity.every(canonical);
  for (const m of save.members) {
    if (!members) strings.push(m.id);
    strings.push(m.species, m.name);
  }
  for (const entry of save.activity) {
    if (!events) strings.push(entry.id);
    strings.push(entry.text);
  }
  const ids = (members ? save.members.length : 0) + (events ? save.activity.length : 0);
  const bytes = utf8.encode(strings.join("\0"));
  const out = new Uint8Array(header + save.members.length * 2 + 16 * ids + bytes.length);
  requireValid(out.length <= maxBytes);
  const view = new DataView(out.buffer);
  view.setUint32(0, magic);
  // Preserve byte-for-byte round trips of legacy snapshots without a game.
  view.setUint16(4, save.game === undefined ? 1 : schema, true);
  view.setUint32(8, out.length, true);
  view.setUint16(16, save.members.length | (members ? packed : 0), true);
  view.setUint16(18, save.activity.length | (events ? packed : 0), true);
  let offset = header;
  for (const m of save.members) {
    out[offset++] = m.level;
    out[offset++] = m.slot;
  }
  if (members) for (const m of save.members) offset = writeId(out, offset, m.id);
  if (events) for (const e of save.activity) offset = writeId(out, offset, e.id);
  out.set(bytes, offset);
  view.setUint32(12, crc32(out, view), true);
  return out;
}
export function decodeSave(bytes: Uint8Array): Save {
  requireValid(bytes.length >= header && bytes.length <= maxBytes);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  requireValid(view.getUint32(0) === magic);
  const version = view.getUint16(4, true);
  if ((version !== 1 && version !== schema) || view.getUint16(6, true) !== 0)
    throw new Error("Unsupported Nuzlocke file version.");
  const m = view.getUint16(16, true),
    a = view.getUint16(18, true);
  const count = m & ~packed,
    events = a & ~packed;
  requireValid(
    count <= 8192 &&
      events <= 12 &&
      view.getUint32(8, true) === bytes.length &&
      view.getUint32(12, true) === crc32(bytes, view),
  );
  const idPos = header + count * 2;
  const ids = (m & packed ? count : 0) + (a & packed ? events : 0);
  requireValid(idPos + ids * 16 < bytes.length);
  const metadata = version === 1 ? 1 : 2;
  const expected = metadata + count * 3 + events * 2 - ids;
  const fields = decoder.decode(bytes.subarray(idPos + ids * 16)).split("\0", expected + 1);
  requireValid(fields.length === expected);
  const save: Save = { title: fields[0], members: [], activity: [] };
  if (version === 2) save.game = fields[1];
  let k = metadata,
    offset = header;
  const uuids = readIds(bytes, idPos, ids);
  let uuidOffset = 0;
  function id(flag: number) {
    if (!(flag & packed)) return fields[k++];
    uuidOffset += 36;
    return uuids.slice(uuidOffset - 36, uuidOffset);
  }
  for (let i = 0; i < count; i++)
    save.members.push({
      id: id(m),
      species: fields[k++],
      name: fields[k++],
      level: bytes[offset++],
      slot: bytes[offset++],
    });
  for (let i = 0; i < events; i++) save.activity.push({ id: id(a), text: fields[k++] });
  return checkFields(save, !!(m & packed), !!(a & packed));
}
