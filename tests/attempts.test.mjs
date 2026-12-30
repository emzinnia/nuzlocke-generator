import { test } from "node:test";
import assert from "node:assert/strict";
import example from "../data/example.game.json" with { type: "json" };
import dex from "../data/example.dex.game.json" with { type: "json" };
import { command, newRun } from "../src/api.ts";
import { previewDefinition } from "../src/game-definition.ts";
import { changedRun, createRun } from "../src/library.ts";
import { compareAttempts } from "../src/report/attempts.ts";

const start = (title, game = "black") =>
  createRun(newRun({ game, title, guided: true, starter: "Snivy" }));
const event = (r, e) => changedRun(r, command(r, { action: "event", event: e }));

test("explicit attempt groups count losses, wipes, records and recurring causes without counting backups", () => {
  const loss = (title, cause) => {
    let r = start(title);
    r = event(r, { kind: "battle", step: "Chili", result: "win" });
    return event(r, { kind: "battle", result: "wipe", step: "Lenora", deaths: [{ member: r.members[0].id, cause }] });
  };
  const a = loss("Run 1", "Retaliate"), b = loss("Run 2", "retaliate");
  const c = loss("backup", "Unknown"), d = start("Different", "white");
  const library = [a, b, c, d];
  const before = structuredClone(library);
  const result = compareAttempts(a, library, { others: [b.id] });
  assert.deepEqual(result.totals, { attempts: 2, finishes: 0, deaths: 2, caught: 0, wipes: 2 });
  assert.deepEqual(result.records.streak, { value: 1, runs: [a.id, b.id] });
  assert.deepEqual(result.choices.map((r) => r.title), ["Run 2", "backup"]);
  assert.deepEqual(result.causes, [{ name: "Retaliate", count: 2 }]);
  assert.deepEqual(result.opponents, [{ step: "Lenora", name: "Lenora", extra: false, deaths: 2, wipes: 2, runs: 2 }]);
  assert.deepEqual(result.retry.starters, ["Snivy", "Tepig", "Oshawott"]);
  result.retry.create.rules.enabled.length = 0;
  result.attempts[0].badges.earned = 9;
  assert.deepEqual(library, before);
  assert.equal(compareAttempts(a, library, {}).totals.attempts, 1);
  assert.equal(compareAttempts(a, library, {}).attempts[0].badges.earned, 1);
  for (const others of [[a.id], [b.id, b.id], [d.id], 1, [null]])
    assert.throws(() => compareAttempts(a, library, { others }), { status: 422 });
  for (const missing of [crypto.randomUUID(), b.id])
    assert.throws(() => compareAttempts(a, [{ ...b, deleted: true }], { others: [missing] }), { status: 404 });
  assert.throws(() => compareAttempts(a, library, { extra: true }), { status: 400 });
});

test("a retry keeps the exact game, party size and enabled rules with no previous cap, progress or private notes", () => {
  const choice = previewDefinition(example).choice;
  const create = { ...choice, starter: "Treecko", partySize: 4, rules: { enabled: ["first", "faint"], notes: "Private" },
    trainer: { name: "Private", notes: "Private", levelCap: "45", checkpoints: "[x] Secret coast" } };
  const a = event(createRun(newRun(create)), { kind: "battle", result: "win", step: "Marin" });
  const copy = createRun(newRun(create));
  const variant = structuredClone(example);
  variant.steps[2].cap++;
  const another = createRun(newRun(previewDefinition(variant).choice));
  const compared = compareAttempts(a, [a, copy, another], { others: [copy.id] });
  assert.deepEqual(compared.choices.map((r) => r.id), [copy.id]);
  assert.equal(compared.totals.finishes, 1);
  assert.doesNotMatch(JSON.stringify(compared.retry.create), /Private/);
  const r = createRun(newRun({ ...compared.retry.create, starter: "Mudkip" }));
  assert.deepEqual(r.customGame, a.customGame);
  assert.equal(r.partySize, 4);
  assert.deepEqual(r.rules.enabled, a.rules.enabled);
  assert.equal(r.trainer.levelCap, undefined);
  assert.match(r.trainer.checkpoints, /^\[ \]/);
  assert.deepEqual(r.members.map((m) => m.species), ["Mudkip"]);
  assert.equal(compareAttempts(r, [a], {}).attempts[0].next, "Marin");
});

test("retrying a custom game keeps its strict Pokédex and starter list", () => {
  const a = createRun(newRun({ ...previewDefinition(dex).choice, strict: true, starter: "Glimfin" }));
  const { retry } = compareAttempts(a, [a], {});
  assert.ok(retry.starters.includes("Glimfin"));
  const fresh = createRun(newRun({ ...retry.create, starter: "Glimfin" }));
  assert.ok(fresh.strict);
  assert.deepEqual(fresh.customGame, a.customGame);
  assert.deepEqual(fresh.members.map((m) => m.species), ["Glimfin"]);
  assert.equal(compareAttempts(fresh, [a], { others: [a.id] }).totals.attempts, 2);
});
