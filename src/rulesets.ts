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
export type Rules = { enabled: Rule[]; notes: string; unchecked?: number[]; preset?: Preset };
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
export function applyPackage(pack: Ruleset, { notes, unchecked }: Rules = classicRules): Rules {
  const rules: Rules = { enabled: [...pack.enabled], notes };
  if (unchecked) rules.unchecked = [...unchecked];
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
      2 + Number(value.preset !== undefined) + Number(value.unchecked !== undefined) &&
    (value.preset === undefined || validPreset(value.preset)) &&
    Array.isArray(value.enabled) &&
    value.enabled.length <= Object.keys(ruleLabels).length &&
    value.enabled.every((key) => typeof key === "string" && Object.hasOwn(ruleLabels, key)) &&
    new Set(value.enabled).size === value.enabled.length &&
    typeof value.notes === "string" &&
    value.notes.length <= 2000 &&
    validUnchecked(value) &&
    !/[\x00-\x09\x0b-\x1f\uD800-\uDFFF]/u.test(value.notes)
  );
}
export function describeRules(rules = classicRules) {
  const pack = packageFor(rules);
  const extras = pack.clauses
    .filter((c) => rules.preset?.clauses.includes(c.index))
    .map((c) => c.text);
  return (
    [
      rules.preset?.name,
      ...extras,
      ...rules.enabled.map((key) => ruleLabels[key]),
      ...customRules(rules).map((r) => (r.checked ? r.text : r.text + " (off)")),
    ]
      .filter(Boolean)
      .join(", ") || "None"
  );
}
