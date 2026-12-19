import catalog from "../reference/nuzlockeRulesets.json" with { type: "json" };

export const ruleLabels = {
  first: "First encounter per area",
  faint: "Fainted Pokémon retire",
  nicknames: "Nickname every catch",
  dupes: "Skip duplicate species",
  shiny: "Allow extra shiny catches",
  caps: "Use level caps",
  set: "Set battle style",
  items: "No bag items in battle",
};
type Rule = keyof typeof ruleLabels;
type Preset = { name: string; clauses: number[] };
export type Rules = { enabled: Rule[]; notes: string; preset?: Preset };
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

export function applyPackage(pack: Ruleset, notes: string): Rules {
  const rules: Rules = { enabled: [...pack.enabled], notes };
  if (pack !== packages[0]) rules.preset = { name: pack.name, clauses: [...pack.defaults] };
  return rules;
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
    Object.keys(value).length === (value.preset === undefined ? 2 : 3) &&
    (value.preset === undefined || validPreset(value.preset)) &&
    Array.isArray(value.enabled) &&
    value.enabled.length <= Object.keys(ruleLabels).length &&
    value.enabled.every((key) => typeof key === "string" && Object.hasOwn(ruleLabels, key)) &&
    new Set(value.enabled).size === value.enabled.length &&
    typeof value.notes === "string" &&
    value.notes.length <= 2000 &&
    !/[\x00-\x09\x0b-\x1f\uD800-\uDFFF]/u.test(value.notes)
  );
}
export function describeRules(rules = classicRules) {
  const pack = packageFor(rules);
  const extras = pack.clauses
    .filter((c) => rules.preset?.clauses.includes(c.index))
    .map((c) => c.text);
  return (
    [rules.preset?.name, ...extras, ...rules.enabled.map((key) => ruleLabels[key]), rules.notes]
      .filter(Boolean)
      .join(", ") || "None"
  );
}
