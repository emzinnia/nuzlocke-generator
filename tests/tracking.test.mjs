import test from "node:test";
import assert from "node:assert/strict";
import { command } from "../src/api.ts";
import { openGameSave } from "../src/game-save.ts";
import { changedRun, createRun, conflicts } from "../src/library.ts";
import { inverse, reversed } from "../src/reverse.ts";
import { decodeSave, encodeSave } from "../src/save.ts";
import { readTrackedSave, reviewSave } from "../src/tracking/save.ts";
import { trackCommand } from "../src/tracking/command.ts";
import { gameFile, goldEggSave, unovaSave } from "./gym-save.mjs";

const file = (name) => new Uint8Array(gameFile(name));
const read = async (name) => createRun((await openGameSave(file(name))).read().change);
const withHp = (n) => {
  const bytes = file("yellow");
  bytes[0x2f35] = 0;
  bytes[0x2f36] = n;
  bytes[0x3523] = ~bytes.slice(0x2598, 0x3523).reduce((a, b) => a + b, 0) & 255;
  return bytes;
};

test("save tracking reads real HP from the party across five generations, with no loss from an ordinary box", async () => {
  for (const [game, hp] of Object.entries({ red: 357, gold: 365, ruby: 209, heartgold: 237, black: 305 })) {
    const run = await read(game);
    const p = await readTrackedSave(run, file(game));
    assert.equal(p.party[0].hp, hp);
    assert.deepEqual(p.candidates, []);
    assert.equal(p.hasChanges, false);
  }
});

test("a 0 HP Gold egg and eggs in both PC banks stay out of losses until they hatch", async () => {
  const bytes = goldEggSave({ boxed: true });
  const save = await openGameSave(bytes);
  const run = createRun(save.read().change);
  const shells = run.members.filter(m => m.details.egg);
  assert.equal(shells.length, 3);
  const egg = shells.find(m => m.slot);
  const checked = await readTrackedSave(run, bytes, { boxes: { 1: "Dead", 8: "Dead" } });
  assert.equal(checked.party[4].member, egg.id);
  assert.equal(checked.party[4].hp, undefined);
  assert.equal(checked.party[4].maxHp, undefined);
  assert.equal(checked.candidates.length, 13 + 14 - 2);
  for (const { id } of shells) {
    assert(!checked.candidates.some(c => c.member === id));
    assert.throws(() => command(run, { ...checked.command, deaths: [{ member: id }] }), /unhatched egg/);
  }
  const hatch = await readTrackedSave(run, goldEggSave({ boxed: true, hatched: true, nickname: "FIN", hp: 17 }));
  assert.equal(hatch.party[4].member, egg.id);
  assert.equal(hatch.party[4].hp, 17);
  assert.deepEqual(hatch.candidates, []);
  assert.ok(hatch.changed.find(m => m.id === egg.id).changes.includes("hatched"));
  const edit = command(run, hatch.command);
  const after = changedRun(run, edit);
  const m = after.members.find(m => m.id === egg.id);
  assert.deepEqual([m.details.egg, m.name, m.species], [undefined, "FIN", "Magikarp"]);
  assert.equal(reversed(after, inverse(run, after, edit)).members.find(m => m.id === egg.id).details.egg, "1");
});

test("the Gen II egg marker also applies to Silver and Crystal, including the active box", async () => {
  for (const [game, party, active, end, checksum] of [
    ["silver", 0x288a, 0x2d6c, 0x2d69, 0x2d69],
    ["crystal", 0x2865, 0x2d10, 0x2b83, 0x2d0d],
  ]) {
    const bytes = gameFile(game === "silver" ? "gold" : game);
    bytes[party + 1] = 0xfd;
    bytes[active + 2] = 0xfd;
    bytes.writeUInt16LE(bytes.subarray(0x2009, end).reduce((s, b) => s + b, 0) & 0xffff, checksum);
    const save = await openGameSave(bytes, { game });
    const { change, signals } = save.observe();
    assert.equal(change.copy.members[0].details.egg, "1");
    const box = signals.filter(s => s.box === 1);
    assert.equal(box[0].egg, false);
    assert.equal(box[1].egg, true);
    const run = createRun(change);
    const preview = await readTrackedSave(run, bytes, { boxes: { 1: "Dead" } });
    assert.equal(preview.candidates.length, box.length - 1);
  }
});

test("an actual Pokémon named EGG can faint and an egg with a different name cannot", async () => {
  for (const [hatched, nickname] of [[false, "FIN"], [true, undefined]]) {
    const bytes = goldEggSave({ hatched, nickname });
    const run = createRun((await openGameSave(bytes)).read().change);
    const mon = run.members.find(m => m.slot === 5);
    assert.equal(mon.name, nickname ?? "EGG");
    assert.equal(!!mon.details.egg, !hatched);
    const preview = await readTrackedSave(run, bytes);
    assert.deepEqual(preview.candidates.map(c => c.member), hatched ? [mon.id] : []);
  }
});

