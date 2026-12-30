import { readFightPlan } from "./fight-plan.ts";
import type { FightPlan } from "./fight.ts";
import { battleRules } from "./generations.ts";
import type { Run } from "../run.ts";
import { ApiError, object } from "../api.ts";

// Fight plans kept in this browser, by Nuzlocke and then by fight. They're notes on a calculator,
// so they stay out of the run, its history and its exports.
export type KeptPlan = FightPlan & { name: string };
const most = 8;
const place = (run: string) => "fight-plans:" + run;

function readAll(run: string): Record<string, unknown> {
  try {
    const found: unknown = JSON.parse(localStorage.getItem(place(run)) ?? "{}");
    return found && typeof found === "object" && !Array.isArray(found) ? (found as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
type Known = Parameters<typeof readFightPlan>[1];
// Custom games can switch battle generations. Keep their plans readable
// with the full move catalog, then use the selected rules when playing them.
export function planRoster({ members, game, customGame }: Run): Known {
  return { party: members.map((m) => m.id), opponents: 6, rules: battleRules({ game, customGame }, customGame && !customGame.definition ? 9 : undefined) };
}
export function checkPlans(list: unknown, known: Known): KeptPlan[] {
  if (!Array.isArray(list) || list.length > most) throw new ApiError(`Expected up to ${most} plans.`, 422);
  return list.map((entry: unknown) => {
    object(entry, ["name", "luck", "ai", "leads", "turns", "forks"]);
    const { name, ...plan } = entry;
    if (typeof name !== "string" || !name.trim() || name.length > 40) throw new ApiError("A plan needs a name of up to 40 characters.", 422);
    return { name: name.trim(), ...readFightPlan(plan, known) };
  });
}
// One plan that no longer fits, such as after a Pokémon is deleted, doesn't take the rest along.
export function keptPlans(run: string, fight: string, known: Known): KeptPlan[] {
  const list = readAll(run)[fight];
  return (Array.isArray(list) ? list : []).flatMap((plan) => {
    try {
      return checkPlans([plan], known);
    } catch {
      return [];
    }
  });
}
export function keepPlans(run: string, fight: string, plans: KeptPlan[]) {
  const all = readAll(run);
  // An untouched plan isn't worth keeping.
  if (plans.some((p) => p.turns.length || p.leads || p.forks || p.ai)) all[fight] = plans;
  else delete all[fight];
  try {
    if (Object.keys(all).length) localStorage.setItem(place(run), JSON.stringify(all));
    else localStorage.removeItem(place(run));
  } catch {
    /* Kept only while the page is open. */
  }
}
