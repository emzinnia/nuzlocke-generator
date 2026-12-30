import assert from "node:assert/strict";
import { test } from "node:test";
import { openGameSave } from "../src/game-save.ts";
import { createRun } from "../src/library.ts";
import { moveList } from "../src/moves.ts";
import { exampleLayout, exampleMemoryLayout, exampleSample } from "../src/rom/layout.mjs";
import { createScript } from "../src/tracking/mgba-script.ts";
import { readMGBA, supportsMGBA } from "../src/tracking/mgba.ts";
import { validateFrame, readLive } from "../src/tracking/frame.ts";
import { linkOptions } from "../src/tracking/connection.ts";
import { party, redFixture } from "./cfru-fixture.mjs";
import { cartridge, packet } from "./mgba-fixture.mjs";

test("the private mGBA reader binds only loopback, with a new token per origin-scoped download", () => {
  const origin = "https://v2.nuzlocke-generator.com";
  const a = createScript(origin);
  const b = createScript(origin, 12345);
  assert.equal(a.port, 47391);
  assert.notEqual(a.token, b.token);
  assert.match(a.token, /^[a-f0-9]{32}$/);
  assert.ok(a.script.includes('local origin = "' + origin + '"'));
  assert.ok(a.script.includes('local token = "' + a.token + '"'));
  assert.ok(b.script.includes("local port = 12345\n"));
  assert.match(a.script, /socket.bind\("127\.0\.0\.1", port\)/);
  assert.doesNotMatch(a.script, /emu:write|emu:set|emu:load|\bio\.|\bos\.|loadstring|socket.connect/);
  assert.match(a.script, /header\("authorization"\)/);
  assert.throws(() => createScript('http://example.com"\nprint("oops")'));
  for (const port of [null, 1023, 65536, 8080.5, "8000"]) assert.throws(() => createScript(origin, port));
  const opts = { source: "mgba", token: a.token };
  assert.deepEqual(linkOptions(opts), opts);
  for (const form of [{ player: "p1" }, { token: undefined }, { token: "bad" }, { run: "current" }, { host: "remote" }])
    assert.throws(() => linkOptions({ ...opts, ...form }));
  assert.equal(supportsMGBA({ game: "black" }), false);
  assert.equal(supportsMGBA({ game: "firered", customGame: { gen: 3 } }), false);
});

test("English GB, GBC and GBA packets agree with cartridge imports and skip eggs without shifting identities", async () => {
  for (const game of ["red", "yellow", "gold", "crystal", "ruby", "firered"]) {
    const saved = createRun((await openGameSave(cartridge(game), { game })).read().change);
    const expected = saved.members.filter((m) => m.slot && !m.details?.egg);
    const input = packet(game);
    if (game === "gold" || game === "crystal") input.badges = 0x820;
    const { frame, player } = await readMGBA({ game }, input);
    validateFrame(saved, frame);
    assert.equal(player, "00123");
    assert.deepEqual(frame.badges, input.badges === 5 ? [1, 3] : [6, 12]);
    assert.deepEqual(frame.party.map((m) => [m.name, m.species, m.level, m.moves]),
      expected.map((m) => [m.name, m.species, m.level, moveList(m.details)]), game);
    assert.equal(frame.party.length, game === "gold" ? input.count - 1 : input.count);
    assert.equal(new Set(frame.party.map((m) => m.key)).size, expected.length);
    assert.ok(frame.party.every((m) => m.hp > 0 && m.maxHp >= m.hp));
  }
});

