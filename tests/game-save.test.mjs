import { test } from "node:test";
import assert from "node:assert/strict";
import { crc16, gameFile, unovaSave } from "./gym-save.mjs";
import { platinumFixture } from "./platinum-fixture.mjs";
import { editionNote, platinumHacks, platinumMember } from "../src/hack-save.ts";
import { openGameSave } from "../src/game-save.ts";
import { dexNumber } from "../src/dex.ts";
import { createRun } from "../src/library.ts";
import { resultEvents } from "../src/result-events.ts";
import { decodeSave, encodeSave } from "../src/save.ts";

// Real saves, from the original generator's own tests.
export const file = (name) => new Uint8Array(gameFile(name));
const member = (change, name) => change.copy.members.find((m) => m.name === name || m.species === name);

test("a save in Icirrus Gym records the saved party only for an earned Freeze Badge", async () => {
  const bytes = unovaSave();
  const original = Buffer.from(bytes);
  const { change, notes } = (await openGameSave(bytes)).read({ 1: "skip", 2: "Dead" });
  assert.deepEqual(bytes, original);
  assert.ok(notes.some((line) => line.includes("Brycen")));
  const run = createRun(change);
  const wins = run.journal.filter((e) => e.kind === "win");
  assert.equal(wins.length, 7);
  assert.deepEqual(wins.filter((e) => e.team).map((e) => e.step), ["Brycen"]);
  const party = run.members.filter((m) => m.slot).sort((a, b) => a.slot - b.slot);
  const team = party.map(({ id, species, details }) => ({ member: id, species, gender: details.gender }));
  assert.equal(team.length, 6);
  assert.deepEqual(resultEvents(run).find((e) => e.badge === "Freeze").team, team);
  assert.deepEqual(decodeSave(encodeSave(run)).journal.find((e) => e.step === "Brycen").team, team);

  for (const options of [{ badges: 0x3f }, { map: 113 }, { map: 207 }, { map: 114, sequel: true }]) {
    const outside = (await openGameSave(unovaSave(options))).read();
    assert.ok(!outside.change.copy.journal.some((e) => e.team), JSON.stringify(options));
  }
});

test("Gym interiors distinguish versions, extra rooms and alternative leaders", async () => {
  for (const [game, map, leader] of [
    ["black", 7, "Cress"], ["white", 19, "Lenora"], ["black", 98, "Clay"],
    ["black", 121, "Drayden"], ["white", 121, "Iris"],
    ["black-2", 489, "Cheren"], ["white-2", 502, "Roxie"], ["white-2", 473, "Marlon"],
  ]) {
    const bytes = unovaSave({ map, badges: 0xff, sequel: game.endsWith("-2") });
    const { change } = (await openGameSave(bytes, { game })).read();
    assert.deepEqual(change.copy.journal.filter((e) => e.team).map((e) => e.step), [leader], game + " " + map);
  }
});

