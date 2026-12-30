import assert from "node:assert/strict";
import { test } from "node:test";
import { openGameSave } from "../src/game-save.ts";
import { createRun } from "../src/library.ts";
import { moveList } from "../src/moves.ts";
import { createScript } from "../src/tracking/mgba-script.ts";
import { readMGBA, supportsMGBA } from "../src/tracking/mgba.ts";
import { validateFrame, readLive } from "../src/tracking/frame.ts";
import { linkOptions } from "../src/tracking/connection.ts";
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
