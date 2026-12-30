import test from "node:test";
import assert from "node:assert/strict";
import { command, newRun } from "../src/api.ts";
import { changedRun, createRun } from "../src/library.ts";
import { gameTracker } from "../src/tracking/controller.ts";
import { readLive } from "../src/tracking/frame.ts";
import { openGameSave } from "../src/game-save.ts";
import { readTrackedSave } from "../src/tracking/save.ts";
import { redFixture } from "./cfru-fixture.mjs";
import { screenReview } from "../src/tracking/screen.ts";
import { trackingBase } from "../src/update.ts";
import { previewDefinition } from "../src/game-definition.ts";
import dex from "../data/example.dex.game.json" with { type: "json" };

function original() {
  const r = createRun(newRun({ game: "black", guided: true, starter: "Oshawott", starterProfile: { name: "Poppy" } }));
  return changedRun(r, command(r, { action: "set", field: "met", value: "Nuvema Town", member: r.members[0].id }));
}
const river = { key: "a", species: "Dewott", name: "River", level: 18, hp: 51, maxHp: 53 };
const pip = { key: "b", species: "Pidove", name: "Pip", level: 14, hp: 34, maxHp: 34 };
const use = (r, edit) => changedRun(r, command(r, edit));
function tracker(r = original()) {
  const view = { run: r };
  const changes = new EventTarget();
  const { api: t } = gameTracker(() => view, {
    change(edit) {
      view.run = changedRun(view.run, edit);
      changes.dispatchEvent(new Event("change"));
      return true;
    },
  }, changes, false);
  t.startLive({ source: "custom" });
  return { t, view };
}

test("a nickname mismatch offers a choice, preserves the member and carries a confirmed match through slot changes", async () => {
  const { t, view } = tracker();
  const id = view.run.members[0].id;
  const frame = { party: [river, pip] };
  const draft = t.push(frame).pending;
  assert.equal(draft.identities[0].row, 1);
  assert.equal(draft.identities[0].check, true);
  assert.match(draft.warnings.join(" "), /already be in this run/);
  assert.deepEqual(draft.matchOptions.Dewott, [id]);
  const before = structuredClone(view.run);
  const corrected = (await t.rematch(draft.id, { 1: id })).pending;
  assert.deepEqual(view.run, before);
  assert.equal(corrected.party[0].name, "Poppy");
  assert.deepEqual(corrected.added, ["Pip"]);
  assert.deepEqual(corrected.warnings, []);
  assert.throws(() => t.apply(draft.id), { status: 409 });
  await assert.rejects(t.rematch(draft.id, {}), { status: 409 });
  const first = t.apply(corrected.id);
  assert.equal(first.applied, 1);
  assert.equal(view.run.members.length, 2);
  const m = view.run.members.find((m) => m.id === id);
  assert.deepEqual([m.species, m.level, m.name, m.details.met], ["Dewott", 18, "Poppy", "Nuvema Town"]);
  const pending = t.push({ party: [pip, { ...river, hp: 0, level: 19 }] }).pending;
  assert.deepEqual(pending.candidates.map((c) => [c.member, c.name, c.confirmed]), [[id, "Poppy", true]]);
  t.apply(pending.id, [{ member: id, cause: "Retaliate" }]);
  assert.equal(view.run.journal.at(-1).causes[id], "Retaliate");
  assert.equal(view.run.members.length, 2);
  assert.equal(view.run.members[0].level, 19);
});

test("rematching a faint reassigns the loss and does not mutate the run until accepted", async () => {
  const r = original();
  const added = use(r, screenReview(r, trackingBase(r), [{ species: "Oshawott", name: "Clover", level: 5 }]).command);
  const [a, b] = added.members.map((m) => m.id);
  const { t, view } = tracker(added);
  const pair = { party: [{ ...river, name: "Poppy", hp: 0 }, { ...river, name: "Clover", key: "b" }] };
  const p = t.push(pair).pending;
  assert.equal(p.candidates[0].member, a);
  await assert.rejects(t.rematch(p.id, { 1: b, 2: b }), { status: 422 });
  const next = (await t.rematch(p.id, { 1: b, 2: a })).pending;
  assert.deepEqual(next.party.map((m) => m.member), [b, a]);
  assert.equal(next.candidates[0].member, b);
  assert.throws(() => t.apply(next.id, [{ member: a }]), { status: 422 });
  assert.deepEqual(view.run, added);
  t.apply(next.id, [{ member: b }]);
  assert.deepEqual(view.run.journal.at(-1).deaths, [b]);
  assert.equal(view.run.members[0].slot, 2);
  assert.equal(view.run.members[1].slot, 0);
});