test("mGBA Emerald layout reports an HP transition, does not infer losses from removal and rejects invalid snapshots", async () => {
  const data = { ...packet("ruby"), game: "emerald" }; // The two games share this party layout.
  const run = createRun({ action: "create", id: crypto.randomUUID(), game: "emerald", title: "Emulator", guided: true });
  const { frame: previous } = await readMGBA(run, data);
  const bytes = Buffer.from(data.data, "hex");
  bytes.writeUInt16LE(0, 86);
  const { frame } = await readMGBA(run, { ...data, data: bytes.toString("hex") });
  assert.equal(previous.party[0].hp, 209);
  assert.equal(frame.party[0].hp, 0);
  assert.equal(frame.party[0].key, previous.party[0].key);
  const review = readLive(run, { previous, frame });
  assert.deepEqual(review.battles, ["Roxanne", "Wattson"]);
  assert.deepEqual(review.candidates.map((c) => [c.reason, c.confirmed]), [["Fainted · 209 → 0 HP", true]]);
  assert.equal(readLive(run, { previous, frame: { ...frame, party: frame.party.slice(1) } }).candidates.length, 0);
  await assert.rejects(readMGBA({ game: "ruby" }, data), /doesn’t match/);
  await assert.rejects(readMGBA({ ...run, trainer: { id: "00124" } }, data), /trainer ID/);
  for (const bad of [{ count: 0 }, { count: 7 }, { data: "aa" }, { data: "zz".repeat(600) }, { badges: 256 }, { trainerId: -1 }, { script: "" }])
    await assert.rejects(readMGBA(run, { ...data, ...bad }));
  await assert.rejects(readMGBA({ game: "gold" }, { ...packet("gold"), count: 5 }));
});

test("a custom mGBA script reads just one declared GBA window without importing any user text", () => {
  const input = exampleMemoryLayout();
  const profile = { ...input, name: '"" console:log("no") --', species: { 1: "Hidden" } };
  const origin = "https://v2.nuzlocke-generator.com";
  const r = createScript(origin, 3456, profile);
  assert.equal(r.fileName, "nuzlocke-layout.lua");
  assert.match(r.script, /"AGB-TEST"/);
  assert.equal(r.script.match(/emu:read/g).length, 1);
  assert.match(r.script, /emu:readRange\(0x02000100, 72\)/);
  assert.match(r.script, /socket.bind\("127\.0\.0\.1", port\)/);
  assert.match(r.script, /header\("authorization"\)/);
  assert.match(r.script, /header\("origin"\)/);
  assert.doesNotMatch(r.script, /games =|Hidden|console:log\("no"\)|emu:write|emu:set|\bio\.|\bos\.|loadstring|socket.connect/);
  const settings = { source: "mgba", token: r.token, layout: profile };
  const detached = linkOptions(settings);
  profile.fields.level.at = 1;
  assert.equal(detached.layout.fields.level.at, 3);
  const iwram = { ...exampleMemoryLayout(), source: "iwram", address: "0x03007fb8" };
  assert.match(createScript(origin, 3456, iwram).script, /emu:readRange\(0x03007fb8, 72\)/);
  assert.throws(() => linkOptions({ source: "pokelink", layout: iwram }));
  assert.throws(() => linkOptions({ source: "custom", layout: iwram }));
  assert.throws(() => linkOptions({ ...settings, layout: exampleLayout() }));
  assert.throws(() => createScript(origin, 3456, exampleLayout()));
  for (const patch of [
    { source: "file" }, { source: "ram" }, { code: "A" }, { code: 'A"B-' }, { code: "ABCD\n" },
    { code: undefined }, { address: undefined }, { platform: "DS" }, { address: "0x0203ffb9" },
    { address: 0x01ffffff }, { address: 0x03000000 }, { address: "0x8000000" },
    { source: "iwram", address: 0x03007fb9 }, { source: "iwram", address: 0x02000000 },
    { bytes: 4097 }, { bytes: 0 }, { address: 0x04000000 }, { source: "rom" }, { code: ["TEST"] },
  ]) {
    const layout = { ...exampleMemoryLayout(), ...patch };
    assert.throws(() => createScript(origin, 3456, layout), e => e.status === 422);
    assert.throws(() => linkOptions({ ...settings, layout }), e => e.status === 422);
  }
});

