import { displayMember } from "../game-schema.ts";
import { isDead } from "../box.ts";
import { combatant, type Combatant } from "../red/battle.ts";
import { boxedMembers, partyMembers } from "../utils/pokemon.ts";
import type { Member, Run } from "../run.ts";
import type { Rules } from "./generations.ts";
import { fightPlan } from "./plan.ts";

export type Ally = Combatant & { id: string };
export const ally = (run: Run, m: Member, rules: Rules): Ally => ({
  ...combatant(displayMember(run, m), false, rules),
  id: m.id,
});
export const allies = (run: Run, rules: Rules) =>
  partyMembers(run.members).map((m) => ally(run, m, rules));

// Living Pokémon in boxes, trained up to the party's highest level. Ones with recorded stats
// stay as they are, because those stats belong to their current level.
export function benched(run: Run, party: Combatant[], rules: Rules) {
  const top = Math.max(0, ...party.map((m) => m.level));
  const stored = boxedMembers(run.members);
  return run.boxes
    .filter((box) => !isDead(box))
    .flatMap((box) => stored.get(box.id) ?? [])
    .map((m) => {
      const fixed = Object.keys(m.details ?? {}).some((key) => key.endsWith(" Stat"));
      return ally(run, { ...m, level: fixed ? m.level : Math.max(m.level, top) }, rules);
    });
}
export function planFor(run: Run, party: Combatant[], foes: Combatant[], rules: Rules) {
  const bench = benched(run, party, rules);
  return { bench, plan: fightPlan(party, foes, bench) };
}
