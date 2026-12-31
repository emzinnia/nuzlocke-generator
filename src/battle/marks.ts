import { moveID } from "../move-catalog.ts";
import type { Combatant } from "../red/battle.ts";
import type { Scene } from "./fight.ts";
import type { Who } from "./turn.ts";

// Effects that stay on a Pokémon until they run out or it leaves, such as confusion. The names are
// the ones the games' AI scripts use, so src/battle/ai.ts can look them up as they are.
export type Mark = {
  // Turns to go. Left out when it only ends by leaving.
  left?: number;
  // The team place of whoever did it, when it ends as they leave.
  by?: number;
  // The move it's about: the one disabled or repeated, or the one that traps it.
  move?: string;
};
export type Marks = Record<string, Mark>;

type On = "self" | "side" | "foe";
export const lasting: Record<string, [on: On, mark: string]> = {
  focusenergy: ["self", "FOCUS_ENERGY"], ingrain: ["self", "INGRAIN"], aquaring: ["self", "AQUA_RING"], magnetrise: ["self", "MAGNET_RISE"], destinybond: ["self", "DESTINY_BOND"],
  imprison: ["self", "IMPRISON"], camouflage: ["self", "CAMOUFLAGE"], mudsport: ["self", "MUD_SPORT"], watersport: ["self", "WATER_SPORT"], powertrick: ["self", "POWER_TRICK"],
  safeguard: ["side", "safeguard"], mist: ["side", "mist"], luckychant: ["side", "luckyChant"],
  confuseray: ["foe", "CONFUSION"], supersonic: ["foe", "CONFUSION"], sweetkiss: ["foe", "CONFUSION"], teeterdance: ["foe", "CONFUSION"], swagger: ["foe", "CONFUSION"], flatter: ["foe", "CONFUSION"],
  attract: ["foe", "ATTRACT"], nightmare: ["foe", "NIGHTMARE"], torment: ["foe", "TORMENT"], taunt: ["foe", "TAUNT"], encore: ["foe", "ENCORE"], disable: ["foe", "DISABLE"], yawn: ["foe", "YAWN"],
  meanlook: ["foe", "MEAN_LOOK"], block: ["foe", "MEAN_LOOK"], spiderweb: ["foe", "MEAN_LOOK"],
  embargo: ["foe", "EMBARGO"], healblock: ["foe", "HEAL_BLOCK"], foresight: ["foe", "FORESIGHT"], odorsleuth: ["foe", "FORESIGHT"], miracleeye: ["foe", "MIRACLE_EYE"],
  lockon: ["foe", "LOCK_ON"], mindreader: ["foe", "LOCK_ON"],
};
// The ones a planned fight plays out, as they read beside a Pokémon. The rest are only remembered.
export const markNames: Record<string, string> = {
  CONFUSION: "Confused", ATTRACT: "In love", TAUNT: "Taunted", ENCORE: "Encore", DISABLE: "Disabled", TORMENT: "Tormented", YAWN: "Drowsy", PERISH_SONG: "Perish Song", MEAN_LOOK: "Can’t leave", BIND: "Trapped",
  INGRAIN: "Ingrain", AQUA_RING: "Aqua Ring", MAGNET_RISE: "Magnet Rise", FOCUS_ENERGY: "Focus Energy", NIGHTMARE: "Nightmare", CURSE: "Cursed", DESTINY_BOND: "Destiny Bond", FORESIGHT: "Identified", EMBARGO: "Embargo", X_ACCURACY: "Can’t miss",
};
export const markWords: Record<string, string> = {
  CONFUSION: "is confused", ATTRACT: "falls in love", TAUNT: "falls for the taunt", TORMENT: "can’t use a move twice in a row", YAWN: "grows drowsy", MEAN_LOOK: "can’t leave", INGRAIN: "puts down roots", AQUA_RING: "surrounds itself with water",
  MAGNET_RISE: "floats up", FOCUS_ENERGY: "gets pumped, and lands more critical hits", NIGHTMARE: "starts having nightmares", CURSE: "is cursed", FORESIGHT: "is identified", EMBARGO: "can’t use items", X_ACCURACY: "can’t miss", PERISH_SONG: "hears the Perish Song, and faints in three turns", DESTINY_BOND: "will take whoever knocks it out along",
};
// How many ends of a turn each lasts, from fewest to most. Confusion counts tries at a move instead.
export function lastsFor(mark: string, gen: number): [number, number] | undefined {
  const spans: Record<string, [number, number]> = {
    CONFUSION: [2, 5],
    TAUNT: gen === 3 ? [2, 2] : gen === 4 ? [3, 5] : [3, 3],
    ENCORE: gen < 4 ? [3, 6] : gen === 4 ? [4, 8] : [3, 3],
    DISABLE: gen < 4 ? [2, 5] : gen === 4 ? [4, 7] : [4, 4],
    YAWN: [2, 2],
    PERISH_SONG: [4, 4],
    BIND: gen < 5 ? [2, 5] : [4, 5],
    MAGNET_RISE: [5, 5], EMBARGO: [5, 5], HEAL_BLOCK: [5, 5], LOCK_ON: [2, 2],
  };
  return spans[mark];
}
// What Baton Pass hands on.
export const handed = ["CONFUSION", "FOCUS_ENERGY", "INGRAIN", "AQUA_RING", "CURSE", "MAGNET_RISE", "PERISH_SONG", "MEAN_LOOK"];
// Marks that attacks leave, and how likely that is in percent.
const table: Record<string, string> = {
  CONFUSION: "Psybeam 10, Confusion 10, Signal Beam 10, Dizzy Punch 20, Dynamic Punch 100, Water Pulse 20, Hurricane 30, Rock Climb 20, Strange Steam 20, Axe Kick 30",
  BIND: "Wrap 100, Bind 100, Clamp 100, Fire Spin 100, Whirlpool 100, Sand Tomb 100, Magma Storm 100, Infestation 100, Thunder Cage 100, Snap Trap 100",
  MEAN_LOOK: "Spirit Shackle 100, Anchor Shot 100",
};
const left = new Map(Object.entries(table).flatMap(([mark, list]) => list.split(", ").map((entry): [string, [string, number]] => [moveID(entry.replace(/ \d+$/, "")), [mark, Number(entry.match(/\d+$/)![0])]])));
export function markLeft(id: string, gen: number): [mark: string, chance: number] | undefined {
  if (gen === 1 && id === "dizzypunch") return;
  // Where the recording mattered, take the highest chance it could give.
  if (id === "chatter") return ["CONFUSION", gen === 4 ? 31 : gen === 5 ? 10 : 100];
  const found = left.get(id);
  // Binding moves held their target still in Gen I, which isn't played out.
  if (!found || (gen === 1 && found[0] === "BIND")) return;
  return found;
}

