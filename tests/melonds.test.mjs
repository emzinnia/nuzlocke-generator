import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:net";
import { bridge, readParty } from "../src/tracking/melonds-bridge.mjs";
import { readMelonDS, supportsMelonDS } from "../src/tracking/melonds.ts";
import { linkOptions } from "../src/tracking/connection.ts";
import { validateFrame } from "../src/tracking/frame.ts";
import { dsGames, memory, stub, unovaBattle } from "./melonds-fixture.mjs";
import { gameFile } from "./gym-save.mjs";

test("the nine English DS layouts share the save reader and preserve sparse badge flags", async () => {
  for (const game of dsGames) {
    assert.ok(supportsMelonDS({ game }));
    const { read, ram, trainer } = await memory(game);
    if (game === "platinum") ram[trainer + 10] = 0x14;
    if (game === "heartgold") ram[trainer + 15] = 0x21;
    const packet = await readParty(read);
    assert.equal(packet.game, game);
    assert.equal(packet.battle, undefined);
    const { frame, player } = await readMelonDS({ game }, packet);
    assert.deepEqual(validateFrame({ game }, frame), frame);
    assert.equal(frame.party.length, 6);
    assert.equal(frame.bench, undefined);
    const lead = frame.party[0];
    const expected = game.endsWith("-2") ? ["35370", "Emboar", 331, "Quiet", "66:51:23"] :
      game === "black" || game === "white" ? ["03613", "Floatzel", 305, "Hardy", "55:56:26"] :
      ["49535", "Typhlosion", 237, "Lonely", "14:42:32"];
    assert.deepEqual([player, lead.species, lead.hp, lead.summary.nature, frame.time], expected);
    assert.equal(lead.summary["HP Stat"], String(lead.maxHp));
    assert.equal(lead.moves.length, 4);
    if (game === "platinum") assert.deepEqual(frame.badges, [3, 4]);
    if (game === "heartgold") assert.deepEqual(frame.badges, [1, 2, 3, 4, 5, 6, 7, 8, 9, 14]);
  }
});

test("bad game, trainer, layout, partial or duplicated party and invalid HP cannot become a DS reading", async () => {
  const game = "black", run = { game, trainer: { id: "3613" } };
  const { ram, party, read } = await memory(game);
  const packet = await readParty(read);
  await readMelonDS(run, packet);
  for (const other of [{ game: "white" }, { game, trainer: { id: "1" } }, { game, customGame: { name: "Hack" } }])
    await assert.rejects(readMelonDS(other, packet), e => e.status === 409);
  const { data } = packet;
  for (const bad of [
    { data: data.slice(2) }, { data: data.slice(0, 440).repeat(6) }, { data: "zz" + data.slice(2) },
    { data: data.slice(0, 28) + "f0f0" + data.slice(32) }, { count: 0 }, { count: 7 }, { badges: 256 },
    { game: "red" }, { time: "11:99:59" }, { trainerId: -1 }, { battle: [] }, { battle: data }, { repeat: data },
  ]) await assert.rejects(readMelonDS(run, { ...packet, ...bad }), e => e.status === 422);
  ram[party - 4] = 0;
  assert.deepEqual(await readParty(read), { waiting: "party" });
  ram.write("IRBJ", 0x3ffe0c);
  assert.deepEqual(await readParty(read), { waiting: "game" });
  const link = { source: "melonds", token: "a".repeat(32), port: 47392 };
  assert.deepEqual(linkOptions(link), link);
  for (const patch of [{ port: 80 }, { token: "" }, { token: undefined }, { player: "p1" }, { run: "current" }, { layout: {} }])
    assert.throws(() => linkOptions({ ...link, ...patch }), e => e.status === 422);
});

test("a transient Gen IV party update can use a second complete copy of the same record", async () => {
  const game = "platinum";
  const { party, read } = await memory(game);
  const expected = await readMelonDS({ game }, await readParty(read));
  let reads = 0;
  const packet = await readParty(async (address, size) => {
    const bytes = Buffer.from(await read(address, size));
    if (address === 0x02000000 + party + 2 * 236 && !reads++) bytes[8] ^= 1;
    return bytes;
  });
  assert.equal(reads, 2);
  assert.deepEqual(await readMelonDS({ game }, packet), expected);
  for (const repeat of [undefined, packet.data, packet.repeat.slice(2), packet.repeat.slice(472) + packet.repeat.slice(0, 472)])
    await assert.rejects(readMelonDS({ game }, { ...packet, repeat }), e => e.status === 422);
  await assert.rejects(readMelonDS({ game }, { ...packet, battleRepeat: packet.repeat }), e => e.status === 422);
});

