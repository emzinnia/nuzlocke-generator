// Portable reader for plain, fixed-size records. This module works without
// the editor. A layout is numeric data and labels, never executable code.
export const layoutFormat = Object.freeze({
  format: "nuzlocke.layout", schema: 1, maxBytes: 524288, maxSample: 16777216,
  maxSlots: 1024, maxParty: 6, maxWindow: 4096,
  regions: Object.freeze({ ewram: Object.freeze([0x02000000, 0x0203ffff]), iwram: Object.freeze([0x03000000, 0x03007fff]) }),
});
const header = { format: layoutFormat.format, schema: layoutFormat.schema };
export function exampleLayout() {
  return {
    ...header, name: "Coastal demo", version: "1.0", platform: "GBA", source: "file",
    bytes: 72, order: "le", check: { at: 0, width: 2, value: 0x5143 },
    trainer: { at: 2, width: 2 }, count: { at: 4, width: 1 }, badges: { at: 5, width: 1 },
    start: 8, stride: 8, limit: 6, boxes: { start: 56, slots: 2 },
    fields: { id: { at: 0, width: 2 }, species: { at: 2, width: 1 }, level: { at: 3, width: 1 },
      hp: { at: 4, width: 2 }, maxHp: { at: 6, width: 2 } },
    species: { 1: "Mudkip", 2: "Lotad", 3: "Wingull" },
  };
}

export function exampleMemoryLayout() {
  return { ...exampleLayout(), source: "ewram", code: "TEST", address: 0x02000100 };
}

export function exampleSample() {
  const b = new Uint8Array(72);
  b.set([0x43, 0x51, 7, 0, 2, 0]);
  b.set([22, 1, 1, 8, 19, 0, 25, 0], 8);
  b.set([23, 1, 2, 6, 14, 0, 16, 0], 16);
  b.set([24, 1, 3, 4, 12, 0, 12, 0], 64);
  return b;
}

function expect(ok, message) {
  if (!ok) throw Object.assign(new Error(message), { status: 422 });
}
function isRecord(obj) {
  return !!obj && typeof obj === "object" && !Array.isArray(obj) &&
    (Object.getPrototypeOf(obj) === Object.prototype || Object.getPrototypeOf(obj) === null);
}
function record(obj, keys, key) {
  expect(isRecord(obj), "Check the " + key + " object.");
  for (const name of Object.keys(obj)) expect(keys.includes(name), "Unknown " + key + " field · " + name);
}
function integer(raw, min, max, key) {
  const value = typeof raw === "string" && /^(?:[0-9]{1,10}|0x[\da-f]{1,8})$/i.test(raw) ? Number(raw) : raw;
  expect(Number.isSafeInteger(value) && value >= min && value <= max, key + " must be between " + min + " and " + max + ".");
  return value;
}
function label(value, key, limit = 32) {
  expect(typeof value === "string" && value.length && value.length <= limit && value === value.trim()
    && !/[\x00-\x1f\x7f\ud800-\udfff]/u.test(value), "Check " + key + ". Use 1–" + limit + " characters on one line.");
  return value;
}

function field(input, key, size, check = false) {
  record(input, check ? ["at", "width", "mask", "value"] : ["at", "width", "mask"], key);
  const at = integer(input.at, 0, size - 1, key + " offset");
  const width = integer(input.width, 1, 4, key + " width");
  expect(width !== 3, key + " must use 1, 2 or 4 bytes.");
  expect(at + width <= size, key + " crosses the end of its record.");
  const max = 2 ** (width * 8) - 1;
  const mask = input.mask === undefined ? max : integer(input.mask, 1, max, key + " mask");
  const bits = mask >>> (31 - Math.clz32(mask & -mask));
  expect((bits & (bits + 1)) === 0, key + " needs a contiguous bit mask.");
  return { at, width, ...(mask !== max && { mask }), ...(check && { value: integer(input.value, 0, bits, "Expected value") }) };
}

function lookup(input, name) {
  expect(isRecord(input), "Supply a " + name + " lookup.");
  const entries = Object.entries(input);
  expect(entries.length && entries.length <= 4096, "Supply 1–4096 " + name + " IDs.");
  const out = {};
  for (const [k, row] of entries) {
    const id = integer(k, 1, 65535, name + " ID");
    expect(!Object.hasOwn(out, id), "Duplicate " + name + " ID " + id + ".");
    if (name === "species" && isRecord(row)) {
      record(row, ["name", "form"], name);
      out[id] = { name: label(row.name, "species"), form: label(row.form, "form") };
    } else out[id] = label(row, name);
  }
  return out;
}