test("a zero-HP save proposes a loss, then a heal cannot revive or duplicate it", async () => {
  const run = await read("yellow");
  const bytes = withHp(0);
  const p = await readTrackedSave(run, bytes);
  const member = run.members.find((m) => m.slot === 1).id;
  assert.equal(p.candidates[0].member, member);
  assert.equal(p.party[0].hp, 0);
  assert.equal(p.hasChanges, false);
  const input = { ...p.command, deaths: [{ member, cause: "Poison" }] };
  const edit = command(run, input);
  const after = changedRun(run, edit);
  assert.equal(after.journal.at(-1).causes[member], "Poison");
  assert.equal(after.members.find((m) => m.id === member).slot, 0);
  assert.equal(decodeSave(encodeSave(after)).journal.at(-1).causes[member], "Poison");
  assert.throws(() => command(after, input), /changed/);
  const again = await readTrackedSave(after, file("yellow"));
  assert.equal(again.candidates.length, 0);
  assert(!again.command.members?.some((m) => m.id === member));
  assert.equal(again.party[0].fallen, true);
  assert.throws(() => command(after, { ...again.command, deaths: input.deaths }), /already/);
  const undo = reversed(after, inverse(run, after, edit));
  assert.deepEqual({ ...undo, activity: [] }, { ...run, activity: [] });
});

test("a confirmed Gym casualty stays on the team that earned the badge", async () => {
  const inside = await openGameSave(unovaSave());
  const boxes = Object.fromEntries(inside.boxes.map((b) => [b.number, "skip"]));
  const run = createRun((await openGameSave(unovaSave({ badges: 0x3f }))).read(boxes).change);
  const { preview } = reviewSave(run, inside, boxes);
  const member = run.members[0].id;
  const edit = command(run, { ...preview.command, deaths: [{ member, cause: "Ice Beam", step: "Brycen" }] });
  const after = changedRun(run, edit);
  const victory = after.journal.find((e) => e.step === "Brycen");
  assert.deepEqual(victory.team.map((m) => m.member), run.members.map((m) => m.id));
  assert.deepEqual(victory.deaths, [member]);
  assert.equal(after.members[0].slot, 0);
  assert.deepEqual(reversed(after, inverse(run, after, edit)).journal, run.journal);
});

test("a death may share an imported win only by choice, and one undo restores the party and badge", async () => {
  const save = await openGameSave(file("ruby"));
  const run = createRun(save.read().change);
  const entry = run.journal.findLast((e) => e.kind === "win");
  run.journal = run.journal.filter((e) => e.id !== entry.id);
  const p = reviewSave(run, save, { 3: "Dead" }).preview;
  assert.equal(p.candidates.length, 3);
  const [a, b, c] = p.candidates.map((x) => x.member);
  assert.deepEqual(p.battles, [entry.step]);
  const edit = command(run, { ...p.command, deaths: [{ member: a, cause: "Surf", step: entry.step }, { member: b }] });
  const after = changedRun(run, edit);
  assert.deepEqual(after.journal.find((e) => e.step === entry.step).deaths, [a]);
  assert.deepEqual(after.journal.at(-1).deaths, [b]);
  assert.notEqual(after.members.find((m) => m.id === a).box, after.members.find((m) => m.id === c).box);
  const undo = reversed(after, inverse(run, after, edit));
  assert.deepEqual({ ...undo, activity: [] }, { ...run, activity: [] });
  const renamed = changedRun(run, command(run, { action: "rename", title: "My run" }));
  assert(conflicts(renamed, edit));
  assert.throws(() => command(renamed, p.command), /changed/);
  assert.throws(() => command(run, { ...p.command, deaths: [{ member: c, step: "Unseen" }] }), /battle/);
  assert.throws(() => command(run, { ...p.command, deaths: [{ member: a }, { member: a }] }));
});

test("tracking rejects mismatched trainers, malformed files and ambiguous destination inputs", async () => {
  const run = await read("ruby");
  await assert.rejects(readTrackedSave(run, file("gold")), /Ruby/);
  await assert.rejects(readTrackedSave(run, file("ruby").slice(0, 3000)), /complete/);
  await assert.rejects(readTrackedSave(run, file("ruby"), { boxes: { 1: "Party" } }), /destination/);
  await assert.rejects(readTrackedSave({ ...run, trainer: { id: "00001" } }, file("ruby")), /another run/);
  const dead = run.boxes.find((b) => b.name === "Dead");
  const member = run.members[0].id;
  assert.throws(() => command(run, { ...trackCommand(run), members: [{ id: member, values: { slot: dead.id } }] }), /conflict/);
  assert.throws(() => command(run, { ...trackCommand(run), entries: [{ id: crypto.randomUUID(), kind: "death", step: "Dead", deaths: [member] }] }));
});

test("a different PID can’t take over a fallen or missing Pokémon’s record", async () => {
  const save = await openGameSave(file("ruby"));
  const run = createRun(save.read().change);
  const before = reviewSave(run, save, {});
  const original = before.preview.party[0];
  const sameName = {
    ...save,
    observe(boxes) {
      const copy = save.observe(boxes);
      copy.signals.find((s) => !s.box).key = "another";
      return copy;
    },
  };
  const later = reviewSave(run, sameName, {}, before.links);
  assert.notEqual(later.preview.party[0].member, original.member);
  assert(later.preview.missing.includes(original.name));
  assert(later.preview.added.includes(original.name));
  assert.equal(later.preview.candidates.length, 0);
});
