import { validTrainer, type Trainer } from "./trainer.ts";
import { validStyle, type Box } from "./box.ts";
import { isGame, validCustomGame, type CustomGame } from "./games.ts";
import { validRules, type Rules } from "./rulesets.ts";
import { validDetails, type Details } from "./profile.ts";
import { isPartySize, maxName, maxLevel, maxPartySize, partyLimit, partySize, wellFormed } from "./utils/pokemon.ts";
import { validEntry, validJournal, type Entry } from "./journey.ts";
// Portable snapshots contain gameplay data, never sync IDs, receipts or pending changes.
export type Save = {
  partySize?: number;
  title: string;
  journal?: Entry[];
  customGame?: CustomGame;
  strict?: boolean;
  rules?: Rules;
  trainer?: Trainer;
  game?: string; // Absent in schema 1.
  boxes?: Box[]; // Schema 3. The first box is the legacy destination.
  members: {
    id: string;
    species: string;
    name: string;
    level: number;
    slot: number;
    box?: string;
    details?: Details;
  }[];
  activity: { id: string; text: string }[];
};
export const schema = 20;
// Schemas through 16 fit six positions and all 250 boxes in one byte.
// Schema 17 uses a 16-bit location, leaving the first 30 places for the party.
export const maxBoxes = 250;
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
export function validBoxName(name: string) {
  return text(name, 32);
}

export function validBoxes(boxes: NonNullable<Save["boxes"]>) {
  if (!Array.isArray(boxes) || boxes.length > maxBoxes || boxes[0]?.id !== "0") return false;
  const ids = new Set<string>();
  for (const box of boxes) {
    if (!box || typeof box.id !== "string" || (box.id !== "0" && !canonical(box))) return false;
    if (box.style !== undefined && !validStyle(box.style)) return false;
    if (!validBoxName(box.name) || ids.has(box.id)) return false;
    ids.add(box.id);
  }
  return true;
}