const names = ["id", "species", "level", "owner", "hp", "maxHp", "item", "move1", "move2", "move3", "move4"];
function disjoint(rows, order) {
  const used = new Map();
  for (const [key, f] of Object.entries(rows)) {
    const mask = f.mask ?? 2 ** (8 * f.width) - 1;
    for (let i = 0; i < f.width; i++) {
      const at = f.at + i;
      const part = mask >>> ((order === "le" ? i : f.width - 1 - i) * 8) & 255;
      const before = used.get(at) ?? 0;
      expect(!(before & part), "Overlapping fields at " + key + " byte " + at + ".");
      used.set(at, before | part);
    }
  }
}

export function checkLayout(input) {
  record(input, ["format", "schema", "name", "version", "platform", "source", "address", "code", "order", "bytes", "count",
    "trainer", "badges", "check", "start", "stride", "limit", "boxes", "fields", "species", "items", "moves"], "layout");
  expect(input.format === header.format && input.schema === header.schema, "Choose a nuzlocke.layout file with schema 1.");
  const name = label(input.name, "the game name", 64);
  const version = label(input.version, "the version");
  const { order, source, platform } = input;
  expect(["GB", "GBC", "GBA", "DS", "Other"].includes(platform), "Choose a platform.");
  expect(source === "file" || source === "ewram" || source === "iwram", "Choose a file, EWRAM or IWRAM.");
  const memory = source !== "file";
  expect(order === "le" || order === "be", "Choose little or big endian.");
  const bytes = integer(input.bytes, 1, memory ? layoutFormat.maxWindow : layoutFormat.maxSample, memory ? "Window size" : "Sample size");
  let region;
  if (memory) {
    expect(platform === "GBA", "Select GBA for an mGBA layout.");
    const [first, last] = layoutFormat.regions[source];
    const code = input.code;
    expect(typeof code === "string" && /^[A-Z0-9]{4}$/.test(code), "Use four uppercase letters or digits for the GBA game code.");
    const address = integer(input.address, first, last, source.toUpperCase() + " start address");
    expect(address + bytes - 1 <= last, "The window extends past the end of " + source.toUpperCase() + ".");
    region = { address, code };
  } else expect(input.address === undefined && input.code === undefined, "Remove the memory address and game code from a file layout.");
  const stride = integer(input.stride, 1, 4096, "Slot size");
  const start = integer(input.start, 0, bytes - 1, "First slot");
  const limit = integer(input.limit, 1, layoutFormat.maxParty, "Maximum party size");
  const end = start + stride * limit;
  expect(end <= bytes, "The party extends past the end of the sample.");
  let boxes;
  if (input.boxes !== undefined) {
    record(input.boxes, ["start", "slots"], "boxes");
    const first = integer(input.boxes.start, 0, bytes - 1, "First PC slot");
    const slots = integer(input.boxes.slots, 1, layoutFormat.maxSlots, "PC slots");
    const last = first + slots * stride;
    expect(last <= bytes && (first >= end || last <= start), "The PC crosses the party or the end of the sample.");
    boxes = { start: first, slots };
  }
  const main = { count: field(input.count, "Party count", bytes) };
  for (const key of ["check", "trainer", "badges"]) if (input[key] !== undefined)
    main[key] = field(input[key], key, bytes, key === "check");
  disjoint(main, order);
  for (const [k, f] of Object.entries(main)) {
    const outside = (a, b) => f.at + f.width <= a || f.at >= b;
    expect(outside(start, end) && (!boxes || outside(boxes.start, boxes.start + stride * boxes.slots)),
      k + " overlaps a Pokémon record.");
  }
  record(input.fields, names, "slot");
  const fields = {};
  for (const k of names) if (input.fields[k] !== undefined || ["id", "species", "level"].includes(k))
    fields[k] = field(input.fields[k], k, stride);
  disjoint(fields, order);
  expect(!!fields.hp === !!fields.maxHp, "Supply both HP and max HP, or omit both.");
  const moves = names.some(k => k.startsWith("move") && fields[k]);
  expect(!!fields.item === (input.items !== undefined), "Supply an item field and its item IDs together.");
  expect(moves === (input.moves !== undefined), "Supply move fields and move IDs together.");
  const result = { ...header, name, version, platform, source, ...region, bytes, order, ...main, start, stride, limit,
    ...(boxes && { boxes }), fields, species: lookup(input.species, "species"),
    ...(moves && { moves: lookup(input.moves, "moves") }), ...(fields.item && { items: lookup(input.items, "items") }) };
  expect(new TextEncoder().encode(JSON.stringify(result)).length <= layoutFormat.maxBytes, "The layout exceeds 512 KiB.");
  return result;
}