test("resetting or skipping choices leaves previous bindings alone, while an explicit new record detaches an old key", async () => {
  const { t, view } = tracker();
  const [m] = view.run.members;
  const frame = { party: [{ ...river, name: "Poppy" }] };
  t.apply(t.push(frame).pending.id);
  const pending = (await t.refresh()).pending;
  const separate = (await t.rematch(pending.id, { 1: "new" })).pending;
  assert.notEqual(separate.party[0].member, m.id);
  const reset = (await t.rematch(separate.id, {})).pending;
  assert.equal(reset.party[0].member, m.id);
  t.skip((await t.rematch(reset.id, { 1: "new" })).pending.id);
  const next = t.push({ party: [{ ...river, level: 19 }] });
  assert.equal(next.party[0].member, m.id);
  const old = (await t.refresh()).pending;
  const different = (await t.rematch(old.id, { 1: "new" })).pending;
  t.apply(different.id);
  assert.equal(view.run.members.length, 2);
  const updated = t.push({ party: [{ ...river, level: 20 }] });
  assert.equal(updated.party[0].member, different.party[0].member);
  assert.deepEqual(view.run.members.map((m) => m.level), [19, 20]);
});

test("indistinguishable boxed Pokémon need review before an unchanged party can remember the wrong identity", async () => {
  const r = original();
  const ids = [crypto.randomUUID(), crypto.randomUUID()];
  for (const id of ids) r.members.push({ id, name: "Pip", species: "Pidove", level: 14, slot: 0,
    versions: { name: "", level: "", slot: "", species: "" } });
  const { t, view } = tracker(r);
  t.configure({ automatic: true, deaths: "automatic" });
  const party = [{ key: "starter", name: "Poppy", species: "Oshawott", level: 5 }];
  t.apply(t.push({ party }).pending.id);
  const bench = [pip, { ...pip, key: "c" }];
  const p = t.push({ party, bench }).pending;
  assert.equal(p.hasChanges, false);
  assert.match(p.warnings.join(" "), /Several Pokémon could match Pip/);
  const match = (await t.rematch(p.id, { 2: ids[1], 3: ids[0] })).pending;
  assert.deepEqual(match.warnings, []);
  t.apply(match.id);
  const after = t.push({ party, bench: [bench[1], { ...pip, dead: true, cause: "Poison" }] });
  assert.equal(after.pending, undefined);
  assert.deepEqual(view.run.journal.at(-1).deaths, [ids[1]]);
});

test("correcting a Radical Red PC match preserves the edition warnings and unknown badges", async () => {
  const bytes = redFixture();
  for (const game of ["radical-red", "radical-red-hardcore"]) {
    const r = createRun((await openGameSave(bytes, { game })).read().change);
    // These Vulpix have identical IVs. The editor's order can differ from the PC.
    r.members = [...r.members.slice(0, 2), ...r.members.slice(2).reverse()];
    const boxes = { 25: "Dead" };
    const draft = await readTrackedSave(r, bytes, { boxes });
    assert.ok(draft.identities.every((row) => !row.check && r.members.find((m) => m.id === row.member)?.name === row.name));
    const a = draft.identities.find((m) => m.box === 23);
    const b = draft.identities.find((m) => m.box === 25);
    const matches = { [a.row]: b.member, [b.row]: a.member };
    const result = await readTrackedSave(r, bytes, { boxes, matches });
    assert.equal(result.badgesRead, false);
    assert.deepEqual(result.battles, []);
    assert.ok(result.warnings.length);
    assert.deepEqual(result.candidates.map((m) => m.member), [a.member]);
    const after = use(r, { ...result.command, deaths: [{ member: a.member }] });
    assert.equal(after.members.length, r.members.length);
    assert.deepEqual(after.journal.at(-1).deaths, [a.member]);
  }
});

test("invalid, stale and unrelated matches cannot replace a teammate or a pinned evolution", async () => {
  const r = original(), id = r.members[0].id;
  for (const matches of [null, "all", [], { 0: id }, { 2: id }, { "1x": id }, { 1: true }, { 1: crypto.randomUUID() }])
    assert.throws(() => readLive(r, { frame: { party: [river] }, matches }), { status: 422 });
  assert.throws(() => readLive(r, { frame: { party: [pip] }, matches: { 1: id } }), { status: 422 });
  const { t, view } = tracker(r);
  const p = t.push({ party: [river] }).pending;
  view.run = use(view.run, { action: "set", member: id, field: "name", value: "New" });
  await assert.rejects(t.rematch(p.id, { 1: id }), { status: 409 });
  const custom = createRun(newRun({ ...previewDefinition(dex).choice, starter: "Glimfin", strict: true }));
  const frame = { party: [{ ...river, species: "Lumaray", name: "Luma" }] };
  const customId = custom.members[0].id;
  const preview = readLive(custom, { frame, matches: { 1: customId } });
  assert.equal(preview.party[0].member, customId);
  assert.equal(use(custom, preview.command).members[0].species, "Lumaray");
});