export function validate(save: Save) {
  return checkFields(save, false, false);
}
// UUIDs reconstructed from fixed-width bytes are canonical by construction.
// All IDs, including packed UUIDs, must still be unique within a roster.
function checkFields(
  save: Save,
  memberUUIDs: boolean,
  activityUUIDs: boolean,
  extended = !!save.boxes,
) {
  requireValid(
    text(save.title, 64) &&
      (save.game === undefined || (text(save.game, 48) && /^[a-z0-9-]+$/.test(save.game))) &&
      Array.isArray(save.members) &&
      save.members.length <= 8192 &&
      Array.isArray(save.activity) &&
      save.activity.length <= 12,
  );
  if (save.boxes !== undefined) requireValid(save.game !== undefined && validBoxes(save.boxes));
  if (save.strict !== undefined)
    requireValid(save.strict === true && isGame(save.game) && (!save.customGame || !!save.customGame.definition?.dex) && save.boxes);
  if (save.customGame !== undefined)
    requireValid(save.boxes && (!save.customGame?.definition || isGame(save.game)) &&
      validCustomGame(save.customGame, isGame(save.game) ? save.game : undefined));
  if (save.trainer !== undefined) requireValid(save.boxes && validTrainer(save.trainer));
  if (save.rules !== undefined) requireValid(save.boxes && validRules(save.rules));
  const boxIds = save.boxes && new Set(save.boxes.map((box) => box.id));
  const ids = new Set<string>();
  if (save.partySize !== undefined) requireValid(save.boxes && isPartySize(save.partySize));
  let occupied = 0;
  for (const m of save.members) {
    requireValid(
      (memberUUIDs || text(m.id, 64)) &&
        !ids.has(m.id) &&
        text(m.species, 48) &&
        text(m.name, extended ? maxName : 16) &&
        Number.isInteger(m.level) &&
        m.level >= 1 &&
        m.level <= (extended ? maxLevel : 100) &&
        (m.details === undefined || (extended && validDetails(m.details))) &&
        Number.isInteger(m.slot) &&
        m.slot >= 0 &&
        m.slot <= partyLimit(save) &&
        (m.box === undefined || (m.slot === 0 && m.box !== "0" && boxIds?.has(m.box))) &&
        (!m.slot || !(occupied & (1 << m.slot))),
    );
    ids.add(m.id);
    occupied |= 1 << m.slot;
  }
  if (save.journal !== undefined)
    requireValid(save.boxes !== undefined && validJournal(save.journal, ids));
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
// Pick the oldest lossless layout; the header and JSON tail must agree.
// Readers up to version 12 check every journal entry against Red, and up to 13 only allow strict mode there.
const beyondRed = (save: Save) => !!save.journal?.some((e) => !validEntry(e, "red"));
const strictElsewhere = (save: Save) => !!save.strict && save.game !== "red";
// Readers up to version 14 refuse a trainer with these, and reworded rules.
const newest = (save: Save) => !!save.rules?.wording || !!save.trainer && (["stats", "levelCap", "areas", "hiddenAreas", "checkpoints", "pictures", "types", "moveTypes"] as const).some((key) => save.trainer![key]);
const hasTeams = (save: Save) => !!save.journal?.some((e) => e.team);
// Earlier readers accept a party snapshot only for a guide victory.
const battleDetails = (save: Save) => !!save.journal?.some((e) => e.wipe || (e.team && (e.kind === "loss" || e.opponent)));
// A past win or wipe can outlive a change back to the standard six.
const wide = (save: Save) => save.partySize !== undefined ||
  !!save.journal?.some((e) => (e.team?.length ?? 0) > partySize || (e.deaths?.length ?? 0) > partySize);
function saveVersion(save: Save, styled: boolean, extended: boolean) {
  if (save.customGame?.definition?.dex) return 20;
  if (save.customGame?.definition) return 19;
  if (battleDetails(save)) return 18;
  if (wide(save)) return 17;
  if (hasTeams(save)) return 16;
  if (newest(save)) return 15;
  if (strictElsewhere(save)) return 14;
  if (beyondRed(save)) return 13;
  if (save.strict) return 12;
  if (save.trainer) return 11;
  if (styled) return 10;
  if (save.rules?.unchecked) return 9;
  if (save.rules?.preset) return 8;
  if (save.rules || save.customGame) return 7;
  if (extended) return 6;
  if (save.journal) return save.journal.some((e) => e.causes || e.kind === "death") ? 5 : 4;
  if (save.boxes) return 3;
  return save.game === undefined ? 1 : 2;
}

export function encodeSave(save: Save) {
  // Titles could once be cut in the middle of an emoji.
  if (typeof save.title === "string") save = { ...save, title: wellFormed(save.title) };
  validate(save);
  const strings = [save.title];
  if (save.game !== undefined) strings.push(save.game);
  const boxes = new Map<string, number>();
  const offsetBox = save.customGame?.definition || wide(save) || battleDetails(save) ? maxPartySize : partySize;
  save.boxes?.forEach(({ id, name }, index) => {
    strings.push(id, name);
    boxes.set(id, index + offsetBox);
  });
  const members = save.members.every(canonical);
  const events = save.activity.every(canonical);
  const details: [number, Details][] = [];
  let extended = false;
  for (const [index, m] of save.members.entries()) {
    if (m.details) details.push([index, m.details]);
    if (m.level > 100 || m.name.length > 16) extended = true;
    if (!members) strings.push(m.id);
    strings.push(m.species, m.name);
  }
  for (const entry of save.activity) {
    if (!events) strings.push(entry.id);
    strings.push(entry.text);
  }
  const boxStyles = save.boxes?.some((b) => b.style)
    ? save.boxes.map((b) => b.style ?? null)
    : undefined;
  const version = saveVersion(save, !!boxStyles, extended || details.length > 0);
  if (version >= 6)
    strings.push(
      JSON.stringify({
        details,
        partySize: save.partySize,
        journal: save.journal,
        customGame: save.customGame,
        strict: save.strict,
        rules: save.rules,
        trainer: save.trainer,
        boxStyles,
      }),
    );
  else if (save.journal) strings.push(JSON.stringify(save.journal));
  const ids = (members ? save.members.length : 0) + (events ? save.activity.length : 0);
  const bytes = utf8.encode(strings.join("\0"));
  const out = new Uint8Array(
    header + (save.boxes ? 1 : 0) + save.members.length * (version >= 17 ? 3 : 2) + 16 * ids + bytes.length,
  );
  requireValid(out.length <= maxBytes);
  const view = new DataView(out.buffer);
  view.setUint32(0, magic);
  view.setUint16(4, version, true);
  view.setUint32(8, out.length, true);
  view.setUint16(16, save.members.length | (members ? packed : 0), true);
  view.setUint16(18, save.activity.length | (events ? packed : 0), true);
  let offset = header;
  if (save.boxes) out[offset++] = save.boxes.length;
  for (const m of save.members) {
    out[offset++] = m.level;
    const location = m.box ? boxes.get(m.box)! : m.slot;
    if (version >= 17) {
      view.setUint16(offset, location, true);
      offset += 2;
    } else out[offset++] = location;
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
  if (version < 1 || version > schema || view.getUint16(6, true) !== 0)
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
  const boxCount = version >= 3 ? bytes[header] : 0;
  if (version >= 3) requireValid(boxCount > 0 && boxCount <= maxBoxes);
  const records = header + (boxCount ? 1 : 0);
  const offsetBox = version >= 17 ? maxPartySize : partySize;
  const idPos = records + count * (version >= 17 ? 3 : 2);
  const ids = (m & packed ? count : 0) + (a & packed ? events : 0);
  requireValid(idPos + ids * 16 < bytes.length);
  const metadata = version === 1 ? 1 : 2 + boxCount * 2;
  const expected = metadata + count * 3 + events * 2 - ids + (version >= 4 ? 1 : 0);
  const fields = decoder.decode(bytes.subarray(idPos + ids * 16)).split("\0", expected + 1);
  requireValid(fields.length === expected);
  const save: Save = { title: fields[0], members: [], activity: [] };
  if (version >= 2) save.game = fields[1];
  if (boxCount) {
    save.boxes = [];
    for (let i = 2; i < metadata; i += 2) save.boxes.push({ id: fields[i], name: fields[i + 1] });
  }
  let k = metadata,
    offset = records;
  const uuids = readIds(bytes, idPos, ids);
  let uuidOffset = 0;
  function id(flag: number) {
    if (!(flag & packed)) return fields[k++];
    uuidOffset += 36;
    return uuids.slice(uuidOffset - 36, uuidOffset);
  }
  for (let i = 0; i < count; i++) {
    const level = bytes[offset++];
    const location = version >= 17 ? view.getUint16(offset, true) : bytes[offset];
    offset += version >= 17 ? 2 : 1;
    requireValid(location <= offsetBox || location - offsetBox < boxCount);
    save.members.push({
      id: id(m),
      species: fields[k++],
      name: fields[k++],
      level,
      slot: location <= offsetBox ? location : 0,
    });
    if (location > offsetBox) save.members[i].box = save.boxes![location - offsetBox].id;
  }
  for (let i = 0; i < events; i++) save.activity.push({ id: id(a), text: fields[k++] });
  if (version >= 4) decodeTail(save, version, fields[k]);
  checkFields(save, !!(m & packed), !!(a & packed), version >= 6);
  requireValid((version === 20) === !!save.customGame?.definition?.dex);
  requireValid((version >= 19) === !!save.customGame?.definition);
  requireValid(version >= 19 || (version === 18) === battleDetails(save));
  requireValid(version >= 18 || (version === 17) === wide(save));
  requireValid(version >= 17 || (version === 16) === hasTeams(save));
  requireValid(version >= 16 || (version === 15) === newest(save));
  requireValid(version >= 15 || (version === 14) === strictElsewhere(save));
  requireValid(version >= 14 || (version === 13) === beyondRed(save));
  return save;
}

function decodeTail(save: Save, version: number, json: string) {
  if (version < 6) {
    save.journal = JSON.parse(json);
  } else {
    const count = save.members.length;
    const boxCount = save.boxes!.length;
    const extra = JSON.parse(json);
    requireValid(Array.isArray(extra?.details) && extra.details.length <= count);
    for (const pair of extra.details) {
      requireValid(Array.isArray(pair) && pair.length === 2);
      const [index, data] = pair;
      requireValid(
        Number.isInteger(index) &&
          index >= 0 &&
          index < count &&
          save.members[index].details === undefined,
      );
      save.members[index].details = data;
    }
    requireValid(
      version === 12 || version === 14
        ? extra.strict === true
        : extra.strict === undefined || ((version === 13 || version >= 15) && extra.strict === true),
    );
    if (extra.strict) save.strict = true;
    if (extra.partySize !== undefined) save.partySize = extra.partySize;
    if (version < 12) requireValid((version === 11) === (extra.trainer !== undefined));
    if (extra.trainer !== undefined) save.trainer = extra.trainer;
    if (version < 11) requireValid((version === 10) === (extra.boxStyles !== undefined));
    if (extra.boxStyles !== undefined) {
      requireValid(
        Array.isArray(extra.boxStyles) &&
          extra.boxStyles.length === boxCount &&
          extra.boxStyles.some(Boolean),
      );
      for (const [i, style] of extra.boxStyles.entries()) {
        if (style !== null) save.boxes![i].style = style;
      }
    }
    if (version >= 7) {
      if (version < 10) requireValid((version === 9) === (extra.rules?.unchecked !== undefined));
      if (version < 9) requireValid((version === 8) === (extra.rules?.preset !== undefined));
      requireValid(version >= 10 || extra.customGame !== undefined || extra.rules !== undefined);
      if (extra.customGame !== undefined) save.customGame = extra.customGame;
      if (extra.rules !== undefined) save.rules = extra.rules;
    } else requireValid(extra.customGame === undefined && extra.rules === undefined);
    if (extra.journal !== undefined) save.journal = extra.journal;
  }
}
