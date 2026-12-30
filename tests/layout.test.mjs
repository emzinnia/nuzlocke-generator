import assert from "node:assert/strict";
import test from "node:test";
import { checkLayout, decodeLayout, exampleLayout, exampleSample } from "../src/rom/layout.mjs";
import { command, newRun } from "../src/api.ts";
import { createRun, changedRun } from "../src/library.ts";
import { gameTracker } from "../src/tracking/controller.ts";
import { decodeSave, encodeSave } from "../src/save.ts";

const le = exampleLayout();
const sample = exampleSample();
test("the party layout round-trips without bytes and reports file positions, PC holes and badge bits", () => {
  assert.deepEqual(checkLayout(JSON.parse(JSON.stringify(le))), le);
  assert.deepEqual(checkLayout({ ...le, bytes: "0x48", start: "8" }), le);
  const b = new Uint8Array(84);
  b.set(sample, 12);
  const view = b.subarray(12);
  view[5] = 9;
  const { frame, fields, trainerId } = decodeLayout(view, le);
  assert.equal(trainerId, "7");
  assert.deepEqual(frame.badges, [1, 4]);
  assert.deepEqual(frame.party.map(m => [m.species, m.level, m.hp]), [["Mudkip", 8, 19], ["Lotad", 6, 14]]);
  assert.equal(frame.bench[0].species, "Wingull");
  assert.equal(frame.bench[0].hp, undefined);
  assert.deepEqual(fields.find(f => f.name === "Party 1 · id"), { name: "Party 1 · id", at: 8, hex: "16 01", value: 278 });
  assert.ok(!JSON.stringify(frame).includes("hex"));
  assert.deepEqual(exampleSample(), sample);
});

test("other byte orders, high bit masks, form and item lookups use cartridge IDs", () => {
  const b = sample.slice();
  b[4] = 1;
  b.set([0xff, 0xff, 0xff, 0xff, 0xa2, 3, 0, 5], 8);
  const big = {
    ...le, order: "be", check: undefined, boxes: undefined, fields: {
      id: { at: 0, width: 4 }, species: { at: 4, width: 1, mask: "0x0f" }, level: { at: 4, width: 1, mask: 240 },
      item: { at: 5, width: 1 }, move1: { at: 6, width: 2 },
    }, species: { 2: { name: "Eevee", form: "Reef" } }, items: { 3: "Berry" }, moves: { 5: "Water Pulse" },
  };
  const { frame, trainerId } = decodeLayout(b, big);
  assert.equal(trainerId, "1792");
  assert.deepEqual(frame.party[0], { key: "layout-1792--4294967295", species: "Eevee", form: "Reef", level: 10, item: "Berry", moves: ["Water Pulse"] });
  big.fields.id.mask = "0x80000000";
  assert.ok(decodeLayout(b, big).frame.party[0].key.endsWith("-1"));
  b[15] = 6;
  assert.throws(() => decodeLayout(b, big), /unmapped move/);
});

test("bad layouts and unsafe partial reads stop before producing a frame", () => {
  for (const extra of [
    { schema: 2 }, { script: "untrusted" }, { source: "rom" }, { limit: 0 }, { limit: 7 }, { start: -1 },
    { start: "0x100000000" }, { stride: 7 }, { count: { at: 9, width: 1 } }, { trainer: { at: 2, width: 3 } },
    { check: { at: 0, width: 2, mask: 9, value: 1 } }, { badges: le.count }, { boxes: { start: 55, slots: 2 } },
    { boxes: { start: 56, slots: 3 } }, { species: { 1: "Mudkip", "0x1": "Other" } },
    { fields: { ...le.fields, hp: undefined } }, { fields: { ...le.fields, owner: le.fields.id } },
    { fields: { ...le.fields, moves: [1] } }, { moves: { 1: "Pound" } }, { bytes: 0x1000001 },
  ]) assert.throws(() => checkLayout({ ...le, ...extra }), e => e.status === 422, JSON.stringify(extra));
  for (const [at, value] of [[0, 1], [4, 0], [4, 7], [10, 12], [11, 0], [12, 87], [16, 22], [66, 55]]) {
    const b = sample.slice();
    b[at] = value;
    assert.throws(() => decodeLayout(b, le), e => e.status === 422);
  }
  assert.throws(() => decodeLayout(sample.subarray(1), le), /72 bytes/);
});

