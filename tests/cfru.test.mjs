import assert from "node:assert/strict";
import test from "node:test";
import { openGameSave } from "../src/game-save.ts";
import { levelAt, readGbaHack } from "../src/rom/cfru.ts";
import { cfruSections } from "../src/rom/sections.ts";
import { createRun } from "../src/library.ts";
import { decodeSave, encodeSave } from "../src/save.ts";
import { trackedSave, reviewSave } from "../src/tracking/save.ts";
import { odysseyFixture, redFixture, sectorAt } from "./cfru-fixture.mjs";
import { gameFile } from "./gym-save.mjs";

const game = "radical-red";

test("Radical Red requires explicit selection and reads both modes with the same cartridge IDs", async () => {
  const bytes = redFixture();
  const original = bytes.slice();
  await assert.rejects(openGameSave(bytes, { fileName: "Radical Red Hardcore.sav" }), /Choose the hack/);
  for (const game of ["radical-red", "radical-red-hardcore"]) {
    const save = await openGameSave(Buffer.concat([bytes, Buffer.alloc(16)]), { game });
    const { change, notes } = save.read();
    assert.match(notes[0], /4.1/);
    assert.match(notes[1], /20–22/);
    assert.equal(save.importOnly, undefined);
    const run = decodeSave(encodeSave(createRun(change)));
    assert.equal(run.game, game);
    assert.deepEqual(run.trainer, { id: "00007", name: "LEAF", time: "6:12:34" });
    const [first, second, boxed] = run.members;
    assert.deepEqual([first.species, first.name, first.level, first.slot], ["Chillet", "FROST", 12, 1]);
    assert.deepEqual([second.species, second.name, second.details.ability], ["Bulbasaur", "Bulbasaur", "Chlorophyll"]);
    assert.deepEqual([first.details.met, first.details.metLevel, first.details.nature, first.details.ability],
      ["Route 1", "3", "Hardy", "Refrigerate"]);
    assert.deepEqual([first.details["HP Stat"], first.details["SpD EV"], first.details["Spe IV"]], ["37", "20", "31"]);
    assert.deepEqual([boxed.species, boxed.details.form, boxed.details.ability, boxed.level], ["Vulpix", "Alolan", "Snow Warning", 10]);
    for (const m of [first, boxed])
      assert.deepEqual([1, 2, 3, 4].map(i => m.details["move" + i]), ["Tackle", "Thunderbolt", "Hypnosis", "Smite"]);
    assert.ok(!run.journal?.some(e => e.kind === "win"));
    assert.deepEqual(save.boxes.map(b => b.number), [3, 19, 20, 23, 25]);
    const mapped = save.read({ 3: "skip", 19: "own", 20: "Dead" });
    assert.equal(mapped.boxed, 4);
    assert.equal(mapped.change.copy.members.length, 6);
    assert.match(mapped.notes[0], /1 box/);
    assert.equal(save.read().change.copy.members.length, 7);
    assert.ok(!JSON.stringify(run).includes("gba-"));
    const { signals } = save.observe();
    assert.equal(signals[0].hp, 20);
    assert.equal(signals.at(-1).box, 25);
    assert.equal(signals.at(-1).hp, undefined);
    assert.equal(new Set(signals.map(s => s.key)).size, 7);
  }
  assert.deepEqual(bytes, original);
});

test("Radical Red joins all 750 PC positions including cross-section records and the separate last box", async () => {
  const bytes = redFixture({ slots: Array.from({ length: 750 }, (_, i) => i) });
  const file = await openGameSave(bytes, { game });
  assert.deepEqual(file.boxes.map(b => b.count), Array(25).fill(30));
  const { change, signals } = file.observe();
  assert.equal(new Set(signals.map(s => s.key)).size, 752);
  for (let n = 0; n < 750; n++) {
    const mon = change.copy.members[2 + n];
    assert.equal(mon.species, "Vulpix");
    assert.equal(mon.details.move4, "Smite");
    assert.equal(signals[n + 2].box, 1 + Math.floor(n / 30));
    assert.ok(signals[n + 2].key.endsWith("-" + (40000 + n)));
  }
  const run = decodeSave(encodeSave(createRun(change)));
  assert.equal(run.members.length, 752);
});

test("CFRU slot ordering handles wrap, checks every section and keeps shared boxes out of recovered data", async () => {
  for (const index of [0, 0x80000000, 0xffffffff]) {
    const fresh = readGbaHack(redFixture({ index }), game);
    assert.equal(fresh.pokemon[0].level, 12);
    assert.equal(fresh.recovered, false);
  }
  for (let id = 0; id < 14; id++) {
    const b = redFixture();
    b[sectorAt(id) + 24] ^= 1;
    const backup = await openGameSave(b, { game });
    assert.ok(backup.importOnly);
    assert.match(backup.warnings.join(" "), /incomplete/);
    assert.deepEqual(backup.boxes.map(box => box.number), [3, 19, 23, 25]);
    const run = createRun(backup.read().change);
    assert.equal(run.members[0].level, 7);
    await assert.rejects(trackedSave(run, b), e => e.status === 422 && /incomplete/.test(e.message));
    b[sectorAt((id + 1) % 14, 0) + 24] ^= 1;
    assert.equal(cfruSections(b), undefined);
  }
  for (const field of [0xff4, 0xff6, 0xff8, 0xffc]) {
    const b = redFixture();
    for (const n of [0, 1]) b[sectorAt(5, n) + field] ^= 1;
    assert.throws(() => readGbaHack(b, game), /14 section/);
  }
});

