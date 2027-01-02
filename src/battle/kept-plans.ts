import { readFightPlan } from "./fight-plan.ts";
import type { FightPlan } from "./fight.ts";
import { battleRules } from "./generations.ts";
import type { Run } from "../run.ts";
import { ApiError, object } from "../api.ts";

// Fight plans kept in this browser, by Nuzlocke and then by fight. They're notes on a calculator,
// so they stay out of the run, its history and its exports.
export type KeptPlan = FightPlan & { name: string };
export const planLimit = 8;
const place = (run: string) => "fight-plans:" + run;

// Old local plans refer to the former HGSS lineup by index. Each digit gives
// that slot's new place. Starter variants share the same permutation.
const johtoSlots: Record<string, string> = {
  Bugsy: "021", "Silver · Burned Tower": "0213", "Petrel · Team Rocket HQ": "021",
  "Petrel · Goldenrod Radio Tower": "012435", "Silver · Victory Road": "012435",
  Clair: "0213", Will: "01324", Koga: "02314", Giovanni: "0231", Karen: "01324",
  Janine: "01324", "Silver · Mt. Moon": "012435", "Lt. Surge": "01324", Brock: "01243",
  "Silver · Indigo Plateau rematch": "023145", "Brock · Fighting Dojo rematch": "012435",
  "Koga · Indigo Plateau rematch": "012543", "Bruno · Indigo Plateau rematch": "012354",
  "Karen · Indigo Plateau rematch": "021435",
};

function readAll(run: string): Record<string, unknown> {
  try {
    const found: unknown = JSON.parse(localStorage.getItem(place(run)) ?? "{}");
    return found && typeof found === "object" && !Array.isArray(found) ? (found as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
type Known = Parameters<typeof readFightPlan>[1] & { johto?: boolean };
// Custom games can switch battle generations. Keep their plans readable
// with the full move catalog, then use the selected rules when playing them.
export function planRoster({ members, game, customGame }: Run): Known {
  return {
    party: members.map((m) => m.id), opponents: 6,
    rules: battleRules({ game, customGame }, customGame && !customGame.definition ? 9 : undefined),
    johto: !customGame && (game === "heartgold" || game === "soulsilver"),
  };
}
export function checkPlans(list: unknown, known: Known): KeptPlan[] {
  if (!Array.isArray(list) || list.length > planLimit) throw new ApiError(`Expected up to ${planLimit} plans.`, 422);
  return list.map((entry: unknown) => {
    object(entry, ["name", "luck", "ai", "leads", "turns", "forks", "observed", "finishBy"]);
    const { name, ...plan } = entry;
    if (typeof name !== "string" || !name.trim() || name.length > 40) throw new ApiError("A plan needs a name of up to 40 characters.", 422);
    return { name: name.trim(), ...readFightPlan(plan, known) };
  });
}
// One plan that no longer fits, such as after a Pokémon is deleted, doesn't take the rest along.
export function keptPlans(run: string, fight: string, known: Known): KeptPlan[] {
  const entry = readAll(run)[fight];
  const list = entry && typeof entry === "object" && "plans" in entry ? entry.plans : entry;
  if (Array.isArray(entry) && known.johto && Object.hasOwn(johtoSlots, fight))
    known = { ...known, formerSlots: johtoSlots[fight] };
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
  if (plans.some((p) => p.turns.length || p.leads || p.forks || p.ai))
    all[fight] = Object.hasOwn(johtoSlots, fight) ? { plans } : plans;
  else delete all[fight];
  try {
    if (Object.keys(all).length) localStorage.setItem(place(run), JSON.stringify(all));
    else localStorage.removeItem(place(run));
  } catch {
    /* Kept only while the page is open. */
  }
}