function tracker(guest = false) {
  const initial = newRun({ game: "emerald", customGame: { name: "Test hack", gen: 3 } });
  const view = { run: createRun(initial) };
  const events = new EventTarget();
  const edit = change => { view.run = changedRun(view.run, change); events.dispatchEvent(new Event("change")); return true; };
  const { api } = gameTracker(() => view, { change: edit }, events, guest);
  api.configure({ automatic: true, deaths: "automatic" });
  return { view, edit, t: api };
}

test("file observations keep IDs through swaps and never infer a death or write from an invalid sample", async () => {
  const { t, view } = tracker();
  const profile = exampleLayout();
  const first = t.connectLayout(sample, profile);
  profile.fields.level.at = 99;
  assert.equal(view.run.members.length, 0);
  assert.throws(() => t.connectLayout(sample), e => e.status === 409);
  t.apply(first.pending.id);
  const id = view.run.members.find(m => m.species === "Mudkip").id;
  assert.equal(view.run.members.length, 3);
  assert.equal(t.connectLayout(sample).pending, undefined);
  const before = t.state();
  const changed = sample.slice();
  changed[2] = 4;
  assert.throws(() => t.connectLayout(changed), e => e.status === 409);
  assert.throws(() => t.connectLayout(sample.subarray(1)), /72 bytes/);
  assert.deepEqual(t.state(), before);
  const b = sample.slice();
  b.set(sample.subarray(8, 16), 16);
  b.set(sample.subarray(16, 24), 8);
  b[19] = 10;
  b[20] = 0;
  const next = t.connectLayout(b).pending;
  assert.ok(next);
  assert.equal(next.candidates[0].member, id);
  assert.equal(next.candidates[0].confirmed, false);
  assert.equal(view.run.members.find(m => m.id === id).level, 8);
  t.apply(next.id);
  const saved = decodeSave(encodeSave(view.run));
  const member = saved.members.find(m => m.id === id);
  assert.deepEqual([member.slot, member.level], [2, 10]);
  assert.ok(!JSON.stringify(saved).includes("layout-7-"));
  t.disconnect();
  assert.equal(t.state().connected, false);
  assert.throws(() => tracker(true).t.connectLayout(sample, le), e => e.status === 403);
});

test("a layout review respects stale edits, match corrections and the trainer on refresh", async () => {
  const { t, view, edit } = tracker();
  const first = t.connectLayout(sample, le);
  t.apply(first.pending.id);
  const before = view.run.members.find(m => m.species === "Mudkip").id;
  const b = sample.slice();
  b[11] = 12;
  const { pending } = t.connectLayout(b);
  const different = await t.rematch(pending.id, { 1: "new" });
  assert.notEqual(different.pending.party[0].member, before);
  const reset = await t.rematch(different.pending.id, {});
  assert.equal(reset.pending.party[0].member, before);
  edit(command(view.run, { action: "trainer", key: "notes", value: "My notes" }));
  assert.equal(t.state().pending.stale, true);
  assert.throws(() => t.apply(reset.pending.id), e => e.status === 409);
  const refreshed = await t.refresh();
  t.apply(refreshed.pending.id);
  assert.equal(view.run.trainer.notes, "My notes");
  edit(command(view.run, { action: "trainer", key: "id", value: "00008" }));
  assert.throws(() => t.connectLayout(b), e => e.status === 409);
  await assert.rejects(t.refresh(), e => e.status === 409);
  assert.equal(view.run.members.find(m => m.id === before).level, 12);
});
