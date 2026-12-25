import { test } from "node:test";
import assert from "node:assert/strict";
import {
  customRules,
  withCustomRules,
  classicRules,
  applyPackage,
  packages,
  packageFor,
  validRules,
  describeRules,
  ruleLabels,
  soulRules,
  withWording,
} from "../src/rulesets.ts";
import { encodeSave, decodeSave } from "../src/save.ts";
import { initial } from "../src/run.ts";
import { activeRules } from "../src/record.ts";

test("all legacy packages round trip, preserving switches, clauses and notes", () => {
  assert.equal(packages.length, 13);
  for (const pack of packages) {
    const rules = applyPackage(pack, { ...classicRules, notes: "No gifts" });
    assert.ok(validRules(rules));
    assert.equal(packageFor(rules), pack);
    assert.equal(rules.notes, "No gifts");
    if (pack.name === "Tribelocke") {
      assert.ok(!rules.enabled.includes("first"));
      assert.ok(!rules.enabled.includes("dupes"));
    } else assert.ok(rules.enabled.includes("dupes"));
    const bytes = encodeSave({ ...initial(), rules });
    assert.equal(bytes[4], rules.preset ? 8 : 7);
    assert.deepEqual(decodeSave(bytes).rules, rules);
    if (rules.preset) {
      bytes[4] = 7;
      assert.throws(() => decodeSave(bytes));
    }
  }
});

test("only the chosen package's extra clauses can be saved", () => {
  const pack = packages.find((p) => p.name === "Randomizer-Friendly");
  const rules = applyPackage(pack);
  assert.ok(rules.enabled.includes("shiny"));
  assert.deepEqual(rules.preset.clauses, [3, 4]);
  for (const clauses of [[1], [3, 3], [40], ["4"], null])
    assert.ok(!validRules({ ...rules, preset: { name: pack.name, clauses } }));
  assert.ok(!validRules({ ...rules, preset: { name: "Unknown", clauses: [] } }));
});

test("old lines start checked and unchecked duplicates survive package and save changes", () => {
  const legacy = { ...classicRules, notes: "Same\n \nSame" };
  const rows = customRules(decodeSave(encodeSave({ ...initial(), rules: legacy })).rules);
  assert.deepEqual(rows, [
    { text: "Same", checked: true },
    { text: "Same", checked: true },
  ]);
  rows[1].checked = false;
  const updated = withCustomRules(legacy, rows);
  for (const pack of packages) {
    const rules = applyPackage(pack, updated);
    const bytes = encodeSave({ ...initial(), rules });
    assert.equal(bytes[4], 9);
    assert.deepEqual(customRules(decodeSave(bytes).rules), rows);
    bytes[4] = 8;
    assert.throws(() => decodeSave(bytes));
  }
  for (const unchecked of [[], [2], [1, 1], [-1], [0.5], ["0"], null])
    assert.ok(!validRules({ ...legacy, unchecked }));
  rows.shift();
  assert.deepEqual(withCustomRules(updated, rows).unchecked, [0]);
});

test("built-in rules keep a run's own wording without changing what they do", () => {
  const soul = packages.find((p) => p.name === "Soul Link");
  const [clause] = soul.clauses;
  let rules = withWording(applyPackage(soul), "faint", "  Fainted Pokémon\nare released ");
  rules = withWording(rules, clause.index, "Linked for life");
  assert(validRules(rules));
  assert.deepEqual(rules.wording, { faint: "Fainted Pokémon are released", [clause.index]: "Linked for life" });
  assert.deepEqual(soulRules(rules), soulRules(applyPackage(soul)));
  const listed = activeRules({ rules });
  assert(listed.includes("Fainted Pokémon are released") && listed.includes("Linked for life"));
  assert(!listed.includes(ruleLabels.faint) && !listed.includes(clause.text));
  assert.match(describeRules(rules), /Linked for life/);
  const bytes = encodeSave({ ...initial(), rules });
  assert.equal(bytes[4], 15);
  assert.deepEqual(decodeSave(bytes).rules, rules);
  // Clause numbers differ between packages, so only the shared rules keep their wording.
  assert.deepEqual(applyPackage(packages[1], rules).wording, { faint: "Fainted Pokémon are released" });
  // Blank and usual text both leave nothing behind.
  rules = withWording(withWording(rules, "faint", ""), clause.index, clause.text);
  assert.deepEqual(rules, applyPackage(soul));
});
test("wording is refused for unknown rules, other packages' clauses and unusable text", () => {
  for (const wording of [{}, { nope: "x" }, { 3: "x" }, { faint: "" }, { faint: " x" }, { faint: "a\nb" }, { faint: 3 }, { faint: "x".repeat(301) }, [], null, "x"])
    assert(!validRules({ ...classicRules, wording }), JSON.stringify(wording));
  assert(validRules({ ...classicRules, wording: { faint: "x".repeat(300) } }));
});