test("Gen IV reads the current battle party only for the player's matching slots", async () => {
  const game = "heartgold";
  const { read, ram, party } = await memory(game);
  const system = 0x2c02cc, own = 0x2cad54;
  ram.writeUInt32LE(0x02000000 + system, 0x1d1110);
  ram.writeUInt32LE(1, system + 0x2c);
  ram.writeUInt32LE(2, system + 0x44);
  ram.writeUInt32LE(0x02000000 + own, system + 0x68);
  ram.copy(ram, own, party - 8, party + 6 * 236);
  // Same personal data. Change only the encoded HP word in the fixture.
  const hp = own + 8 + 142;
  ram.writeUInt16LE(ram.readUInt16LE(hp) ^ 237, hp);
  const packet = await readParty(read);
  const { frame } = await readMelonDS({ game }, packet);
  assert.equal(frame.party[0].hp, 0);
  assert.equal(frame.party[0].maxHp, 237);
  assert.equal((await readMelonDS({ game }, { ...packet, battle: undefined })).frame.party[0].hp, 237);
  ram[own + 8] ^= 1;
  assert.equal((await readParty(read)).battle, undefined);
});

test("Gen V checks the running play timer against the trainer record before trusting it", async () => {
  for (const game of ["black", "white", "black-2", "white-2"]) {
    const { ram, read, party, trainer } = await memory(game);
    const saved = (await readParty(read)).time;
    const timer = 0x25c020;
    ram.writeUInt32LE(0x02000000 + timer, party + (game.endsWith("-2") ? 0x1d234 : 0x1b4f0));
    ram.copy(ram, timer, trainer + 16, trainer + 24);
    ram.writeUInt16LE(42, timer);
    ram[timer + 2] = 3;
    ram[timer + 3] = 7;
    assert.equal((await readParty(read)).time, "42:03:07");
    ram[timer + 4] ^= 1;
    assert.equal((await readParty(read)).time, saved);
  }
});

test("a level-up during a fight needs a matching party record before the field updates", async () => {
  // The existing fixture saves each have the same individual at two different
  // levels in their backup slots. Use real records without patching stats.
  for (const [game, low, high, species] of [
    ["black-2", 0x26000 + 0x18e08 + 3 * 220, 0x18e08 + 3 * 220, "Watchog"],
    ["heartgold", 0x98 + 4 * 236, 0x40000 + 0x98 + 2 * 236, "Gyarados"],
  ]) {
    const m = await memory(game);
    const { read, party, stride, ram } = m;
    const input = gameFile(game);
    ram.writeUInt32LE(1, party - 4);
    const field = async offset => {
      input.copy(ram, party, offset, offset + stride);
      return (await readMelonDS({ game }, await readParty(read))).frame.party[0];
    };
    const raised = await field(high);
    const old = await field(low);
    assert.equal(raised.species, species);
    assert.equal(old.key, raised.key);
    assert.ok(raised.level > old.level && raised.maxHp > old.maxHp);
    const packet = await readParty(read);
    if (game === "black-2") {
      const at = unovaBattle(m, game).add(0, { ...raised, hp: 0 });
      const slot = ram.readUInt32LE(at) - 0x02000000;
      await assert.rejects(readMelonDS({ game }, await readParty(read)), e => e.status === 422);
      input.copy(ram, slot, high, high + stride);
      Object.assign(packet, await readParty(read));
      assert.equal(packet.battle[0].record.length, 440);
      for (const record of ["", packet.data, input.subarray(0x18e08, 0x18e08 + stride).toString("hex")]) {
        const invalid = structuredClone(packet);
        invalid.battle[0].record = record;
        await assert.rejects(readMelonDS({ game }, invalid), e => e.status === 422);
      }
    } else packet.battle = input.subarray(high, high + stride).toString("hex");
    const mon = (await readMelonDS({ game }, packet)).frame.party[0];
    assert.equal(mon.hp, game === "black-2" ? 0 : raised.hp);
    assert.equal(mon.maxHp, raised.maxHp);
    assert.equal(mon.level, raised.level);
    assert.equal(mon.summary["Atk Stat"], raised.summary["Atk Stat"]);
    assert.deepEqual(mon.moves, old.moves);
  }
});

