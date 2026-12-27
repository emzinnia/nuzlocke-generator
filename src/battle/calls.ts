import { moveChoices, moveID } from "../move-catalog.ts";
import { moveInfo, type Combatant } from "../red/battle.ts";
import { effectOf } from "./effects.ts";
import type { Scene } from "./fight.ts";
import type { Who } from "./turn.ts";

// Moves that use another move. These pick one at random, so a plan can say which.
export const drawing = ["metronome", "assist", "sleeptalk"];
// These have only one answer.
export const copying = ["mirrormove", "copycat", "mefirst", "naturepower"];
export const calling = [...drawing, ...copying];
const never = [
  ...calling, "counter", "mirrorcoat", "metalburst", "comeuppance", "protect", "detect", "endure", "kingsshield", "spikyshield", "banefulbunker", "obstruct", "silktrap", "burningbulwark", "destinybond", "mimic", "sketch", "transform", "struggle",
  "focuspunch", "beakblast", "shelltrap", "bide", "snore", "followme", "ragepowder", "helpinghand", "snatch", "magiccoat", "thief", "covet", "trick", "switcheroo", "feint", "chatter",
];
// Being asleep rules out a different few.
const wakeful = [...calling, "focuspunch", "beakblast", "shelltrap", "bide", "uproar", "chatter", "mimic", "sketch", "struggle"];
const known = new Map<string, string[]>();
export function drawable(name: string, teams: Record<Who, Combatant[]>, scene: Scene, side: Who, i: number): string[] {
  const id = moveID(name);
  const { rules } = teams[side][i];
  const movesOf = (j: number) => scene[side][j].moves ?? teams[side][j].moves;
  const real = (m: string) => !!moveInfo(m, rules);
  if (id === "sleeptalk") return movesOf(i).filter((m) => real(m) && !wakeful.includes(moveID(m)) && !effectOf(m).charge);
  if (id === "assist") return [...new Set(teams[side].flatMap((_, j) => (j === i ? [] : movesOf(j))))].filter((m) => real(m) && !never.includes(moveID(m)));
  if (id !== "metronome") return [];
  const key = [rules.gen, rules.group, rules.engine].join();
  let all = known.get(key);
  if (!all) {
    all = moveChoices(rules.gen, rules.za).map(({ value }) => value).filter((m) => !/^Hidden Power ./.test(m) && real(m) && !never.includes(moveID(m)));
    known.set(key, all);
  }
  return all;
}
export const copyable = (name: string) => !never.includes(moveID(name));
// Story fights are nearly all indoors, or on ground that acts the same.
export const natural = (gen: number, terrain?: string) =>
  gen === 3 ? "Swift" : ({ Electric: "Thunderbolt", Grassy: "Energy Ball", Misty: "Moonblast", Psychic: "Psychic" }[terrain ?? ""] ?? "Tri Attack");
