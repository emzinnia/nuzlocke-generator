import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { openGameSave } from "../src/game-save.ts";
import { dexNumber } from "../src/dex.ts";
import { createRun } from "../src/library.ts";
import { decodeSave, encodeSave } from "../src/save.ts";

// Real saves, from the original generator's own tests.
export const file = (name) => new Uint8Array(gunzipSync(readFileSync(new URL(`./game-saves/${name}.sav.gz`, import.meta.url))));
const member = (change, name) => change.copy.members.find((m) => m.name === name || m.species === name);

test("saves from every generation become runs with their party, boxes and trainer", async () => {
  // Game, party, boxed, trainer, ID, money, time played.
  const saves = {
    red: ["red", 6, 161, "RoC", "03308", "500000", "3:53:18"],
    yellow: ["yellow", 6, 5, "ASH", "63548", "175", "6:46:54"],
    gold: ["gold", 6, 144, "GOLD", "62324", "103530", "50:00:30"],
    crystal: ["crystal", 5, 18, "AJDNNW", "47901", "10711", "316:56:40"],
    ruby: ["ruby", 6, 27, "Noky", "03760", "37414", "187:08:03"],
    firered: ["firered", 6, 414, "RoC", "30706", "500000", "34:34:31"],
    heartgold: ["heartgold", 6, 41, "Ethan", "49535", "235615", "14:42:32"],
    black: ["black", 6, 659, "RoC", "03613", "9998099", "55:56:26"],
    "black-2": ["black-2", 6, 706, "RoC", "35370", "9999999", "66:51:23"],
  };
  for (const [name, [game, party, boxed, trainer, id, money, time]] of Object.entries(saves)) {
    const save = await openGameSave(file(name));
    const run = save.read();
    assert.deepEqual([save.game, run.party, run.boxed], [game, party, boxed], name);
    const { trainer: t, copy } = run.change;
    assert.deepEqual([t.name, t.id, t.money, t.time], [trainer, id, money, time], name);
    for (const m of copy.members) assert(dexNumber(m.species), name + ": " + m.species);
    // It saves and loads like any other run.
    assert.equal(decodeSave(encodeSave(createRun(run.change))).members.length, party + boxed);
  }
});
test("details the older parsers missed are read from the save", async () => {
  // Boxed Pokémon in Gen III and IV store only experience, which gives a higher level than they were met at.
  const ruby = (await openGameSave(file("ruby"))).read().change;
  assert(ruby.copy.members.filter((m) => !m.slot).some((m) => m.level > Number(m.details.metLevel)));
  // Caught in Ruby itself, so no origin is noted and each area is used.
  assert(ruby.copy.members.every((m) => !m.details.origin));
  assert(ruby.copy.journal.filter((e) => e.kind === "catch").length > 10);
  assert.equal(ruby.copy.journal.filter((e) => e.kind === "win").length, 8);
  // Its type and unchanged name aren't recorded as edits.
  const red = (await openGameSave(file("red"))).read().change;
  assert.equal(member(red, "Charizard").name, "Charizard");
  assert(red.copy.members.every((m) => m.name !== "NIDORAN"));
  assert.equal(member(red, "Charizard").details.type1, undefined);
});
test("the version can be chosen, or read from the file's name", async () => {
  assert.equal((await openGameSave(file("red"), { fileName: "Pokemon Blue.sav" })).game, "blue");
  assert.equal((await openGameSave(file("ruby"), { fileName: "sapphire.srm" })).game, "sapphire");
  const silver = await openGameSave(file("gold"), { game: "silver", fileName: "gold.sav" });
  assert.equal(silver.game, "silver");
  assert.equal(silver.read().change.game, "silver");
});
test("each PC box goes where it's sent", async () => {
  const save = await openGameSave(file("red"));
  assert.equal(save.boxes.length, 10);
  const [one, two, three, four] = save.boxes;
  const { change, notes, boxed } = save.read({ 1: "Dead", 2: "own", 3: "skip", 4: "Champs" });
  const named = Object.fromEntries(change.copy.boxes.map((b) => [b.name, b.id]));
  const inside = (name) => change.copy.members.filter((m) => !m.slot && (m.box ?? "0") === named[name]).length;
  assert.deepEqual([inside("Dead"), inside("Box 2"), inside("Champs")], [one.count, two.count, four.count]);
  assert.equal(boxed, 161 - three.count);
  assert.match(notes[0], new RegExp(`^${three.count} Pokémon left out with 1 box`));
});
test("footers are ignored, and other files are refused", async () => {
  const footed = new Uint8Array(0x8000 + 48);
  footed.set(file("red"));
  assert.equal((await openGameSave(footed)).game, "red");
  const source = file("red");
  await openGameSave(source);
  assert.deepEqual(source, file("red"), "the file given is left alone");
  const damaged = file("red");
  damaged[0x2600] ^= 1;
  await assert.rejects(openGameSave(damaged), /choose it/);
  assert.equal((await openGameSave(damaged, { game: "red" })).read().party, 6);
  await assert.rejects(openGameSave(new Uint8Array(100)), /too small/);
  for (const size of [0x8000, 0x20000, 0x80000]) for (const fill of [0, 255]) await assert.rejects(openGameSave(new Uint8Array(size).fill(fill)), Error, size + " " + fill);
  await assert.rejects(openGameSave(file("ruby"), { game: "red" }), /size/);
  await assert.rejects(openGameSave(file("ruby"), { game: "scarlet" }), /can’t be read yet/);
});
