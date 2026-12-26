import { bench, groupName } from "./bench.ts";
import { customStats } from "./trainer.ts";
import type { Run } from "./run.ts";
import { classicRules, customRules, packages, ruleLabels, ruleText } from "./rulesets.ts";

// The run in numbers, for the image. Hidden Pokémon aren't counted.
export function record(run: Run) {
  const visible = run.members.filter((m) => !m.details?.hidden);
  const party = visible.filter((m) => m.slot);
  const log = run.journal ?? [];
  const wins = log.filter((e) => e.kind === "win").length;
  const losses = log.filter((e) => e.kind === "loss").length;
  const shiny = visible.filter((m) => m.details?.shiny).length;
  const rows: [string, number | string][] = [
    ["Pokémon", visible.length],
    [groupName(run, "fallen"), bench(run).fallen.length],
  ];
  if (wins || losses) rows.push(["Fights won", wins], ["Fights lost", losses]);
  if (shiny) rows.push(["Shiny", shiny]);
  if (party.length)
    rows.push(["Average party level", Math.round(party.reduce((sum, m) => sum + m.level, 0) / party.length)]);
  for (const { label, value } of customStats(run.trainer)) rows.push([label, value]);
  return rows;
}

// The rules in force, in the order the Game tab shows them.
export function activeRules({ rules = classicRules }: Run) {
  const pack = packages.find((p) => p.name === rules.preset?.name);
  return [
    ...(Object.keys(ruleLabels) as (keyof typeof ruleLabels)[]).filter((k) => rules.enabled.includes(k)).map((k) => ruleText(rules, k)),
    ...(pack?.clauses.filter((c) => rules.preset!.clauses.includes(c.index)).map((c) => ruleText(rules, c.index)) ?? []),
    ...customRules(rules).filter((r) => r.checked).map((r) => r.text.trim()),
  ];
}
