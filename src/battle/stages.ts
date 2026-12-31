import { moveID } from "../move-catalog.ts";
import type { Combatant } from "../red/battle.ts";
import type { BoostStat } from "./conditions.ts";

// Stat changes a move always makes, on its user or its target. Chances aren't listed.
export type Stages = Partial<Record<BoostStat, number>>;
type Effect = { self?: Stages; foe?: Stages };
// One line per effect: who, what, then the moves. "all" is every stat.
const table = `
self Atk+1: Hone Claws, Howl, Meditate, Power-Up Punch, Sharpen
self Atk+2: Swords Dance
self Atk+6: Belly Drum
self Def+1: Defense Curl, Harden, Withdraw
self Def+2: Acid Armor, Barrier, Iron Defense, Shelter, Stuff Cheeks
self Def+3: Cotton Guard
self SpA+2: Nasty Plot
self SpA+1: Torch Song
self SpD+2: Amnesia
self Spe+1: Flame Charge, Rapid Spin, Trailblaze, Aqua Step, Aura Wheel, Esper Wing
self Spe+2: Agility, Autotomize, Rock Polish
self Atk+1 Def+1: Bulk Up, Coil
self Atk+1 SpA+1: Work Up
self Atk+1 Spe+1: Dragon Dance, Tidy Up
self Atk+1 Spe+2: Shift Gear
self Atk+1 Def+1 Spe+1: Victory Dance
self SpA+1 SpD+1: Calm Mind, Take Heart
self SpA+1 SpD+1 Spe+1: Quiver Dance
self SpA+2 SpD+2 Spe+2: Geomancy
self Atk+2 SpA+2 Spe+2 Def-1 SpD-1: Shell Smash
self Atk+2 SpA+2 Spe+2: Fillet Away
self all+1: Clangorous Soul, No Retreat
self Def+1 SpD+1: Cosmic Power, Defend Order, Stockpile
self Atk-1 Def-1: Superpower
self Def-1 SpD-1: Close Combat, Dragon Ascent, Headlong Rush, Armor Cannon
self SpA-2: Draco Meteor, Fleur Cannon, Leaf Storm, Overheat, Psycho Boost
self SpA-1: Make It Rain
self Spe-1: Hammer Arm, Ice Hammer
self Spe-2: Spin Out
self Def-1 SpD-1 Spe-1: V-create
self Def-1: Clanging Scales, Hyperspace Fury
foe Atk-1: Growl, Baby-Doll Eyes, Play Nice, Lunge, Chilling Water, Trop Kick, Breaking Swipe, Strength Sap
foe Atk-2: Charm, Feather Dance
foe Def-1: Leer, Tail Whip, Fire Lash, Grav Apple, Thunderous Kick
foe Def-2: Screech
foe SpA-1: Confide, Mystical Fire, Snarl, Struggle Bug, Skitter Smack, Spirit Break
foe SpA-2: Captivate, Eerie Impulse
foe SpD-1: Apple Acid
foe SpD-2: Fake Tears, Lumina Crash, Metal Sound, Acid Spray
foe Spe-1: Bulldoze, Drum Beating, Electroweb, Glaciate, Icy Wind, Low Sweep, Mud Shot, Pounce, Rock Tomb, String Shot, Sticky Web, Syrup Bomb, Tar Shot, Toxic Thread
foe Spe-2: Cotton Spore, Scary Face
foe Atk-1 Def-1: Tickle
foe Atk-1 SpA-1: Noble Roar, Parting Shot, Tearful Look
foe Atk-2 SpA-2: Memento
foe Atk+2 Def-2: Spicy Extract
foe Atk+2: Swagger
foe SpA+1: Flatter
`;
const effects = new Map<string, Effect>();
const every = (n: number): Stages => ({ Atk: n, Def: n, SpA: n, SpD: n, Spe: n });
for (const line of table.trim().split("\n")) {
  const [head, names] = line.split(": ");
  const [who, ...parts] = head.split(" ");
  const stages: Stages = {};
  for (const part of parts) {
    const [, stat, n] = /^(\w+?)([+-]\d)$/.exec(part)!;
    Object.assign(stages, stat === "all" ? every(Number(n)) : { [stat]: Number(n) });
  }
  for (const name of names.split(", ")) effects.set(moveID(name), { [who]: stages });
}
// The active weather and Pokémon can change before Growth is used.
export function inSun(weather: string | undefined, item: string | undefined, abilities: (string | undefined)[]) {
  return /Sun/.test(weather ?? "") && item !== "Utility Umbrella" && !abilities.some((a) => a === "Cloud Nine" || a === "Air Lock");
}
// Moves that did something else in earlier games.
function past(id: string, gen: number, sunny: boolean): Effect | undefined {
  if (id === "growth") {
    const stages = sunny ? 2 : 1;
    return { self: gen < 5 ? { SpA: 1 } : { Atk: stages, SpA: stages } };
  }
  if (id === "tailglow") return { self: { SpA: gen < 5 ? 2 : 3 } };
  if (id === "stringshot" && gen > 5) return { foe: { Spe: -2 } };
  // Charge only guards since Gen IV.
  if (id === "charge") return gen < 4 ? {} : { self: { SpD: 1 } };
  // Rapid Spin only speeds its user up since Gen VIII.
  if (id === "rapidspin" && gen < 8) return {};
  if (id === "stockpile" && gen < 4) return {};
}
const firm = ["Clear Body", "White Smoke", "Full Metal Body"];

const guarded: Record<string, BoostStat> = { "Hyper Cutter": "Atk", "Big Pecks": "Def" };
// What a change comes to after abilities that turn, double or block it. The stat Gen I calls
// Special goes by SpA.
export function landed(stages: Stages, mon: Combatant, hostile: boolean): Stages | undefined {
  const ability = (mon.model?.ability as string | undefined) ?? "";
  const out: Stages = {};
  for (const [stat, n] of Object.entries(stages) as [BoostStat, number][]) {
    const change = ability === "Contrary" ? -n : ability === "Simple" ? n * 2 : n;
    if (hostile && change < 0 && (firm.includes(ability) || guarded[ability] === stat)) continue;
    out[mon.rules.gen === 1 && stat === "SpD" ? "SpA" : stat] = change;
  }
  return Object.keys(out).length ? out : undefined;
}
// What using the move would change.
export function stagesOf(name: string, user: Combatant, foe?: Combatant, sunny = false): Effect {
  const id = moveID(name);
  let effect = past(id, user.rules.gen, sunny) ?? effects.get(id) ?? {};
  if (id === "curse" && !user.types.includes("Ghost")) effect = { self: { Atk: 1, Def: 1, Spe: -1 } };
  const self = effect.self && landed(effect.self, user, false),
    other = effect.foe && foe && landed(effect.foe, foe, true);
  return { ...(self && { self }), ...(other && { foe: other }) };
}
// Stages stop at six either way.
export function staged(before: Stages = {}, change: Stages) {
  const after = { ...before };
  for (const [stat, n] of Object.entries(change) as [BoostStat, number][]) after[stat] = Math.max(-6, Math.min(6, (after[stat] ?? 0) + n));
  return after;
}
export const signed = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n);