test("Gen V trainer switches can also reorder the player's underlying battle party", async () => {
  for (const game of ["black", "white", "black-2", "white-2"]) {
    const m = await memory(game);
    const { ram, read } = m;
    const { frame } = await readMelonDS({ game }, await readParty(read));
    const team = unovaBattle(m, game);
    const at = frame.party.map((mon, i) => team.add(i, mon));
    const first = ram.readUInt32LE(at[0]), second = ram.readUInt32LE(at[1]);
    const start = first - 0x02000000;
    team.swapLeads();
    ram.writeUInt16LE(0, at[1] + 0x10);
    const packet = await readParty(read);
    assert.equal(packet.battle?.[1].hp, 0);
    const current = (await readMelonDS({ game }, packet)).frame;
    assert.deepEqual(current.party, frame.party.map((mon, i) => i === 1 ? { ...mon, hp: 0 } : mon));
    // A valid party pointer with the wrong personality is still unsafe.
    ram[start] ^= 1;
    assert.equal((await readParty(read)).battle, undefined);
    ram[start] ^= 1;
    for (const bad of [first - 220, first + 1, second, first + frame.party.length * 220]) {
      ram.writeUInt32LE(bad, at[1]);
      const fallback = await readParty(read);
      assert.equal(fallback.battle, undefined);
      assert.deepEqual((await readMelonDS({ game }, fallback)).frame, frame);
    }
  }
});

test("Gen V follows a faint across a switch and drops stale battle pointers", async () => {
  for (const game of ["black", "white", "black-2", "white-2"]) {
    const m = await memory(game);
    const { ram, read } = m;
    const { frame } = await readMelonDS({ game }, await readParty(read));
    const team = unovaBattle(m, game);
    const slots = frame.party.map((mon, i) => team.add(i, mon));
    ram.writeUInt16LE(0, slots[0] + 0x10);
    ram.writeUInt32LE(0x02000000 + slots[1], team.con + 4);
    ram.writeUInt32LE(0x02000000 + slots[0], team.con + 8);
    const packet = await readParty(read);
    assert.equal(packet.battle[0].hp, 0);
    const current = (await readMelonDS({ game }, packet)).frame;
    assert.deepEqual(current.party[0], { ...frame.party[0], hp: 0 });
    assert.deepEqual(current.party.slice(1), frame.party.slice(1));
    for (const bad of [{ hp: -1 }, { hp: 999 }, { pid: 0 }, { maxHp: 1 }, { level: 0 }]) {
      const invalid = structuredClone(packet);
      Object.assign(invalid.battle[0], bad);
      await assert.rejects(readMelonDS({ game }, invalid), e => e.status === 422);
    }
    ram[slots[1] + 0x19] = 0;
    assert.equal((await readParty(read)).battle, undefined);
    ram.writeUInt32LE(0, team.globals);
    assert.deepEqual((await readMelonDS({ game }, await readParty(read))).frame, frame);
  }
});

test("paired reader releases the attach pause once, then sends only bounded DS memory reads", async t => {
  const { ram, read } = await memory("black");
  const emulator = await stub(t, ram);
  const temp = createServer().listen(0, "127.0.0.1");
  await once(temp, "listening");
  const port = temp.address().port;
  await new Promise(done => temp.close(done));
  const origin = "https://tracker.example", token = "b".repeat(32);
  const server = bridge({ port, origin, token, arm9Port: emulator.port });
  t.after(() => { server.closeAllConnections(); server.close(); });
  await once(server, "listening");
  assert.equal(server.address().address, "127.0.0.1");
  const url = "http://127.0.0.1:" + port + "/v1/party";
  const headers = { Origin: origin, Authorization: "Bearer " + token };
  assert.equal((await fetch(url)).status, 403);
  assert.equal((await fetch(url, { headers: { ...headers, Origin: "https://other.example" } })).status, 403);
  assert.equal((await fetch(url, { headers: { Origin: origin } })).status, 403);
  assert.equal((await fetch(url + "?other=1", { headers })).status, 403);
  assert.equal((await fetch(url, { method: "POST", headers })).status, 403);
  const preflight = await fetch(url, { method: "OPTIONS", headers: { Origin: origin } });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
  assert.equal(emulator.commands.length, 0);
  const expected = await readParty(read);
  await Promise.all([1, 2].map(async () => {
    const response = await fetch(url, { headers });
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), expected);
  }));
  assert.deepEqual(await (await fetch(url, { headers })).json(), expected);
  assert.ok(emulator.commands.length > 1);
  assert.equal(emulator.commands[0], "c");
  assert.ok(emulator.commands.slice(1).every(cmd => /^m2[0-3][a-f0-9]{5},[a-f0-9]+$/.test(cmd) && parseInt(cmd.split(",")[1], 16) <= 512));
});
