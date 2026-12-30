import { test } from "node:test";
import assert from "node:assert/strict";
import { command, newRun } from "../src/api.ts";
import { changedRun, createRun } from "../src/library.ts";
import { readScreen, screenDraft, screenReview } from "../src/tracking/screen.ts";
import { trackingBase } from "../src/update.ts";
import dex from "../data/example.dex.game.json" with { type: "json" };
import { previewDefinition } from "../src/game-definition.ts";

const start = (options = {}) => createRun(newRun({ game: "violet", guided: true, starter: "Sprigatito", ...options }));
const review = (r, rows) => screenReview(r, trackingBase(r), rows);
const apply = (r, rows) => changedRun(r, command(r, review(r, rows).command));

test("only explicit levels yield suggestions, including separate HP lines, faint labels and exact nicknames", () => {
  const r = apply(start(), [{ species: "Pawmi", name: "Spark", level: 12 }]);
  const before = structuredClone(r);
  const draft = readScreen(r, {
    text: "Party\nSprigatito Lv. 14 HP 35 / 40\nSPARK Lv12\n0 / 27\nPikachu\nLv. 15 FNT\nEevee Lv. 9 0/0\nHP 0/17\nBag 999\nPsyduck Lv. 14 28/28 FNT",
  });
  const [a, b, c, d, e] = draft.rows;
  assert.equal(a.member, r.members[0].id);
  assert.equal(a.hp, 35);
  assert.equal(b.member, r.members[1].id);
  assert.equal(b.maxHp, 27);
  assert.equal(c.species, "Pikachu");
  assert.equal(c.level, 15);
  assert.deepEqual([a, b, c, d, e].map((row) => row.possibleLoss), [false, true, true, false, false]);
  assert.deepEqual(draft.ignored, ["Party", "HP 0/17", "Bag 999"]);
  assert.ok(!("command" in draft));
  assert.deepEqual(r, before);
  const unknown = screenDraft(r, "Galaxy Lv. 16 20/44").rows[0];
  assert.ok(unknown.warning);
  assert.equal(unknown.name, "Galaxy");
  assert.equal(unknown.member, undefined);
  assert.equal(unknown.species, undefined);
});

test("fuzzy, ambiguous, hidden, already fallen and low-level readings never silently replace a teammate", () => {
  const r = apply(start(), [
    { species: "Pawmi", name: "Spark", level: 18 }, { species: "Pawmi", name: "Bolt", level: 12 },
    { species: "Lechonk", level: 8, loss: true }, { species: "Eevee", level: 11 },
  ]);
  r.members[4].details = { hidden: "1" };
  const { rows } = screenDraft(r, "Spngatito Lv. 8\nPawmi Lv. 19\nLechonk Lv. 10 0/38\nEevee Lv. 11\nSpark Lv. 1");
  assert.ok(rows.every((m) => m.warning));
  assert.ok(rows.slice(0, 4).every((m) => !m.member && !m.species));
  assert.equal(rows.at(-1).level, 18);
  assert.equal(review(r, [{ member: r.members[1].id, level: 18 }]).command, null);
  assert.throws(() => review(r, [{ member: r.members[1].id, level: 1 }]), { status: 422 });
  for (const m of r.members.slice(3))
    assert.throws(() => review(r, [{ member: m.id, level: 20, loss: true }]), { status: 409 });
  const misleading = apply(start(), [{ species: "Pawmi", name: "Pikachu", level: 9 }]);
  assert.match(screenDraft(misleading, "Pikachu Lv. 9").rows[0].warning, /possible match/);
});

test("a partial team leaves the roster in place, uses free slots or storage and never invents encounters", () => {
  const r = apply(start({ partySize: 2 }), [
    { species: "Pawmi", name: "Pip", level: 6 }, { species: "Lechonk", level: 8 },
  ]);
  const before = structuredClone(r);
  const rows = [{ member: r.members[2].id, level: 10 }, { species: "Nacli", level: 12 }];
  const plan = review(r, rows);
  assert.deepEqual(plan.items.map((item) => item.slot), [0, 0]);
  assert.deepEqual(r, before);
  const result = changedRun(r, command(r, plan.command));
  assert.deepEqual(result.members.slice(0, 2), before.members.slice(0, 2));
  assert.equal(result.members[2].level, 10);
  assert.deepEqual(result.journal, before.journal);
  assert.throws(() => command(result, plan.command), { status: 409 });
  assert.throws(() => screenReview(result, plan.command.base, rows), { status: 409 });
});

test("the review rejects invalid identities, duplicate members, unconfirmed causes and unknown fields", () => {
  const r = start();
  const row = { member: r.members[0].id, level: 17 };
  for (const rows of [[], [row, row], [{ ...row, species: "Pawmi" }], [{ ...row, cause: "Low Kick" }],
    [{ ...row, loss: 1 }], [{ ...row, level: 0 }], [{ name: "Pip", level: 9 }],
    [{ ...row, loss: true, cause: " " }], Array(7).fill({ species: "Pawmi", level: 12 })])
    assert.throws(() => review(r, rows), { status: 422 });
  assert.throws(() => review(r, [{ ...row, member: crypto.randomUUID() }]), { status: 404 });
  assert.throws(() => review(r, [{ ...row, hp: 0 }]), { status: 400 });
  assert.throws(() => readScreen(r, { text: " ", rows: [] }), { status: 400 });
  assert.throws(() => readScreen(r, { text: "A".repeat(4097) }), { status: 422 });
  assert.throws(() => readScreen({ ...r, deleted: true }, { text: "Team" }), { status: 409 });
  const draft = screenDraft(r, Array(8).fill("Pikachu Lv. 3").join("\n"));
  assert.equal(draft.rows.length, 6);
  assert.equal(draft.ignored.length, 2);
});

test("a strict pinned Pokédex supplies its own screen names and enforces the same additions as the editor", () => {
  const r = createRun(newRun({ ...previewDefinition(dex).choice, strict: true }));
  assert.equal(screenDraft(r, "Glimfin Lv. 14").rows[0].species, "Glimfin");
  assert.equal(apply(r, [{ species: "Glimfin", level: 14 }]).members[0].species, "Glimfin");
  assert.throws(() => review(r, [{ species: "Pikachu", level: 9 }]), { status: 422 });
});
