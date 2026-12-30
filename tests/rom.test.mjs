import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readGameRom, layouts } from "../src/rom/reader.mjs";
import { inspectGameRom, romReader } from "../src/rom/integration.ts";
import { previewDefinition } from "../src/game-definition.ts";
import { cartridge, offsets as t } from "./gba-fixture.mjs";

test("read the local game’s tables without changing or embedding its bytes", async () => {
  const b = cartridge();
  const hash = bytes => createHash("sha256").update(bytes).digest("hex");
  const digest = hash(b);
  const r = await inspectGameRom(b);
  assert.equal(r.base, "emerald");
  assert.equal(r.fingerprint, digest);
  assert.equal(hash(b), digest);
  assert.deepEqual(r.warnings, []);
  assert.equal(r.addresses.levels, t.levels);
  assert.equal(r.addresses.evolutions, t.evolutions);
  assert.equal(r.addresses.species, t.names);
  const def = r.definition;
  assert.equal(JSON.stringify(def).includes(digest), false);
  assert.equal(def.base, r.base);
  assert.deepEqual(previewDefinition(def).summary.dex, { mode: "only", species: 386, forms: 0, moves: 353, types: 0 });
  assert.deepEqual(def.dex.species[0], {
    name: "Mudkip",
    abilities: ["Swift Swim"],
    baseStats: { hp: 51, atk: 52, def: 53, spa: 55, spd: 56, spe: 54 },
    types: ["Water", "Ice"],
    levelMoves: [{ move: "Tackle", level: 1 }, { move: "Ice Beam", level: 5 }],
    evolutions: [{ species: "Testmon3", method: "Level 16" }],
  });
  assert.equal(def.dex.species[1].name, "Nidoran♀");
  assert.equal(def.dex.species[251].name, "Testmon277");
  assert.equal(def.dex.moves[0].category, "Physical");
  assert.deepEqual(def.dex.moves[1], { name: "Ice Beam", type: "Ice", power: 60, pp: 10, accuracy: 100, category: "Special" });
  assert.ok(!def.dex.moves.some(m => m.name === "Curse"));
  def.dex.species[0].name = "Changed";
  const again = await inspectGameRom(b);
  assert.equal(again.definition.dex.species[0].name, "Mudkip");
  assert.deepEqual(await readGameRom(b, romReader.dictionary), again);
});

test("both Kanto revisions, relocated tables, nonzero view offsets and padded files", async () => {
  for (const layout of layouts.filter(l => l.game !== "emerald")) {
    const b = cartridge(layout.code, layout.revision, layout.code === "BPGE" ? 32 << 20 : 16 << 20);
    b.copyWithin(layout.evolutions, t.evolutions, t.evolutions + 412 * 40);
    b.copyWithin(layout.levels, t.levels, t.levels + 412 * 4);
    const padded = new Uint8Array(b.length + 10);
    padded.set(b, 7);
    const info = await inspectGameRom(padded.subarray(7, 7 + b.length));
    assert.equal(info.definition.base, layout.game);
    assert.equal(info.revision, layout.revision);
    assert.deepEqual(info.warnings, []);
    assert.equal(info.addresses.levels, layout.levels);
    assert.equal(info.addresses.evolutions, layout.evolutions);
  }
  const b = cartridge("BPRE");
  const result = await inspectGameRom(b);
  assert.equal(result.warnings.length, 2);
  assert.ok(!("levels" in result.addresses));
  assert.ok(!("levelMoves" in result.definition.dex.species[0]));
  assert.ok(!("evolutions" in result.definition.dex.species[0]));
  const fixed = await inspectGameRom(b, { levels: t.levels, evolutions: t.evolutions });
  assert.deepEqual(fixed.warnings, []);
  assert.equal(fixed.definition.dex.species[0].levelMoves.length, 2);
  const skipped = await inspectGameRom(b, { levels: false, evolutions: false });
  assert.deepEqual(skipped.warnings, []);
  assert.deepEqual(skipped.definition, result.definition);
});