// Accuracy and evasion, which change no damage and so stay apart from the other stages.
export type Sight = { acc?: number; eva?: number };
export function sightOf(id: string, gen: number): { on: "self" | "foe"; change: Sight; chance: number } | undefined {
  if (["honeclaws", "coil"].includes(id)) return { on: "self", change: { acc: 1 }, chance: 100 };
  if (id === "doubleteam" || id === "minimize") return { on: "self", change: { eva: id === "minimize" && gen > 4 ? 2 : 1 }, chance: 100 };
  if (["sandattack", "smokescreen", "flash", "kinesis"].includes(id)) return { on: "foe", change: { acc: -1 }, chance: 100 };
  if (id === "sweetscent") return { on: "foe", change: { eva: gen > 5 ? -2 : -1 }, chance: 100 };
  const chance = { mudslap: 100, octazooka: 50, leaftornado: 50, nightdaze: 40, muddywater: 30, mudbomb: 30, mirrorshot: 30 }[id];
  return chance ? { on: "foe", change: { acc: -1 }, chance } : undefined;
}
export const sightNames = { acc: "accuracy", eva: "evasion" } as const;
// How accuracy and evasion change a move's chance to hit.
export function sightFactor(user: Sight = {}, target: Sight = {}, gen: number) {
  const factor = (n: number) => (gen === 1 ? (n < 0 ? 2 / (2 - n) : (2 + n) / 2) : n < 0 ? 3 / (3 - n) : (3 + n) / 3);
  const [acc, eva] = [user.acc ?? 0, target.eva ?? 0];
  // The first two generations count them one after the other.
  return gen < 3 ? factor(acc) * factor(-eva) : factor(Math.max(-6, Math.min(6, acc - eva)));
}

// What keeps a Pokémon from switching out, if anything.
export function trappedBy(teams: Record<Who, Combatant[]>, scene: Scene, side: Who, i: number): string | undefined {
  const mon = teams[side][i],
    b = scene[side][i];
  const { gen } = mon.rules;
  const ability = b.ability ?? String(mon.model?.ability ?? ""),
    item = b.spent || b.marks?.EMBARGO ? "" : String(mon.model?.item ?? mon.details?.item ?? "");
  const types: readonly string[] = mon.types;
  if (item === "Shed Shell" || (gen > 5 && types.includes("Ghost"))) return;
  const marks = b.marks ?? {};
  if (marks.INGRAIN) return "Ingrain";
  const held = marks.MEAN_LOOK ?? marks.BIND;
  if (held) return held.move ?? "Mean Look";
  const foes = side === "party" ? "opponents" : "party";
  const airborne = !scene.field.gravity && item !== "Iron Ball" && (types.includes("Flying") || ability === "Levitate" || item === "Air Balloon" || !!marks.MAGNET_RISE);
  return scene.out[foes]
    .flatMap((j) => (j === null ? [] : [scene[foes][j].ability ?? String(teams[foes][j].model?.ability ?? "")]))
    .find((theirs) => (theirs === "Shadow Tag" && (gen === 3 || ability !== "Shadow Tag")) || (theirs === "Arena Trap" && !airborne) || (theirs === "Magnet Pull" && types.includes("Steel")));
}