test("custom live packets must match their game, region, start, exact length and trainer", async () => {
  const run = { game: "emerald", trainer: { id: "00007" }, customGame: { name: "Coast", gen: 4 } };
  const profile = exampleMemoryLayout();
  const data = Buffer.from(exampleSample()).toString("hex");
  const input = { source: "ewram", code: "TEST", address: 0x02000100, data };
  const sample = await readMGBA(run, input, profile);
  assert.deepEqual([sample.player, sample.run, sample.frame.party[0].hp, sample.frame.bench[0].species],
    ["7", "TEST", 19, "Wingull"]);
  assert.equal((await readMGBA(run, input, { ...profile, trainer: undefined })).player, "unknown");
  await assert.rejects(readMGBA({ ...run, trainer: { id: "4" } }, input, profile), e => e.status === 409);
  for (const row of [{ source: "iwram" }, { code: "BPRE" }, { data: data.slice(0, -1) }, { data: data + "00" },
    { data: data.replace("43", "vv") }, { address: 0x02000101 }, { count: 8 }, { data: [data] }])
    await assert.rejects(readMGBA(run, { ...input, ...row }, profile), e => e.status === 422);
});

test("mGBA has a private 4.1 reader for the two Radical Red modes with a build check and no PC or badge claims", async () => {
  const red = { game: "radical-red", trainer: { id: "7" } };
  const reader = createScript("http://localhost", 47391, undefined, "radical-red-4.1");
  assert.equal(reader.fileName, "nuzlocke-radical-red-41.lua");
  assert.match(reader.script, /0x080da23c.*0x09148bf0/);
  assert.match(reader.script, /0x09148930.*0x02029318/);
  assert.match(reader.script, /emu:readRange\(0x02024284, 100 \* count\)/);
  assert.doesNotMatch(reader.script, /0x0202402c|badges":|emu:write|emu:set|socket.connect/);
  assert.equal(supportsMGBA(red), true);
  assert.equal(supportsMGBA({ ...red, customGame: { name: "Other", gen: 4 } }), false);
  assert.equal(supportsMGBA({ game: "odyssey" }), false);
  const data = Buffer.alloc(300);
  party(data, 0, { id: 1375, pid: 10100 });
  party(data, 100, { id: 1, pid: 9821, nickname: "BULBASAUR", moves: [33] });
  party(data, 200, { id: 1, pid: 9856 });
  data[275] |= 0x40; // Egg
  const input = { game: "radical-red-4.1", count: 3, data: data.toString("hex"), trainerId: 7 };
  for (const game of ["radical-red", "radical-red-hardcore"]) {
    const { frame, player, run } = await readMGBA({ ...red, game }, input);
    assert.deepEqual([player, run, frame.game, frame.badges, frame.bench], ["00007", game, game, undefined, undefined]);
    assert.deepEqual(frame.party.map(m => [m.species, m.name]), [["Chillet", "FROST"], ["Bulbasaur", "Bulbasaur"]]);
    assert.deepEqual(frame.party[0].moves, ["Tackle", "Thunderbolt", "Hypnosis", "Smite"]);
    const save = await openGameSave(redFixture(), { game });
    const { change, signals } = save.observe();
    const saved = createRun(change);
    assert.deepEqual([frame.party[0].area, frame.party[0].metLevel, frame.party[0].level, frame.party[0].hp],
      [saved.members[0].details.met, 3, saved.members[0].level, signals[0].hp]);
    validateFrame(saved, frame);
  }
  await assert.rejects(readMGBA(red, packet("firered")), e => e.status === 409);
  await assert.rejects(readMGBA({ game: "firered" }, input));
  await assert.rejects(readMGBA({ ...red, trainer: { id: "00008" } }, input), e => e.status === 409);
  for (const patch of [{ data: input.data.slice(2) }, { data: "zz".repeat(300) }, { count: 1 }, { trainerId: -1 },
    { count: 2, data: input.data.slice(0, 200).repeat(2) }, { count: 1, data: input.data.slice(-200) }])
    await assert.rejects(readMGBA(red, { ...input, ...patch }), e => e.status === 422);
  for (const offset of [32, 34, 44, 86]) {
    const bad = Buffer.from(data);
    bad.writeUInt16LE(0xffff, offset);
    await assert.rejects(readMGBA(red, { ...input, data: bad.toString("hex") }), e => e.status === 422);
  }
});
