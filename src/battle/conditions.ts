import type { Details } from "../profile.ts";
import type { Rules } from "./generations.ts";

// Everything about a fight that isn't written in the run: the field, each side of it, and changes
// to one Pokémon to try out. It is plain data, so the editor, the API and anything that plays a
// fight forward can share one description of "what if". None of it is saved to the run.
export type Side = {
  stealthRock?: boolean;
  spikes?: number;
  // Only laid by a move in a planned fight. They change no single hit.
  toxicSpikes?: number;
  stickyWeb?: boolean;
  reflect?: boolean;
  lightScreen?: boolean;
  auroraVeil?: boolean;
  tailwind?: boolean;
  // From a partner in a double battle.
  helpingHand?: boolean;
  // Also only from a move in a planned fight.
  safeguard?: boolean;
  mist?: boolean;
  luckyChant?: boolean;
  // Its defender can be hit through a Ghost typing.
  foresight?: boolean;
};
export type FieldState = {
  weather?: string;
  terrain?: string;
  gravity?: boolean;
  trickRoom?: boolean;
  // Every hit is a critical one.
  crit?: boolean;
  // Two Pokémon out on each side. Moves that hit both foes and screens are weaker.
  double?: boolean;
  party?: Side;
  opponents?: Side;
};
export const boostStats = ["Atk", "Def", "SpA", "SpD", "Spe"] as const;
export type BoostStat = (typeof boostStats)[number];
export type Status = "brn" | "psn" | "tox" | "par" | "slp" | "frz";
// How one Pokémon stands right now.
export type Standing = {
  // Health left, in percent.
  hp?: number;
  status?: Status;
  boosts?: Partial<Record<BoostStat, number>>;
  // Terastallized to this type.
  tera?: string;
  // Number of strikes per use, keyed by move ID so a change of slot cannot transfer it.
  hits?: Record<string, number>;
  // Critical-hit previews in Matchups, keyed by the move, not the slot.
  crits?: string[];
};
// A standing, and details to try in place of the recorded ones. "" takes one away.
export type Tweak = Standing & { level?: number; moves?: string[]; details?: Details };
export type Conditions = { field?: FieldState; party?: Record<string, Tweak>; opponents?: Record<string, Tweak> };

// One attack's point of view.
export type Situation = Pick<FieldState, "weather" | "terrain" | "gravity" | "crit" | "double"> & {
  attacker?: Side;
  defender?: Side;
  // Abilities of the others out in a double battle: each side's partner, and both of them.
  abilities?: { attacker?: string; defender?: string; field: string[] };
  // How many times over the move's power counts, for ones that build up.
  power?: number;
  // An individual turn can override the number tried in Matchups.
  hits?: number;
};
export type Chance = { n: number; chance?: number; text: string };
export const facing = (field: FieldState = {}, from: "party" | "opponents"): Situation => ({
  weather: field.weather,
  terrain: field.terrain,
  gravity: field.gravity,
  crit: field.crit,
  double: field.double,
  attacker: from === "party" ? field.party : field.opponents,
  defender: from === "party" ? field.opponents : field.party,
});

export const statuses: Record<Status, string> = {
  brn: "Burned",
  psn: "Poisoned",
  tox: "Badly poisoned",
  par: "Paralyzed",
  slp: "Asleep",
  frz: "Frozen",
};
// What can happen in each generation's battles.
export function fieldOptions({ gen }: Pick<Rules, "gen">) {
  const since = <T>(first: number, ...list: T[]) => (gen >= first ? list : []);
  return {
    weather: [
      ...since(2, "Sun", "Rain", "Sand"),
      ...(gen >= 9 ? ["Snow"] : since(3, "Hail")),
      ...since(6, "Harsh Sunshine", "Heavy Rain", "Strong Winds"),
    ],
    terrain: [...since(6, "Electric", "Grassy", "Misty"), ...since(7, "Psychic")],
    gravity: gen >= 4,
    trickRoom: gen >= 4,
    double: gen >= 3,
    // The most layers of Spikes.
    spikes: gen < 2 ? 0 : gen === 2 ? 1 : 3,
    side: [
      ...since(4, "stealthRock" as const),
      "reflect" as const,
      "lightScreen" as const,
      ...since(7, "auroraVeil" as const),
      ...since(4, "tailwind" as const),
      ...since(3, "helpingHand" as const),
    ],
    boosts: gen === 1 ? (["Atk", "Def", "SpA", "Spe"] as const) : boostStats,
    items: gen >= 2,
    abilities: gen >= 3,
    tera: gen >= 9,
  };
}
export const isStatus = (value: unknown): value is Status => typeof value === "string" && Object.hasOwn(statuses, value);

// A Pokémon as it would be with the changes. A stat read off the game's screen belongs to the
// level, nature and training it was read with, so changing those falls back to an estimate.
export function tweaked<T extends { level: number; details?: Details }>(mon: T, tweak: Tweak = {}): T {
  if (tweak.level === undefined && !tweak.moves && !tweak.details) return mon;
  const details: Details = { ...mon.details };
  const trained = Object.keys(tweak.details ?? {}).some((key) => key === "nature" || / (IV|EV)$/.test(key));
  if (trained || (tweak.level !== undefined && tweak.level !== mon.level))
    for (const key of Object.keys(details)) if (key.endsWith(" Stat")) delete details[key as keyof Details];
  Object.assign(details, tweak.details);
  if (tweak.moves) {
    for (const key of ["move1", "move2", "move3", "move4", "extraMoves"] as const) delete details[key];
    tweak.moves.filter(Boolean).forEach((name, i) => {
      if (i < 4) details[("move" + (i + 1)) as "move1"] = name;
      else details.extraMoves = [details.extraMoves, name].filter(Boolean).join(", ");
    });
  }
  for (const key of Object.keys(details) as (keyof Details)[]) if (!details[key]) delete details[key];
  return { ...mon, level: tweak.level ?? mon.level, details };
}
export const boostFactor = (stage = 0) => (stage >= 0 ? (2 + stage) / 2 : 2 / (2 - stage));