export function memoryLayout(input) {
  const layout = checkLayout(input);
  expect(layout.source !== "file", "Choose an EWRAM or IWRAM layout for live tracking.");
  return layout;
}

// Decode only the authorized region. The script cannot change the profile,
// select other addresses or attach other fields to a reading.
export function decodeWindow(packet, rawLayout) {
  const layout = memoryLayout(rawLayout);
  record(packet, ["code", "address", "source", "data"], "mGBA packet");
  expect(packet.code === layout.code && packet.source === layout.source && packet.address === layout.address,
    "The game or memory window changed. Load the matching mGBA script.");
  const data = packet.data;
  expect(typeof data === "string" && data.length === layout.bytes * 2 && /^[a-f\d]+$/i.test(data),
    "Expected " + layout.bytes + " bytes from mGBA. Check the layout and script.");
  const bytes = Uint8Array.from({ length: layout.bytes }, (_, i) => Number.parseInt(data.slice(2 * i, 2 * i + 2), 16));
  return decode(bytes, layout);
}

export function decodeLayout(bytes, rawLayout) {
  return decode(bytes, checkLayout(rawLayout));
}

function decode(bytes, layout) {
  expect(bytes instanceof Uint8Array && bytes.length === layout.bytes,
    "Expected exactly " + layout.bytes + " bytes for " + layout.name + " " + layout.version + ".");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const le = layout.order === "le";
  const fields = [];
  function read(f, name, start = 0, visible = true) {
    const at = start + f.at;
    const raw = f.width === 1 ? view.getUint8(at) : f.width === 2 ? view.getUint16(at, le) : view.getUint32(at, le);
    const value = f.mask === undefined ? raw : (raw & f.mask) >>> (31 - Math.clz32(f.mask & -f.mask));
    if (visible) fields.push({ name, at, hex: Array.from(bytes.subarray(at, at + f.width),
      n => n.toString(16).padStart(2, "0")).join(" "), value });
    return value;
  }
  if (layout.check) expect(read(layout.check, "Signature") === layout.check.value, "The sample failed the signature check.");
  const count = read(layout.count, "Party count");
  expect(count > 0 && count <= layout.limit, "Party count " + count + " is outside 1–" + layout.limit + ".");
  const trainerId = layout.trainer ? String(read(layout.trainer, "Trainer ID")) : undefined;
  const badges = layout.badges ? read(layout.badges, "Badge flags") : undefined;
  const seen = new Set();
  function slot(start, i, party) {
    const location = (party ? "Party " : "PC ") + (i + 1);
    const get = k => read(layout.fields[k], location + " · " + k, start, party);
    const known = (id, table, field) => {
      expect(Object.hasOwn(table, id), location + " has unmapped " + field + " ID " + id + ".");
      return table[id];
    };
    const speciesId = get("species");
    if (!speciesId && !party) return;
    const row = known(speciesId, layout.species, "species");
    const identity = get("id");
    const owner = layout.fields.owner ? get("owner") : "";
    const key = ["layout", trainerId ?? "", owner, identity].join("-");
    expect(identity && !seen.has(key), location + " has an empty or duplicate identity.");
    seen.add(key);
    const level = get("level");
    expect(level > 0 && level <= 255, location + " has an invalid level.");
    const result = { key, level, ...(typeof row === "string" ? { species: row } : { species: row.name, form: row.form }) };
    if (party && layout.fields.hp) {
      const hp = get("hp"), maxHp = get("maxHp");
      expect(maxHp > 0 && maxHp < 10000 && hp <= maxHp, location + " has invalid HP.");
      Object.assign(result, { hp, maxHp });
    }
    if (layout.fields.item) {
      const id = get("item");
      if (id) result.item = known(id, layout.items, "item");
    }
    if (layout.moves) {
      const moves = [];
      for (const k of ["move1", "move2", "move3", "move4"]) if (layout.fields[k]) {
        const id = get(k);
        if (id) moves.push(known(id, layout.moves, "move"));
      }
      if (moves.length) result.moves = moves;
    }
    return result;
  }
  const party = Array.from({ length: count }, (_, i) => slot(layout.start + i * layout.stride, i, true));
  const bench = [];
  if (layout.boxes) for (let i = 0; i < layout.boxes.slots; i++) {
    const mon = slot(layout.boxes.start + i * layout.stride, i, false);
    if (mon) bench.push(mon);
  }
  const flags = Array.from({ length: 32 }, (_, i) => i + 1).filter(n => badges & (1 << (n - 1)));
  const frame = { party, ...(layout.boxes && { bench }), ...(badges !== undefined && { badges: flags }) };
  return { layout, frame, fields, ...(trainerId !== undefined && { trainerId }) };
}
