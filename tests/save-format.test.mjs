import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeSave, decodeSave, maxBytes } from "../src/save.ts";
import { team } from "../src/run.ts";
import { command } from "../src/api.ts";
import { createRun, validTitle } from "../src/library.ts";
import { cut } from "../src/utils/pokemon.ts";
import { crc32 } from "node:zlib";
const save = {
  title: "Johto · 水 🌿",
  members: team,
  activity: [{ id: crypto.randomUUID(), text: "Pip → Pío" }],
};
test("schema 1 round trips Unicode, large boxes, and sliced buffers", () => {
  for (const size of [0, 6, 546, 1000, 8192]) {
    const data = {
      ...save,
      members: Array.from({ length: size }, (_, i) => ({
        ...team[i % 6],
        id: "#" + i,
        name: "フシギ🌱" + i,
        slot: i < 6 ? i + 1 : 0,
      })),
    };
    const bytes = encodeSave(data);
    assert.equal(Buffer.from(bytes.subarray(0, 8)).toString("hex"), "4e5a4c4b01000000");
    assert.equal(crc32(bytes.subarray(16)), new DataView(bytes.buffer).getUint32(12, true));
    const padded = new Uint8Array(bytes.length + 3);
    padded.set(bytes, 3);
    assert.deepEqual(decodeSave(padded.subarray(3)), data);
  }
});
test("schema 1 rejects unknown versions, invalid entries, truncation and corruption", () => {
  const bytes = encodeSave(save);
  for (let i = 0; i < bytes.length; i++) {
    assert.throws(() => decodeSave(bytes.subarray(0, i)));
    const bad = bytes.slice();
    bad[i] ^= 1;
    assert.throws(() => decodeSave(bad));
  }
  assert.throws(() => decodeSave(new Uint8Array(maxBytes + 1)));
  for (const bad of [
    { level: 256 },
    { name: "a\0b" },
    { name: "\ud800" },
    { slot: 7 },
    { slot: 2 },
    { id: team[1].id },
  ])
    assert.throws(() => encodeSave({ ...save, members: [{ ...team[0], ...bad }, team[1]] }));
});

test("UUID keys pack losslessly while mixed keys keep their spelling", () => {
  const members = team.map((m) => ({ ...m, id: crypto.randomUUID() }));
  const packed = encodeSave({ ...save, members });
  assert.deepEqual(decodeSave(packed), { ...save, members });
  members[0].id = members[0].id.toUpperCase().replace(/^./, "A");
  const mixed = encodeSave({ ...save, members });
  assert.equal(mixed.length - packed.length, 21 * members.length);
  assert.deepEqual(decodeSave(mixed), { ...save, members });
});

test("journal-only saves switch JSON layouts only when extended members require it", () => {
  const base = { ...save, game: "red", boxes: [{ id: "0", name: "Box" }], journal: [] };
  for (const [level, version, tail] of [[100, 4, "[]"], [101, 6, '{"details":[],"journal":[]}']]) {
    const data = { ...base, members: [{ ...team[0], level }] };
    const bytes = encodeSave(data);
    assert.equal(bytes[4], version);
    assert.equal(Buffer.from(bytes).toString().split("\0").at(-1), tail);
    assert.deepEqual(decodeSave(bytes), data);
    bytes[4] = version === 4 ? 6 : 4;
    assert.throws(() => decodeSave(bytes));
  }
});

test("a fixed schema 1 file stays readable across app releases", () => {
  const file = Buffer.from(
    "4e5a4c4b0100000028000000e0de87a3010000800301526564007069700050696467657900506970",
    "hex",
  );
  const expected = {
    title: "Red",
    members: [{ id: "pip", species: "Pidgey", name: "Pip", level: 3, slot: 1 }],
    activity: [],
  };
  assert.deepEqual(decodeSave(file), expected);
  assert.deepEqual(Buffer.from(encodeSave(expected)), file);
});

test("packed and text ID columns decode independently across all CRC tails", () => {
  const packed = team.map((member) => ({ ...member, id: crypto.randomUUID() }));
  const textActivity = [{ id: "a".repeat(36), text: "Run started" }];
  for (const members of [team, packed]) {
    for (const activity of [save.activity, textActivity]) {
      for (let length = 1; length <= 8; length++) {
        const example = { title: "a".repeat(length), members, activity };
        const bytes = encodeSave(example);
        const padded = new Uint8Array(bytes.length + 7);
        padded.set(bytes, 3);
        assert.equal(new DataView(bytes.buffer).getUint32(12, true), crc32(bytes.subarray(16)));
        assert.deepEqual(decodeSave(padded.subarray(3, 3 + bytes.length)), example);
      }
    }
  }
});

test("packed IDs still enforce uniqueness and field checks even with a valid checksum", () => {
  const members = team.map((member) => ({ ...member, id: crypto.randomUUID() }));
  const idStart = 20 + members.length * 2;
  const textStart = idStart + (members.length + save.activity.length) * 16;
  for (const change of [
    (b) => b.copyWithin(idStart + 16, idStart, idStart + 16),
    (b) => {
      b[20] = 101;
    },
    (b) => {
      b[21] = b[23];
    },
    (b) => {
      b[textStart] = 0xff;
    },
    (b) => {
      b[textStart] = 1;
    },
  ]) {
    const bytes = encodeSave({ ...save, members });
    change(bytes);
    new DataView(bytes.buffer).setUint32(12, crc32(bytes.subarray(16)), true);
    assert.throws(() => decodeSave(bytes));
  }
});

