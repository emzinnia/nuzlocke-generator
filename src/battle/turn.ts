import { currentHP, damageOdds, hitRange, moveReach, strongestHit, type Combatant } from "../red/battle.ts";
import { holds, speed } from "./plan.ts";
import { facing, type FieldState, type Situation } from "./conditions.ts";

// One turn of a double battle: up to two Pokémon out on each side, each with a move and a target.
// Plain data in and out, so a fight could be played forward by feeding one turn into the next.
export type Who = "party" | "opponents";
export type Out = Record<Who, Combatant[]>;
// No move given means its strongest against the target. Null means it doesn't attack.
export type Order = { move?: string | null; target?: number };
export type Place = { side: Who; slot: number };
export type Hit = Place & { hp: number; min: number; max: number };
export type Step = Place & {
  move: string | null;
  // The slot it aims at, or null for a move that hits more than one.
  target: number | null;
  reach: "one" | "foes" | "all";
  // An ability on the other side drew the move away from its target.
  drawn: boolean;
  hits: Hit[];
  speed: number | null;
  // It's certain to faint before it can move.
  stopped: boolean;
};
// Everything that lands on one Pokémon, and how likely it is to faint from it.
export type Toll = { hp: number; left: number; min: number; max: number; chance: number };
export type Turn = { steps: Step[]; tolls: Record<Who, Toll[]> };

export const across = (side: Who): Who => (side === "party" ? "opponents" : "party");
const abilityOf = (mon?: Combatant) => mon?.model?.ability as string | undefined;

// An attack with everyone out: what the attacker's and the defender's partners add with abilities.
export function supported(field: FieldState, out: Out, from: Place, to: Place): Situation {
  const at = facing(field, from.side);
  if (!field.double) return at;
  // A move that hits its own partner meets that side's screens.
  if (from.side === to.side) at.defender = at.attacker;
  const rest = (["party", "opponents"] as const).flatMap((side) =>
    out[side].filter((_, slot) => !(side === from.side && slot === from.slot) && !(side === to.side && slot === to.slot)),
  );
  return {
    ...at,
    abilities: {
      attacker: abilityOf(out[from.side][1 - from.slot]),
      defender: abilityOf(out[to.side][1 - to.slot]),
      field: rest.map(abilityOf).filter((a): a is string => !!a),
    },
  };
}

const magnets: Record<string, [type: string, gen: number]> = {
  "Lightning Rod": ["Electric", 3],
  "Storm Drain": ["Water", 4],
};
const undrawn = ["Mold Breaker", "Teravolt", "Turboblaze", "Stalwart", "Propeller Tail"];
// Who a move at one target really hits. Until Gen IV these abilities only drew the other side's moves.
export function drawnTo(out: Out, from: Place, to: Place, type: string): Place {
  const attacker = out[from.side][from.slot];
  if (undrawn.includes(abilityOf(attacker) ?? "")) return to;
  const { gen } = attacker.rules;
  const pulls = ({ side, slot }: Place) => {
    const [kind, since] = magnets[abilityOf(out[side][slot]) ?? ""] ?? [];
    return kind === type && gen >= since! && (side !== from.side || gen >= 4);
  };
  if (pulls(to)) return to;
  const others: Place[] = [
    { side: to.side, slot: 1 - to.slot },
    { side: from.side, slot: 1 - from.slot },
  ];
  return others.find((p) => out[p.side][p.slot] && pulls(p)) ?? to;
}

type Blow = { odds: Map<number, number>; min: number; max: number; once: boolean };
function faintChance(target: Combatant, left: number, blows: Blow[]) {
  const landed = blows.filter((b) => b.max > 0);
  // Sturdy or a Focus Sash outlasts one hit from full health.
  if (!landed.length || (landed.length === 1 && landed[0].once && holds(target))) return 0;
  let totals = new Map([[0, 1]]);
  for (const { odds } of landed) {
    const next = new Map<number, number>();
    for (const [sum, p] of totals)
      for (const [n, q] of odds) {
        const total = Math.min(left, sum + n);
        next.set(total, (next.get(total) ?? 0) + p * q);
      }
    totals = next;
  }
  const chance = totals.get(left) ?? 0;
  return chance > 1 - 1e-9 ? 1 : chance;
}

export function playTurn(out: Out, orders: Record<Who, Order[]>, field: FieldState = {}): Turn {
  const blows: Record<Who, (Blow & { rank: number })[][]> = { party: out.party.map(() => []), opponents: out.opponents.map(() => []) };
  const queue = (["party", "opponents"] as const).flatMap((side) =>
    out[side].map((mon, slot) => {
      const { move: asked, target: wanted = 0 } = orders[side][slot] ?? {};
      const foes = across(side);
      const target = out[foes][wanted] ? wanted : 0;
      const from = { side, slot },
        aim = { side: foes, slot: target };
      const move = !out[foes].length || asked === null ? null : (asked ?? strongestHit(mon, out[foes][target], supported(field, out, from, aim))?.name ?? null);
      const { reach, priority, type } = moveReach(move, mon.rules);
      return { mon, from, aim, move, reach, type, priority, speed: speed(mon, field, field[side]) ?? null };
    }),
  );
  // Priority first, then Speed. Trick Room turns only Speed around. Ties share a rank.
  const pace = (q: (typeof queue)[number]) => (q.speed ?? 0) * (field.trickRoom ? -1 : 1);
  queue.sort((a, b) => b.priority - a.priority || pace(b) - pace(a));
  let rank = 0;
  const steps = queue.map((q, i): Step => {
    const { from, aim, move, reach, mon } = q;
    const last = queue[i - 1];
    if (last && (last.priority !== q.priority || pace(last) !== pace(q))) rank = i;
    const before = blows[from.side][from.slot].filter((b) => b.rank < rank);
    const stopped = faintChance(mon, currentHP(mon, Number(mon.stats[0].value) || 1), before) === 1;
    const struck = reach === "one" ? drawnTo(out, from, aim, q.type) : aim;
    const drawn = struck.side !== aim.side || struck.slot !== aim.slot;
    const places: Place[] =
      reach === "one"
        ? [struck]
        : [
            ...out[aim.side].map((_, slot) => ({ side: aim.side, slot })),
            ...(reach === "all" && out[from.side][1 - from.slot] ? [{ side: from.side, slot: 1 - from.slot }] : []),
          ];
    const hits = move === null || stopped ? [] : places.flatMap((to): Hit[] => {
      const target = out[to.side][to.slot];
      const at = supported(field, out, from, to);
      const hit = hitRange(mon, target, move, at);
      const roll = hit && damageOdds(mon, target, move, at);
      if (!hit || !roll) return [];
      blows[to.side][to.slot].push({ ...roll, min: hit.min, max: hit.max, rank });
      return [{ ...to, hp: hit.hp, min: hit.min, max: hit.max }];
    });
    return { ...from, move, target: reach === "one" ? aim.slot : null, reach, drawn, hits, speed: q.speed, stopped };
  });
  const toll = (side: Who) =>
    out[side].map((mon, slot): Toll => {
      const hp = Number(mon.stats[0].value) || 1;
      const left = currentHP(mon, hp);
      const all = blows[side][slot];
      const sum = (key: "min" | "max") => all.reduce((n, b) => n + b[key], 0);
      return { hp, left, min: sum("min"), max: sum("max"), chance: faintChance(mon, left, all) };
    });
  return { steps, tolls: { party: toll("party"), opponents: toll("opponents") } };
}
