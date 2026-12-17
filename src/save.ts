// Portable snapshots contain gameplay data, never sync IDs, receipts or pending changes.
export type Save = {
  title: string;
  members: { id: string; species: string; name: string; level: number; slot: number }[];
  activity: { id: string; text: string }[];
};
export const schema = 1;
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
  requireValid(
    text(save.title, 64) &&
      Array.isArray(save.members) &&
      save.members.length <= 8192 &&
      Array.isArray(save.activity) &&
      save.activity.length <= 12,
  );
  const ids = new Set<string>(),
    slots = new Set<number>();
  for (const m of save.members) {
    requireValid(
      text(m.id, 64) &&
        !ids.has(m.id) &&
        text(m.species, 48) &&
        text(m.name, 16) &&
        Number.isInteger(m.level) &&
        m.level >= 1 &&
        m.level <= 100 &&
        Number.isInteger(m.slot) &&
        m.slot >= 0 &&
        m.slot <= 6 &&
        (!m.slot || !slots.has(m.slot)),
    );
    ids.add(m.id);
    slots.add(m.slot);
  }
  for (const item of save.activity)
    requireValid(/^[0-9a-f-]{36}$/.test(item.id) && text(item.text, 100));
  return save;
}

const table = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let j = 0; j < 8; j++) i = (i >>> 1) ^ (i & 1 ? 0xedb88320 : 0);
  return i;
});
function crc32(bytes: Uint8Array) {
  let crc = -1;
  for (let i = 16; i < bytes.length; i++) crc = (crc >>> 8) ^ table[(crc ^ bytes[i]) & 255];
  return (crc ^ -1) >>> 0;
}

// The high bit on each count selects a packed UUID column. Mixed or
// human-readable keys keep their exact original text (e.g. the Red template).
const packed = 0x8000;
const canonical = (row: { id: string }) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(row.id);
const hex = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));
const digit = (n: number) => (n > 57 ? n - 87 : n - 48);
function writeId(out: Uint8Array, pos: number, id: string) {
  for (let i = 0; i < 36; ) {
    if (id[i] === "-") i++;
    out[pos++] = digit(id.charCodeAt(i++)) * 16 + digit(id.charCodeAt(i++));
  }
  return pos;
}
function readId(bytes: Uint8Array, pos: number) {
  let id = "";
  for (let i = 0; i < 16; i++) {
    if (i === 4 || i === 6 || i === 8 || i === 10) id += "-";
    id += hex[bytes[pos + i]];
  }
  return id;
}

// One UTF-8 conversion for the entire text column. Validation reserves NUL as
// a delimiter. Numeric records are fixed width regardless of nickname length.
export function encodeSave(save: Save) {
  validate(save);
  const strings = [save.title];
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
  view.setUint16(4, schema, true);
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
  view.setUint32(12, crc32(out), true);
  return out;
}
export function decodeSave(bytes: Uint8Array): Save {
  requireValid(bytes.length >= header && bytes.length <= maxBytes);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  requireValid(view.getUint32(0) === magic);
  if (view.getUint16(4, true) !== schema || view.getUint16(6, true) !== 0)
    throw new Error("Unsupported Nuzlocke file version.");
  const m = view.getUint16(16, true),
    a = view.getUint16(18, true);
  const count = m & ~packed,
    events = a & ~packed;
  requireValid(
    count <= 8192 &&
      events <= 12 &&
      view.getUint32(8, true) === bytes.length &&
      view.getUint32(12, true) === crc32(bytes),
  );
  let idPos = header + count * 2;
  const ids = (m & packed ? count : 0) + (a & packed ? events : 0);
  const expected = 1 + count * 3 + events * 2 - ids;
  const fields = decoder.decode(bytes.subarray(idPos + ids * 16)).split("\0", expected + 1);
  requireValid(fields.length === expected);
  const save: Save = { title: fields[0], members: [], activity: [] };
  let k = 1,
    offset = header;
  function id(flag: number) {
    if (!(flag & packed)) return fields[k++];
    const result = readId(bytes, idPos);
    idPos += 16;
    return result;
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
  return validate(save);
}