test("the Gym comes from the player's map across the earlier save layouts", async () => {
  const inside = async (bytes, leader) => {
    const run = createRun((await openGameSave(bytes)).read().change);
    const wins = resultEvents(run).filter((e) => e.team);
    assert.deepEqual(wins.map((e) => e.step), [leader]);
    assert.equal(wins[0].team.length, run.members.filter((m) => m.slot).length);
    return wins[0].team;
  };
  const red = gameFile("red");
  red[0x260a] = 0x36;
  const sum = (bytes) => bytes.reduce((a, b) => a + b, 0);
  red[0x3523] = ~sum(red.subarray(0x2598, 0x3523));
  await inside(red, "Brock");
  for (const [name, pos, end, checksum, map, leader] of [
    ["gold", 0x2868, 0x2d69, 0x2d69, 0x0a07, "Falkner"],
    ["crystal", 0x2843, 0x2b83, 0x2d0d, 0x0604, "Blaine"],
  ]) {
    const bytes = gameFile(name);
    bytes.writeUInt16BE(map, pos);
    bytes.writeUInt16LE(sum(bytes.subarray(0x2009, end)) & 0xffff, checksum);
    await inside(bytes, leader);
  }
  for (const [name, leader] of [["ruby", "Roxanne"], ["firered", "Koga"]]) {
    const bytes = gameFile(name);
    const at = Array.from({ length: 14 }, (_, i) => 0xe000 + i * 0x1000).find((i) => bytes.readUInt16LE(i + 0xff4) === 1);
    bytes.writeUInt16BE(0x0b03, at + 4);
    let total = 0;
    for (let i = 0; i < 3968; i += 4) total = (total + bytes.readUInt32LE(at + i)) >>> 0;
    bytes.writeUInt16LE((total + (total >>> 16)) & 0xffff, at + 0xff6);
    await inside(bytes, leader);
  }
  const hg = gameFile("heartgold");
  const general = hg.subarray(0x40000, 0x4f628);
  general.writeUInt16LE(396, 0x1234);
  general.writeUInt16LE(crc16(general.subarray(0, -16)), general.length - 2);
  const team = await inside(hg, "Pryce");
  assert.equal(team[1].shiny, "1");
});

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
test("Game Boy saves keep DVs and unsigned stat experience for the party and PC", async () => {
  const stats = (m, col) => ["HP", "Atk", "Def", "Spe", "SpA", "SpD"].map((s) => m.details[s + " " + col]);
  const yellow = (await openGameSave(file("yellow"))).read().change.copy.members;
  assert.deepEqual(stats(yellow[0], "IV"), ["0", "10", "14", "14", "10", "10"]);
  assert.deepEqual(stats(yellow[0], "EV"), ["475", "642", "470", "731", "430", "430"]);
  assert.deepEqual(stats(yellow.find((m) => !m.slot), "EV"), Array(6).fill("0"));
  const red = (await openGameSave(file("red"))).read().change.copy.members;
  assert.deepEqual(stats(red[0], "EV"), Array(6).fill("65535"));

  const gold = await openGameSave(file("gold"));
  const { change } = gold.observe();
  const members = decodeSave(encodeSave(createRun(change))).members;
  assert.deepEqual(stats(members[0], "IV"), ["13", "13", "5", "6", "13", "13"]);
  assert.deepEqual(stats(members[0], "EV"), ["4687", "63869", "57949", "4767", "42097", "42097"]);
  assert.equal(members.at(-1).slot, 0);
  assert.equal(members.at(-1).details["HP EV"], "6792");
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

test("Renegade Platinum needs an explicit edition, checks the layout and keeps visitors and Gym parties", async () => {
  const bytes = platinumFixture(47);
  const original = bytes.slice();
  const stock = await openGameSave(bytes, { fileName: "Renegade Platinum Classic.sav" });
  assert.equal(stock.game, "platinum");
  assert.ok(stock.read().notes.includes(editionNote));
  for (const game of platinumHacks) {
    const save = await openGameSave(Buffer.concat([bytes, Buffer.from("footer")]), { game });
    const { change, notes } = save.read();
    assert.ok(notes.includes(editionNote));
    const run = decodeSave(encodeSave(createRun(change)));
    assert.equal(run.game, game);
    assert.equal(run.members.length, 6);
    assert.deepEqual(run.members.map(m => m.details.origin).slice(0, 2), ["FireRed", "HeartGold"]);
    assert.deepEqual(run.journal.find(e => e.step === "Roark").team.map(m => m.species), ["Mewtwo", "Onix", "Meganium", "Crobat"]);
    assert.equal(save.read({ 1: "skip" }).change.copy.members.length, 4);
    for (const other of [file("heartgold"), file("black"), file("ruby"), new Uint8Array(bytes.length)])
      await assert.rejects(openGameSave(other, { game, fileName: "Platinum.sav" }), /Platinum/);
  }
  assert.deepEqual(bytes, original);
  await assert.rejects(openGameSave(bytes, { game: "radical-red" }), /can’t be read/);
});

test("both Platinum patches map all eleven replaced moves before comparing a party", () => {
  const moves = ["Horn Drill", "Submission", "Constrict", "Barrage", "Twister", "Luster Purge", "Mist Ball",
    "Sand Tomb", "Volt Tackle", "Brine", "Lunar Dance", "Surf", "Unknown"];
  const source = { gameOfOrigin: "Platinum", moves, item: "Loot Sack", met: "T.G. Eterna Bldg" };
  for (const game of platinumHacks) {
    const local = platinumMember(game, source);
    assert.deepEqual(local.moves, ["Drill Run", "Play Rough", "Icicle Crash", "Draining Kiss", "Hurricane",
      "Dazzling Gleam", "Disarming Voice", "Bulldoze", "Wild Charge", "Scald", "Moonblast", "Surf", "Unknown"]);
    assert.equal(local.item, "Prism Scale");
    assert.equal(local.met, "Team Galactic Eterna Building");
    assert.equal(local.gameOfOrigin, game.endsWith("classic") ? "Renegade Platinum Classic" : "Renegade Platinum");
    assert.equal(platinumMember(game, { gameOfOrigin: "Ruby" }).gameOfOrigin, "Ruby");
    assert.equal(source.moves[9], "Brine");
  }
});
