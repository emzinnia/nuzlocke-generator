import catalog from "../data/nuzlocke/rulesets.json" with { type: "json" };

export const ruleLabels = {
  first: "First encounter per area",
  faint: "Fainted Pokémon retire",
  nicknames: "Nickname every catch",
  dupes: "Skip duplicate species",
  // A subclause of dupes: Champs from earlier games ban their whole lines.
  dupeChamps: "Count Champs' lines as dupes",
  shiny: "Allow extra shiny catches",
  caps: "Use level caps",
  set: "Set battle style",
  items: "No bag items in battle",
};
type Rule = keyof typeof ruleLabels;
type Preset = { name: string; clauses: number[] };
// Wording replaces a rule's text, by its key or its package's clause number. What the rule does stays the same.
export type Rules = { enabled: Rule[]; notes: string; unchecked?: number[]; preset?: Preset; wording?: Record<string, string> };
export const classicRules: Rules = { enabled: ["first", "faint", "nicknames", "dupes"], notes: "" };

// Clause numbers refer to the original, append-only rules in the bundled catalog.
// Common rules use the editor's checkboxes instead of duplicating their text.
export const packages = catalog.map(({ name, description, rules }) => {
  let enabled = [...classicRules.enabled];
  let start = 1;
  if (name === "Classic Nuzlocke") start = rules.length;
  if (name === "Hardcore Nuzlocke") {
    enabled.push("caps", "set", "items");
    start = 4;
  }
  if (name === "Randomizer-Friendly") {
    enabled.push("shiny");
    start = 3;
  }
  if (name === "Generationlocke") start = 0;
  if (name === "Tribelocke") enabled = ["faint", "nicknames"];
  const clauses = rules.map((text, index) => ({ text, index })).slice(start);
  const defaults = clauses.filter((c) => !c.text.startsWith("Optional:")).map((c) => c.index);
  return { name, description, enabled, clauses, defaults };
});
export type Ruleset = (typeof packages)[number];

export const maxWording = 300;
export function ruleText(rules: Rules, key: Rule | number) {
  const usual = typeof key === "number" ? packageFor(rules).clauses.find((c) => c.index === key)!.text : ruleLabels[key];
  return rules.wording?.[key] ?? usual;
}
// Blank or unchanged text goes back to the usual wording.
export function withWording(rules: Rules, key: Rule | number, text: string): Rules {
  const { wording: { [key]: _, ...rest } = {}, ...next } = rules as Rules & { wording?: Record<string, string> };
  const value = text.replace(/\s+/g, " ").trim();
  const wording = value && value !== ruleText({ ...next }, key) ? { ...rest, [key]: value } : rest;
  return Object.keys(wording).length ? { ...next, wording } : next;
}
function validWording({ wording, preset }: Rules) {
  if (wording === undefined) return true;
  if (!wording || typeof wording !== "object" || Array.isArray(wording)) return false;
  const pack = packages.find((p) => p.name === preset?.name);
  const entries = Object.entries(wording);
  return (
    entries.length > 0 &&
    entries.every(
      ([key, text]) =>
        (Object.hasOwn(ruleLabels, key) || !!pack?.clauses.some((c) => String(c.index) === key)) &&
        typeof text === "string" &&
        text.length > 0 &&
        text.length <= maxWording &&
        text === text.trim() &&
        !/[\x00-\x1f\uD800-\uDFFF]/u.test(text),
    )
  );
}
export function customRules({ notes, unchecked }: Rules) {
  const off = new Set(unchecked);
  return notes
    .split("\n")
    .filter((text) => text.trim())
    .map((text, i) => ({ text, checked: !off.has(i) }));
}
export function withCustomRules(rules: Rules, entries: ReturnType<typeof customRules>): Rules {
  const next = { ...rules, notes: entries.map((entry) => entry.text).join("\n") };
  const unchecked = entries.flatMap((entry, i) => (entry.checked ? [] : [i]));
  if (unchecked.length) next.unchecked = unchecked;
  else delete next.unchecked;
  return next;
}
function validUnchecked(rules: Rules) {
  const indices = rules.unchecked;
  if (indices === undefined) return true;
  const count = rules.notes.split("\n").filter((text) => text.trim()).length;
  return (
    Array.isArray(indices) &&
    indices.length > 0 &&
    indices.length <= count &&
    indices.every((i) => Number.isInteger(i) && i >= 0 && i < count) &&
    new Set(indices).size === indices.length
  );
}
export function applyPackage(pack: Ruleset, { notes, unchecked, wording }: Rules = classicRules): Rules {
  const rules: Rules = { enabled: [...pack.enabled], notes };
  if (unchecked) rules.unchecked = [...unchecked];
  // Clause numbers mean something else in another package.
  const kept = Object.entries(wording ?? {}).filter(([key]) => Object.hasOwn(ruleLabels, key));
  if (kept.length) rules.wording = Object.fromEntries(kept);
  if (pack !== packages[0]) rules.preset = { name: pack.name, clauses: [...pack.defaults] };
  return rules;
}
// Which Soul Link rules a run plays by. The Soul Link ruleset's own checkboxes
// decide. Under any other ruleset, a linked run follows the usual three.
export function soulRules(rules: Rules = classicRules) {
  const on = new Set(rules.preset?.name === "Soul Link" ? rules.preset.clauses : [2, 3, 4]);
  return { missed: on.has(2), losses: on.has(3), together: on.has(4), types: on.has(5) };
}
export function packageFor(rules: Rules) {
  return packages.find((p) => p.name === rules.preset?.name) ?? packages[0];
}
function validPreset(value: Preset) {
  const pack = packages.find((p) => p.name === value?.name);
  return (
    !!pack &&
    Object.keys(value).length === 2 &&
    Array.isArray(value.clauses) &&
    value.clauses.length <= pack.clauses.length &&
    value.clauses.every((i) => pack.clauses.some((c) => c.index === i)) &&
    new Set(value.clauses).size === value.clauses.length
  );
}
export function validRules(value: Rules) {
  return (
    !!value &&
    typeof value === "object" &&
    Object.keys(value).length ===
      2 + Number(value.preset !== undefined) + Number(value.unchecked !== undefined) + Number(value.wording !== undefined) &&
    (value.preset === undefined || validPreset(value.preset)) &&
    Array.isArray(value.enabled) &&
    value.enabled.length <= Object.keys(ruleLabels).length &&
    value.enabled.every((key) => typeof key === "string" && Object.hasOwn(ruleLabels, key)) &&
    new Set(value.enabled).size === value.enabled.length &&
    typeof value.notes === "string" &&
    value.notes.length <= 2000 &&
    validUnchecked(value) &&
    validWording(value) &&
    !/[\x00-\x09\x0b-\x1f\uD800-\uDFFF]/u.test(value.notes)
  );
}
export function describeRules(rules = classicRules) {
  const pack = packageFor(rules);
  const extras = pack.clauses
    .filter((c) => rules.preset?.clauses.includes(c.index))
    .map((c) => ruleText(rules, c.index));
  return (
    [
      rules.preset?.name,
      ...extras,
      ...rules.enabled.map((key) => ruleText(rules, key)),
      ...customRules(rules).map((r) => (r.checked ? r.text : r.text + " (off)")),
    ]
      .filter(Boolean)
      .join(", ") || "None"
  );
}