test("schema 2 preserves the game ID with packed or text keys and rejects mismatched layouts", () => {
  for (const members of [team, team.map((m) => ({ ...m, id: crypto.randomUUID() }))]) {
    const data = { ...save, members, game: "black-2" };
    const bytes = encodeSave(data);
    assert.equal(bytes[4], 2);
    assert.deepEqual(decodeSave(bytes), data);
    for (const version of [1, 3]) {
      bytes[4] = version;
      assert.throws(() => decodeSave(bytes));
    }
  }
  assert.throws(() => encodeSave({ ...save, game: "bad game" }));
});

test("schema 3 preserves empty and named boxes with compact per-member references", () => {
  const boxes = [{ id: "0", name: "Reserve" }, { id: crypto.randomUUID(), name: "Champs 🏆" }];
  const data = {
    ...save, game: "blue", boxes,
    members: team.map((m) => ({ ...m, slot: 0, box: boxes[1].id })),
  };
  const bytes = encodeSave(data);
  assert.equal(bytes[4], 3);
  assert.equal(bytes[20], 2);
  assert.equal(bytes[22], 7);
  assert.deepEqual(decodeSave(bytes), data);
  const extra = Array.from({ length: 248 }, (_, i) => ({ id: crypto.randomUUID(), name: "Box " + i }));
  const full = { ...data, boxes: [...boxes, ...extra], members: [
    team[0], { ...team[1], slot: 0 }, { ...team[2], slot: 0, box: extra.at(-1).id },
  ] };
  assert.deepEqual(decodeSave(encodeSave(full)), full);
  for (const invalid of [
    { boxes: [] }, { boxes: [boxes[0], boxes[0]] }, { boxes: [boxes[0]] },
    { boxes: [...boxes, { id: crypto.randomUUID(), name: " " }] },
    { members: [{ ...team[0], box: boxes[1].id }] },
  ]) assert.throws(() => encodeSave({ ...data, ...invalid }));
  bytes[22] = 8;
  new DataView(bytes.buffer).setUint32(12, crc32(bytes.subarray(16)), true);
  assert.throws(() => decodeSave(bytes));
});

test("schema 6 stores sparse Pokémon details and preserves an optional journal", () => {
  const data = {
    ...save,
    game: "red",
    boxes: [{ id: "0", name: "Box" }],
    members: [
      team[0],
      {
        ...team[1],
        name: "Long nickname for a hack",
        level: 255,
        details: { shiny: "1", type1: "Sound", notes: "First\nSecond 🐦", "HP IV": "42" },
      },
    ],
  };
  for (const run of [data, { ...data, journal: [] }]) {
    const bytes = encodeSave(run);
    assert.equal(bytes[4], 6);
    assert.deepEqual(decodeSave(bytes), run);
    const bad = Buffer.from(bytes);
    const index = bad.indexOf("[[1,");
    assert.ok(index > 0);
    bad[index + 2] = 57;
    bad.writeUInt32LE(crc32(bad.subarray(16)), 12);
    assert.throws(() => decodeSave(bad));
  }
  for (const details of [null, [], { extra: {} }, { shiny: "0" }, { unknown: "test" }])
    assert.throws(() => encodeSave({ ...data, members: [{ ...team[0], details }] }));
  const high = { ...data, members: [{ ...team[0], level: 101 }] };
  assert.deepEqual(decodeSave(encodeSave(high)), high);
});

test("schema 7 preserves custom rosters and rules without sync metadata", () => {
  const base = { ...save, game: "firered", boxes: [{ id: "0", name: "Box 1" }] };
  const customGame = { name: "Radical Red", gen: 9 };
  const rules = { enabled: ["dupes", "caps"], notes: "No gifts\nOne trade" };
  for (const config of [{ customGame }, { rules }, { customGame, rules, journal: [] }]) {
    const data = { ...base, ...config };
    const bytes = encodeSave({ ...data, rulesVersion: crypto.randomUUID() });
    assert.equal(bytes[4], 7);
    assert.deepEqual(decodeSave(bytes), data);
    bytes[4] = 6;
    assert.throws(() => decodeSave(bytes));
  }
  for (const gen of [0, 10, "9", 1.5])
    assert.throws(() => encodeSave({ ...base, customGame: { ...customGame, gen } }));
  for (const bad of [null, {}, { ...rules, enabled: ["caps", "caps"] }, { ...rules, notes: "x".repeat(2001) }])
    assert.throws(() => encodeSave({ ...base, rules: bad }));
});

test("box backgrounds and styles coexist with custom checklists", () => {
  const style = { background: "https://example.org/beach.png", inheritFrom: "Dead" };
  const snapshot = {
    ...save, game: "red", boxes: [{ id: "0", name: "Graveyard", style }],
    rules: { enabled: [], notes: "No trading", unchecked: [0] },
  };
  const bytes = encodeSave(snapshot);
  assert.equal(bytes[4], 10);
  assert.deepEqual(decodeSave(bytes), snapshot);
  bytes[4] = 9;
  assert.throws(() => decodeSave(bytes));
  for (const bad of ["unknown", "data:,x", "https://user:password@example.org", "javascript:void(0)"]) {
    style.background = bad;
    assert.throws(() => encodeSave(snapshot));
  }
});

test("a title cut through an emoji still saves, and new ones are refused", () => {
  const id = crypto.randomUUID();
  const broken = "Copy of 🔥".slice(0, -1);
  assert(!validTitle(broken));
  const run = createRun({ action: "create", id, title: "Fire 🔥" });
  assert.throws(() => command(run, { action: "rename", title: broken }), { status: 422 });
  // Runs from before the check can still be exported, backed up and copied.
  const old = { ...run, title: broken };
  assert.equal(decodeSave(encodeSave(old)).title, "Copy of \uFFFD");
  assert.equal(command(old, { action: "copy" }).title, "Copy of \uFFFD");
  assert.equal(cut("🔥".repeat(40), 63), "🔥".repeat(31));
});