test("CFRU import rejects unknown species, inconsistent slots, stale reads and malformed data", async () => {
  for (const b of [gameFile("ruby"), new Uint8Array(131072), new Uint8Array(131071), new Uint8Array(131073)])
    await assert.rejects(openGameSave(b, { game }), /128 KiB|section/);
  for (const opts of [{ count: 0 }, { count: 7 }, { minutes: 60 }, { id: 252 }, { id: 0 }, { level: 0 },
    { level: 101 }, { hp: 38 }, { boxId: 2047 }])
    await assert.rejects(openGameSave(redFixture(opts), { game }));
  const moves = await openGameSave(redFixture({ badMove: true }), { game });
  assert.match(moves.read().notes.join(" "), /moves or items/);
  const bytes = redFixture({ hp: 0 });
  const save = await openGameSave(bytes, { game });
  const run = createRun(save.read().change);
  const review = reviewSave(run, save, { 3: "Dead" });
  assert.deepEqual(review.preview.candidates.map(c => c.reason), ["Saved at 0 HP", "In PC Box 3 · mapped to Dead"]);
  assert.ok(review.preview.candidates.every(c => !c.confirmed));
  assert.ok(review.preview.warnings.some(s => s.includes("20–22")));
  await assert.rejects(trackedSave(run, redFixture({ trainer: 245 })), e => e.status === 409);
});

test("native experience curves honor each level boundary even with truncated divisions", () => {
  for (const [index, last] of [1000000, 600000, 1640000, 1059860, 800000, 1250000].entries()) {
    assert.equal(levelAt(index, 0), 1);
    assert.equal(levelAt(index, last - 1), 99);
    assert.equal(levelAt(index, last), 100);
  }
  assert.equal(levelAt(3, 134), 4);
  assert.equal(levelAt(3, 135), 5);
  assert.equal(levelAt(0, 999), 9);
});

test("Odyssey keeps the two starters distinct and maps forms, moves and both ability slots in every mode", async () => {
  const bytes = odysseyFixture();
  const original = bytes.slice();
  await assert.rejects(openGameSave(bytes, { fileName: "Odyssey Hard.sav" }), /Choose the hack/);
  for (const game of ["odyssey", "odyssey-hard", "odyssey-picnic"]) {
    const save = await openGameSave(Buffer.concat([bytes, Buffer.alloc(16)]), { game });
    const { change, notes } = save.read();
    assert.equal(notes.length, 1);
    assert.match(notes[0], /Odyssey 4.1.1/);
    assert.deepEqual(save.boxes.map(b => b.number), [2, 4, 14]);
    const run = decodeSave(encodeSave(createRun(change)));
    assert.equal(run.game, game);
    assert.deepEqual(run.journal.slice(0, 2).map(e => [e.step, e.method, e.species, e.level]),
      [["Starter", "Starter", "Plusle", 5], ["Starter partner", "Gift", "Minun", 5]]);
    assert.ok(!run.journal.some(e => e.step === "Fibernia" || e.kind === "win"));
    assert.deepEqual(run.members.map(m => [m.species, m.details.form, m.details.ability]), [
      ["Plusle", undefined, "Plus"], ["Minun", undefined, "Minus"], ["Yggdreon", undefined, "Marvel Scale"],
      ["Farfetch'd", "Galar", "Scrappy"], ["Plusle", "Battle Bond", "Abyss Grace"], ["Probopass", undefined, "Levitate"],
    ]);
    assert.equal(run.members[2].details.move4, "Rock Hammer");
    assert.equal(run.members[2].details.gender, undefined);
    const reverse = await openGameSave(odysseyFixture({ reverse: true, secondAbility: false }), { game });
    const other = createRun(reverse.read().change);
    assert.equal(other.members[2].details.ability, "Radiance");
    assert.deepEqual(other.journal.slice(0, 2).map(e => e.species), ["Minun", "Plusle"]);
    assert.equal(save.read({ 2: "skip", 4: "skip" }).boxed, 1);
  }
  assert.deepEqual(bytes, original);
});

test("Odyssey joins 420 ordinary records and keeps a damaged slot separate", async () => {
  const game = "odyssey";
  const b = odysseyFixture({ slots: Array.from({ length: 420 }, (_, i) => i) });
  const save = await openGameSave(b, { game });
  assert.deepEqual(save.boxes.map(box => box.count), Array(14).fill(30));
  const { change, signals } = save.observe();
  for (let n = 0; n < 420; n++) {
    assert.equal(signals[3 + n].box, 1 + Math.floor(n / 30));
    assert.ok(signals[3 + n].key.endsWith("-" + (451 + n)));
  }
  const run = decodeSave(encodeSave(createRun(change)));
  assert.equal(run.members.length, 423);
  b[sectorAt(13) + 963] ^= 128;
  const backup = await openGameSave(b, { game });
  assert.equal(backup.read().boxed, 420);
  assert.equal(backup.read().change.copy.members[2].level, 6);
  assert.match(backup.importOnly, /incomplete/);
  assert.doesNotMatch(backup.warnings.join(" "), /20–22/);
  await assert.rejects(trackedSave(run, b), e => e.status === 422);
  for (const id of [0, 275, 276, 412, 65535])
    await assert.rejects(openGameSave(odysseyFixture({ id }), { game }), /unknown species/);
  await assert.rejects(openGameSave(redFixture(), { game }), /unknown species/);
  await assert.rejects(openGameSave(odysseyFixture(), { game: "radical-red" }), /unknown species/);
});
