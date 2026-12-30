import { battleRules, typeList } from "./battle/generations.ts";
import { ally } from "./battle/team.ts";
import { isDead } from "./box.ts";
import { moveInfo, multiplier } from "./red/battle.ts";
import { rosterGen } from "./games.ts";
import { deathFor, type Member, type Run } from "./run.ts";
import { partyMembers } from "./utils/pokemon.ts";

// Abilities that change how much damage a type does, and the generation they began to.
const abilities: Record<string, { from: number; types: Record<string, number> }> = {
  Levitate: { from: 3, types: { Ground: 0 } },
  "Volt Absorb": { from: 3, types: { Electric: 0 } },
  "Water Absorb": { from: 3, types: { Water: 0 } },
  "Flash Fire": { from: 3, types: { Fire: 0 } },
  "Thick Fat": { from: 3, types: { Fire: 0.5, Ice: 0.5 } },
  "Motor Drive": { from: 4, types: { Electric: 0 } },
  "Dry Skin": { from: 4, types: { Water: 0, Fire: 1.25 } },
  Heatproof: { from: 4, types: { Fire: 0.5 } },
  // These two only drew attacks in until Generation V.
  "Lightning Rod": { from: 5, types: { Electric: 0 } },
  "Storm Drain": { from: 5, types: { Water: 0 } },
  "Sap Sipper": { from: 5, types: { Grass: 0 } },
  Fluffy: { from: 7, types: { Fire: 2 } },
  "Water Bubble": { from: 7, types: { Fire: 0.5 } },
  "Earth Eater": { from: 9, types: { Ground: 0 } },
  "Purifying Salt": { from: 9, types: { Ghost: 0.5 } },
  "Well-Baked Body": { from: 9, types: { Fire: 0 } },
};
export function abilityFactor(ability: string | undefined, type: string, factor: number, gen: number) {
  if (ability === "Wonder Guard" && gen >= 3) return factor > 1 ? factor : 0;
  const effect = ability && Object.hasOwn(abilities, ability) ? abilities[ability] : undefined;
  return effect && gen >= effect.from ? factor * (effect.types[type] ?? 1) : factor;
}

// Pokémon that could join the party: in a box, alive, and not in a box for the dead.
export function candidates(run: Run) {
  const dead = new Set(run.boxes.filter(isDead).map((b) => b.id));
  return run.members.filter((m) => !m.slot && !dead.has(m.box ?? "0") && !deathFor(run, m.id));
}

export type Row = {
  type: string;
  // What an attack of this type does to each Pokémon, in party order.
  factors: (number | null)[];
  weak: number;
  resist: number;
  immune: number;
  // The team's best hit on a Pokémon of only this type.
  best: { member: string; move: string; factor: number } | null;
};
// How a party takes and deals each type. For the current party unless given other members.
export function teamTypes(run: Run, team: Member[] = partyMembers(run.members), withAbilities = true) {
  const gen = rosterGen(run);
  const rules = battleRules(run.game, gen as Parameters<typeof battleRules>[1]);
  const mons = team.map((m) => ally(run, m, rules));
  const rows = typeList(rules.gen, rules.hack).map((type): Row => {
    const factors = mons.map((m) => {
      const factor = multiplier(type, m.types, rules.gen, rules.hack);
      if (factor === undefined) return null;
      return withAbilities ? abilityFactor(m.details?.ability, type, factor, gen) : factor;
    });
    let best: Row["best"] = null;
    for (const m of mons)
      for (const move of m.moves) {
        const info = moveInfo(move, rules);
        const factor = info && info.power > 1 ? multiplier(info.type, [type], rules.gen, rules.hack) : undefined;
        if (factor !== undefined && factor > (best?.factor ?? -1)) best = { member: m.id, move, factor };
      }
    const count = (test: (n: number) => boolean) => factors.filter((n) => n !== null && test(n)).length;
    return { type, factors, weak: count((n) => n > 1), resist: count((n) => n > 0 && n < 1), immune: count((n) => n === 0), best };
  });
  return {
    gen,
    abilities: withAbilities,
    members: mons.map(({ id, name, species, types, details, estimatedMoves }) => ({
      id, name: name ?? species, species, types, ...(details?.ability && { ability: details.ability }), estimatedMoves,
    })),
    rows,
  };
}
export type TeamTypes = ReturnType<typeof teamTypes>;

// Types that hurt more of the team than can take them, worst first.
export function weakSpots({ rows }: TeamTypes) {
  const score = (r: Row) => r.weak - r.resist - r.immune;
  return rows.filter((r) => r.weak > 1 && score(r) > 0).sort((a, b) => score(b) - score(a) || b.weak - a.weak);
}

// The moves that turn the party into a proposed one. Each newcomer trades places with someone leaving.
export function swapMoves(run: Run, proposed: string[]) {
  const party = partyMembers(run.members);
  const leaving = party.filter((m) => !proposed.includes(m.id));
  const joining = proposed.flatMap((id) => run.members.filter((m) => m.id === id && !m.slot));
  const home = (m?: Member) => (!m?.box || m.box === "0" ? 0 : m.box);
  return [
    ...leaving.map((m, i) => ({ member: m.id, value: home(joining[i]), base: m.versions.slot })),
    ...joining.map((m, i) => ({ member: m.id, value: leaving[i]?.slot ?? ("party" as const), base: m.versions.slot })),
  ];
}