test("a bad tail discards a whole optional table and rejects explicit wrong offsets", async () => {
  const b = cartridge();
  b[t.levels + 411 * 4 + 3] = 0x0b;
  const last = t.evolutions + 411 * 40;
  b[last] = 5;
  b[last + 4] = 252;
  const auto = await inspectGameRom(b);
  assert.match(auto.warnings.join(" "), /Level moves omitted.*Evolutions omitted/);
  assert.ok(auto.definition.dex.species.every(s => !s.levelMoves && !s.evolutions));
  await assert.rejects(inspectGameRom(b, { levels: t.levels }), /pointer/);
  await assert.rejects(inspectGameRom(b, { evolutions: t.evolutions }), /Unknown evolution/);
  for (const levels of [true, 0, -1, 0.5, 0x801, NaN, b.length, b.length - 4])
    await assert.rejects(inspectGameRom(b, { levels }), e => e.status === 422);
  await assert.rejects(inspectGameRom(b, { url: "invalid" }), /Unknown game table/);
  await assert.rejects(readGameRom(b, {}), /catalog/);
});

test("stop on corrupt headers, unknown layouts, incomplete tables or ambiguous core data", async () => {
  for (const bytes of [undefined, {}, new Uint8Array(131072), new Uint8Array((32 << 20) + 1)])
    await assert.rejects(inspectGameRom(bytes), /16–32 MiB/);
  for (const bytes of [cartridge("BPEJ"), cartridge("BPRE", 2), cartridge("BPEE", 1)])
    await assert.rejects(inspectGameRom(bytes), /cartridge codes/);
  const b = cartridge();
  const bad = async (at, value, why) => {
    const data = b.slice(at, at + value.length);
    b.set(value, at);
    await assert.rejects(inspectGameRom(b), e => {
      assert.equal(e.status, 422);
      assert.match(e.message, why);
      return true;
    });
    b.set(data, at);
  };
  await bad(0xa0, [1], /header/);
  await bad(0x144, [0, 0, 0, 0], /pointer/);
  await bad(0x1bc, [0, 255, 255, 8], /outside/);
  await bad(t.names + 11, [0xfe], /Unsupported English/);
  await bad(t.names + 11, new Uint8Array(11).fill(0xbb), /Unterminated/);
  await bad(t.names + 22, b.slice(t.names + 11, t.names + 22), /Repeated species/);
  await bad(t.stats + 28 + 6, [18], /Unknown type/);
  await bad(t.stats + 28 + 22, [203], /ability list/);
  await bad(t.moveStats + 12 + 4, [0], /Unsupported move/);
});

test("build matching is exact, mode-neutral and limited to the local view", async () => {
  const { matchGameBuild, gamesForFingerprint, gameBuilds, maxBuildBytes } = await import("../src/rom/reader.mjs");
  const sample = Uint8Array.from([98, 1, 2, 3, 5, 55]).subarray(1, 5);
  const fingerprint = createHash("sha256").update(sample).digest("hex");
  assert.deepEqual(await matchGameBuild(sample), { fingerprint, games: [] });
  assert.equal(maxBuildBytes, 256 << 20);
  assert.equal(gameBuilds[0].fingerprint, "679d112cdfe699c2793d82c7e7999ac9dfca9e222ad5a85d4f8f1e457cd0283f");
  const matches = gamesForFingerprint(gameBuilds[0].fingerprint);
  assert.deepEqual(matches, ["radical-red", "radical-red-hardcore"]);
  matches.length = 0;
  assert.equal(gamesForFingerprint(gameBuilds[0].fingerprint).length, 2);
  for (const key of ["", "F".repeat(64), "a".repeat(63), null, "__proto__"])
    assert.throws(() => gamesForFingerprint(key), e => e.status === 422);
  for (const b of [[], "example", new Uint8Array(), new ArrayBuffer(1)])
    await assert.rejects(matchGameBuild(b), e => e.status === 422);
});
