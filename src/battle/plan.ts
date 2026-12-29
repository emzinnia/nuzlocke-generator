import { currentHP, hitRange, moveInfo, strongestHit, type Combatant } from "../red/battle.ts";
import { boostFactor, facing, type FieldState, type Side, type Situation } from "./conditions.ts";

// A race between two Pokémon from the health they have, each using its strongest hit. It plays out the
// worst case for the player: their lowest rolls against the opponent's highest.
export type Race = {
  // From best to worst: wins above half health, wins, wins with average rolls, can't be
  // worked out, or doesn't win.
  result: "safe" | "wins" | "risky" | "unknown" | "loses";
  move?: string;
  // The opponent's strongest hit back.
  answer?: string;
  // Turns to knock the opponent out, and hits the player's Pokémon can take. Null is never.
  turns: number | null;
  survives: number | null;
  // Highest share of health lost before winning, in percent. Null when it might not win.
  cost: number | null;
  faster: boolean | null;
};
export const order = ["safe", "wins", "risky", "unknown", "loses"];
// Nobody trades this many hits without a critical hit, a status or a Potion deciding it.
const longest = 10;

// Abilities that double Speed in their own weather or terrain.
const quick: Record<string, string[]> = {
  "Swift Swim": ["Rain", "Heavy Rain"],
  Chlorophyll: ["Sun", "Harsh Sunshine"],
  "Sand Rush": ["Sand"],
  "Slush Rush": ["Hail", "Snow"],
  "Surge Surfer": ["Electric"],
};
export function speed(mon: Combatant, field: FieldState = {}, side: Side = {}) {
  const value = Number(mon.stats[3].value);
  if (!Number.isFinite(value)) return;
  const { status, boosts } = mon.standing ?? {};
  // The items that always change Speed.
  const item = mon.details?.item;
  const ability = mon.model?.ability as string | undefined;
  let result = Math.floor(value * boostFactor(boosts?.Spe));
  result = Math.floor(result * (item === "Choice Scarf" ? 1.5 : item === "Iron Ball" ? 0.5 : 1));
  if (quick[ability ?? ""]?.some((on) => on === field.weather || on === field.terrain)) result *= 2;
  if (side.tailwind) result *= 2;
  if (status && ability === "Quick Feet") return Math.floor(result * 1.5);
  return status === "par" ? Math.floor(result / (mon.rules.gen > 6 ? 2 : 4)) : result;
}
// Above zero when the first one moves first. Trick Room turns the order around.
export function lead(mine: Combatant, foe: Combatant, field: FieldState = {}) {
  const a = speed(mine, field, field.party),
    b = speed(foe, field, field.opponents);
  return a === undefined || b === undefined ? undefined : field.trickRoom ? b - a : a - b;
}
// Sturdy and a Focus Sash always leave a Pokémon at full health standing after one hit.
export function holds({ rules, model, details, standing }: Combatant) {
  if ((standing?.hp ?? 100) < 100) return false;
  return details?.item === "Focus Sash" || (rules.gen > 4 && model?.ability === "Sturdy");
}
// Whether some of the opponent's damage is missing. That isn't the same as taking none: a
// type the game doesn't have, for example, leaves every attack against it unrated.
function unrated(foe: Combatant, mine: Combatant, rated: boolean, at: Situation) {
  if (!foe.moves.length) return true;
  return foe.moves.some((name) => {
    const move = moveInfo(name, foe.rules);
    if (!move) return !rated;
    return move.kind !== "Status" && (move.power > 1 || !rated) && !hitRange(foe, mine, name, at);
  });
}
const uses = ({ hp, hits = 1 }: { hp: number; hits?: number }, damage: number, target: Combatant) =>
  damage > 0 ? Math.max(hits === 1 && holds(target) ? 2 : 1, Math.ceil(currentHP(target, hp) / damage)) : Infinity;
const finite = (n: number) => (Number.isFinite(n) ? n : null);

export function race(mine: Combatant, foe: Combatant, field: FieldState = {}): Race {
  const taking = facing(field, "opponents");
  const out = strongestHit(mine, foe, facing(field, "party"));
  const back = strongestHit(foe, mine, taking);
  const ahead = lead(mine, foe, field);
  const faster = ahead ? ahead > 0 : null;
  // The slower side takes a hit before each of its own. A tie counts as slower.
  const first = faster === true;
  const turns = out ? uses(out, out.min, foe) : Infinity;
  const survives = back ? uses(back, back.max, mine) : Infinity;
  const beats = (t: number, s: number) => t <= longest && (first ? t <= s : t < s);
  const taken = back && Number.isFinite(turns) ? ((first ? turns - 1 : turns) * back.max * 100) / back.hp : 0;
  const won = beats(turns, survives);
  const typical =
    !!out &&
    beats(
      uses(out, (out.min + out.max) / 2, foe),
      back ? uses(back, (back.min + back.max) / 2, mine) : Infinity,
    );
  const unknown = (won || typical) && unrated(foe, mine, !!back, taking);
  return {
    result: unknown ? "unknown" : won ? (taken <= 50 ? "safe" : "wins") : typical ? "risky" : "loses",
    ...(out && { move: out.name }),
    ...(back && { answer: back.name }),
    turns: finite(turns),
    survives: finite(survives),
    cost: won && !unknown ? Math.ceil(taken) : null,
    faster,
  };
}
const compare = (a: Race, b: Race) =>
  order.indexOf(a.result) - order.indexOf(b.result) ||
  (a.cost ?? 999) - (b.cost ?? 999) ||
  (a.turns ?? 99) - (b.turns ?? 99) ||
  (b.survives ?? 99) - (a.survives ?? 99);
export const beaten = (race: Race) => race.result === "safe" || race.result === "wins";

export function fightPlan(party: Combatant[], foes: Combatant[], bench: Combatant[] = [], field: FieldState = {}) {
  const races = party.map((mine) => foes.map((foe) => race(mine, foe, field)));
  const opponents = foes.map((_, opponent) => {
    const ranked = party
      .map((_, member) => ({ member, ...races[member][opponent] }))
      .sort((a, b) => compare(a, b) || a.member - b.member);
    return {
      opponent,
      best: ranked[0] ?? null,
      // Party members this opponent can knock out from full health in one hit.
      oneShots: ranked.filter((r) => r.survives === 1).map((r) => r.member).sort((a, b) => a - b),
    };
  });
  const open = opponents.filter(({ best }) => !best || !beaten(best)).map((o) => o.opponent);
  // Pokémon waiting in a box that beat an opponent nobody in the party does.
  const help = bench
    .map((mon, index) => ({
      bench: index,
      covers: open.flatMap((opponent) => {
        const result = race(mon, foes[opponent], field);
        return beaten(result) ? [{ opponent, ...result }] : [];
      }),
    }))
    .filter((b) => b.covers.length)
    .sort((a, b) => b.covers.length - a.covers.length || compare(a.covers[0], b.covers[0]) || a.bench - b.bench)
    .slice(0, 3);
  return {
    races,
    opponents,
    covered: foes.length - open.length,
    // Opponents without a safe answer, hardest first.
    threats: open.sort(
      (a, b) => opponents[b].oneShots.length - opponents[a].oneShots.length || a - b,
    ),
    bench: help,
  };
}
export type Plan = ReturnType<typeof fightPlan>;
