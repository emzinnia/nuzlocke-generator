import { moveID } from "../move-catalog.ts";
import { multiplier } from "../red/battle.ts";
import type { Board, Choice, Mind } from "./ai.ts";

// How a trainer in Gen I or II decides what to do. These games keep their rules in code rather than
// a script, so they're written out here from the pret disassemblies, one rule at a time and in the
// same order. Low scores win. The games' bugs are kept, because they decide what really happens.
// tools/early-ai.mjs gathers the facts the rules look up.
export type EarlyData = {
  moves: Record<string, [effect: string, power: number, type: string, accuracy?: number, pp?: number]>;
  lists: Record<string, string[]>;
  chart: [attack: string, defense: string, factor: number][];
  habits: Record<string, [step: string, value?: string | number][]>;
};
type Spot = { side: "party" | "opponents"; i: number };
export type EarlyMind = Mind & { early: EarlyData };

const percent = (n: number) => Math.floor((n * 255) / 100);
const special = ["Fire", "Water", "Grass", "Electric", "Psychic", "Ice", "Dragon", "Dark"];
const statuses = ["SLEEP", "TOXIC", "POISON", "PARALYZE"];

// The moves in the order they're known. One that can't be used now still has its place.
function known(board: Board, i: number, able?: string[]) {
  const own = (board.scene.opponents[i].moves ?? board.teams.opponents[i].moves).slice(0, 4);
  const usable = (able ?? own).map(moveID);
  return { own, usable, only: usable.every((id) => !own.some((m) => moveID(m) === id)) || usable.length === 1 ? (able ?? own)[0] : undefined };
}
const others = (board: Board, i: number) => board.scene.opponents.flatMap((b, j) => (j !== i && b.hp > 0 ? [j] : []));

// Which move it goes for.
export function earlyMove(mind: EarlyMind, board: Board, i: number, able?: string[]): Choice {
  const { own, usable, only } = known(board, i, able);
  if (!usable.length) return { act: { move: null } };
  if (only !== undefined) return { act: { move: only } };
  const foe = board.scene.out.party[0];
  if (!own.length || foe == null) return { act: {} };
  const scores = mind.gen === 1 ? firstScores(mind, board, i, foe, own) : secondScores(mind, board, i, foe, own);
  const least = Math.min(...scores.filter((_, at) => usable.includes(moveID(own[at]))));
  const best = scores.map((n, at) => n === least && usable.includes(moveID(own[at])));
  // Both draw one of four places until it's one of the best. Gen I's places aren't quite equal.
  for (;;) {
    const n = Math.floor(board.random() * 256);
    const at = mind.gen === 1 ? (n < 63 ? 0 : n < 127 ? 1 : n < 190 ? 2 : 3) : n & 3;
    if (best[at]) return { act: { move: own[at] } };
  }
}

function firstScores({ early, flags, habit, script }: EarlyMind, board: Board, i: number, foe: number, own: string[]) {
  const factsOf = (name: string) => early.moves[moveID(name)] ?? ["NO_ADDITIONAL_EFFECT", 0, "Normal"];
  const scores = own.map(() => 10);
  const types = board.typesOf("party", foe);
  // It takes the first line of the type chart that fits either type. Nothing found counts as 16, not 10.
  const factor = (type: string) => {
    const line = early.chart.find(([a, d]) => a === type && types.includes(d));
    if (line && script === "yellow" && habit === "LoreleiAI" && board.teams.opponents[i].species === "Dewgong" && board.random() * 256 < 102) return 16;
    return line ? line[2] : 16;
  };
  if (flags & 1 && board.scene.party[foe].status)
    own.forEach((m, at) => {
      const [effect, power] = factsOf(m);
      if (!power && ["SLEEP_EFFECT", "POISON_EFFECT", "PARALYZE_EFFECT", "EFFECT_01"].includes(effect)) scores[at] += 5;
    });
  // Only on its second turn since the last one fell.
  if (flags & 2 && board.acted === 1) own.forEach((m, at) => (scores[at] -= early.lists.encouraged.includes(factsOf(m)[0]) ? 1 : 0));
  if (flags & 4)
    own.forEach((m, at) => {
      const type = factsOf(m)[2];
      const found = factor(type);
      if (found > 16) scores[at]--;
      const better = () => own.some((other) => {
        const [effect, power, t] = factsOf(other);
        return ["SUPER_FANG_EFFECT", "SPECIAL_DAMAGE_EFFECT", "FLY_EFFECT"].includes(effect) || (t !== type && power > 0);
      });
      if (found < 16 && better()) scores[at]++;
    });
  return scores;
}

// What the Gen II rules can see of the fight.
function view({ early }: EarlyMind, board: Board, i: number, foe: number) {
  const { scene, teams, field, typesOf, memoOf } = board;
  const me = scene.opponents[i],
    them = scene.party[foe];
  const mine = memoOf("opponents", i),
    theirs = memoOf("party", foe);
  const own = (me.moves ?? teams.opponents[i].moves).slice(0, 4);
  const factsOf = (name: string) => early.moves[moveID(name)] ?? ["NORMAL_HIT", 0, "Normal", 255, 0];
  // How well a type does, out of 10. Being identified takes away a Ghost's immunities.
  const match = (type: string, types: readonly string[], identified = !!them.marks?.FORESIGHT) =>
    [...new Set(types)].reduce((n, t) => (identified && t === "Ghost" && ["Normal", "Fighting"].includes(type) ? n : Math.floor(n * (multiplier(type, [t], 2) ?? 1))), 10);
  const [myTypes, foeTypes] = [typesOf("opponents", i), typesOf("party", foe)];
  const shown = theirs.used.slice(-4);
  // How well it stands against you: 10 is even, and more is better. It means to look at the types of
  // the moves on both sides, but every check uses the type of the move it has in mind.
  function standing(type: string) {
    let n = 10;
    const [against, back] = [match(type, myTypes), match(type, foeTypes)];
    if (!shown.length) n -= against > 10 ? new Set(foeTypes).size : 0;
    else if (shown.some((m) => factsOf(m)[1])) n += against > 10 ? -1 : against === 10 ? 0 : against ? 1 : 2;
    else n += 2;
    let c = 0;
    if (back) for (const m of own) if (factsOf(m)[1]) c = back > 10 ? 100 : back === 10 ? c + 6 : c + 1;
    return n + (!c ? -2 : c < 5 ? -1 : c < 100 ? 0 : 1);
  }
  const damage = (name: string) => {
    const [effect, power] = factsOf(name);
    // Its own sums use a power of 1 for moves whose power depends on something.
    return power === 1 && !["STATIC_DAMAGE", "LEVEL_DAMAGE", "PSYWAVE", "SUPER_FANG"].includes(effect) ? (match(factsOf(name)[2], foeTypes) ? 2 : 0) : board.damage({ side: "opponents", i }, { side: "party", i: foe } as Spot, name);
  };
  return { me, them, mine, theirs, own, factsOf, match, myTypes, foeTypes, shown, standing, damage, field };
}

function secondScores(mind: EarlyMind, board: Board, i: number, foe: number, own: string[]) {
  const { early, flags, script } = mind;
  const { me, them, mine, theirs, factsOf, match, myTypes, foeTypes, shown, standing, damage, field } = view(mind, board, i, foe);
  const { scene, teams, random } = board;
  const { lists } = early;
  const crystal = script === "crystal";
  const scores = own.map(() => 20);
  const ids = own.map(moveID);
  const effects = own.map((m) => factsOf(m)[0]);
  const under = (n: number) => Math.floor(random() * 256) < n;
  const fifth = () => under(percent(20) - 1),
    half = () => under(percent(50) + 1);
  // Above a half or a quarter, and not merely at it.
  const above = (b: typeof me, part: number) => b.hp * part > b.max;
  const full = (b: typeof me) => b.hp === b.max;
  const fast = board.speedOf("opponents", i) > board.speedOf("party", foe);
  const has = (b: typeof me, ...names: string[]) => names.some((n) => b.marks?.[n]);
  const [accuracy, evasion] = [(b: typeof me) => b.sight?.acc ?? 0, (b: typeof me) => b.sight?.eva ?? 0];
  const stages = (b: typeof me) => [b.boosts.Atk, b.boosts.Def, b.boosts.Spe, b.boosts.SpA, b.boosts.SpD, accuracy(b), evasion(b)].map((n) => n ?? 0);
  const last = theirs.seen ? moveID(theirs.seen) : undefined;
  const alone = !others(board, i).length;
  const yourLast = !scene.party.some((b, j) => j !== foe && b.hp > 0);
  const hidden = !!them.charging?.hidden;
  const { weather = "" } = field;
  const [sun, rain, sand] = [/Sun/.test(weather), /Rain/.test(weather), weather === "Sand"];
  const [covered, open] = [field.opponents ?? {}, field.party ?? {}];
  const asleep = me.status === "slp",
    toxic = them.status === "tox";

  // Moves that would do nothing.
  function wasted(effect: string): boolean {
    switch (effect) {
      case "DREAM_EATER": return them.status !== "slp";
      case "HEAL": case "MORNING_SUN": case "SYNTHESIS": case "MOONLIGHT": return full(me);
      case "LIGHT_SCREEN": return !!covered.lightScreen;
      case "MIST": return !!covered.mist;
      case "FOCUS_ENERGY": return has(me, "FOCUS_ENERGY");
      case "CONFUSE": return has(them, "CONFUSION") || !!open.safeguard;
      case "REFLECT": return !!covered.reflect;
      case "SUBSTITUTE": return !!me.decoy;
      case "LEECH_SEED": return !!them.seeded;
      case "DISABLE": return has(them, "DISABLE");
      case "ENCORE": return has(them, "ENCORE");
      case "SNORE": case "SLEEP_TALK": return !asleep;
      case "MEAN_LOOK": return has(them, "MEAN_LOOK");
      // Any status will do.
      case "NIGHTMARE": return !them.status || has(them, "NIGHTMARE");
      case "SPIKES": return !!open.spikes;
      case "FORESIGHT": return has(them, "FORESIGHT");
      case "PERISH_SONG": return has(them, "PERISH_SONG");
      case "SANDSTORM": return sand;
      case "ATTRACT": {
        const genders = [teams.opponents[i].details?.gender, teams.party[foe].details?.gender];
        return has(them, "ATTRACT") || genders.includes("Genderless") || (!!genders[0] && genders[0] === genders[1]);
      }
      case "SAFEGUARD": return !!covered.safeguard;
      case "RAIN_DANCE": return rain;
      case "SUNNY_DAY": return sun;
      case "TELEPORT": return true;
      case "SWAGGER": return has(them, "CONFUSION");
      default: return false;
    }
  }

  // What each move is good for. Returns how much to add.
  function smart(at: number): number {
    const [effect, , type] = factsOf(own[at]);
    const reach = match(type, foeTypes);
    switch (effect) {
      case "SLEEP": return effects.some((e) => ["DREAM_EATER", "NIGHTMARE"].includes(e)) && !half() ? -2 : 0;
      case "LEECH_HIT":
        if (reach < 10) return under(percent(39) + 1) ? 0 : 1;
        return reach === 10 || full(me) || fifth() ? 0 : -1;
      case "LOCK_ON": {
        const weak = own.map((m) => (factsOf(m)[3] ?? 255) < percent(71) - 1);
        if (has(them, "LOCK_ON")) {
          weak.forEach((yes, j) => yes && (scores[j] -= 2));
          return 10;
        }
        if (!above(me, 4) || (!above(me, 2) && !fast)) return 1;
        if (evasion(them) < 3) {
          if (evasion(them) >= 1) return 0;
          if (accuracy(me) >= -2) return accuracy(me) < 0 || own.some((m, j) => weak[j] && match(factsOf(m)[2], foeTypes) >= 10) ? 0 : 1;
        }
        return half() ? 0 : -2;
      }
      case "SELFDESTRUCT":
        if ((crystal && alone && !yourLast) || above(me, 2)) return 3;
        return !above(me, 4) || under(percent(8)) ? 0 : 3;
      case "DREAM_EATER": return under(percent(10)) ? 0 : -3;
      case "EVASION_UP": case "ACCURACY_DOWN": {
        const up = effect === "EVASION_UP";
        if (up && evasion(me) >= 6) return 10;
        const b = up ? me : them;
        let n = 0;
        if (up ? full(me) : full(them) && above(me, 2)) {
          if (toxic || under(percent(70))) return -2;
        } else if (!above(b, 4)) n = 2;
        else if (under(percent(4))) return -2;
        else if (above(b, 2)) {
          if (fifth()) return -2;
        } else if (!half()) n = 2;
        if (toxic) return n + (under(percent(31) + 1) ? 0 : -2);
        if (them.seeded) return n + (half() ? 0 : -1);
        if (accuracy(them) >= evasion(me) && ((last === "furycutter" && (theirs.run ?? 0) > 0) || them.going?.times)) return n - 2;
        return n + 1;
      }
      case "ALWAYS_HIT": return (accuracy(me) < -2 || evasion(them) >= 3) && !fifth() ? -2 : 0;
      case "MIRROR_MOVE":
        if (!last) return fast ? 10 : 0;
        if (!lists.useful.includes(last) || half()) return 0;
        return fast && !under(percent(10)) ? -2 : -1;
      case "RESET_STATS":
        if (!stages(me).some((n) => n < -2) && !stages(them).some((n) => n > 2)) return 1;
        return under(percent(16)) ? 0 : -1;
      case "BIDE": return full(me) || under(percent(10)) ? 0 : 1;
      case "FORCE_SWITCH": case "BATON_PASS": return standing(type) < 10 ? 0 : 1;
      case "HEAL": case "MORNING_SUN": case "SYNTHESIS": case "MOONLIGHT":
        if (!above(me, 4)) return under(percent(10)) ? 0 : -2;
        return above(me, 2) ? 1 : 0;
      case "TOXIC": case "LEECH_SEED": return above(them, 2) ? 0 : 1;
      case "LIGHT_SCREEN": case "REFLECT": return full(me) || under(percent(8)) ? 0 : 1;
      case "OHKO": return teams.opponents[i].level < teams.party[foe].level ? 10 : above(them, 2) ? 0 : 1;
      case "TRAP_TARGET":
        if (!has(them, "BIND") && (toxic || has(them, "ATTRACT", "FORESIGHT", "NIGHTMARE") || them.going?.times || !theirs.took)) return !above(me, 4) || half() ? 0 : -2;
        return half() ? 0 : 1;
      case "RAZOR_WIND":
        if (me.marks?.PERISH_SONG && me.marks.PERISH_SONG.left! < 3) return 1;
        if (shown.some((m) => factsOf(m)[0] === "PROTECT")) return 6;
        if (!has(me, "CONFUSION") && above(me, 2)) return 0;
        return under(percent(79) - 1) ? 0 : 1;
      case "CONFUSE":
        if (above(them, 2)) return 0;
        return (under(percent(10)) ? 0 : 1) + (above(them, 4) ? 0 : 1);
      case "SP_DEF_UP_2":
        if (!above(me, 2) || (me.boosts.SpD ?? 0) >= 4) return 1;
        return (me.boosts.SpD ?? 0) >= 2 || !foeTypes.some((t) => special.includes(t)) || fifth() ? 0 : -2;
      case "FLY": return hidden && fast ? -3 : 0;
      case "SUPER_FANG": return above(them, 4) ? 0 : 1;
      case "PARALYZE":
        if (!above(them, 4)) return half() ? 0 : 1;
        return fast || !above(me, 4) || fifth() ? 0 : -2;
      case "SPEED_DOWN_HIT": return ids[at] !== "icywind" || !above(me, 4) || theirs.took || fast || under(percent(12)) ? 0 : -2;
      case "SUBSTITUTE": return above(me, 2) ? 0 : 10;
      case "HYPER_BEAM":
        if (above(me, 2)) return under(crystal ? percent(16) : percent(35) + 1) ? 0 : half() ? 1 : 2;
        return above(me, 4) || half() ? 0 : -1;
      case "RAGE":
        if (me.rage !== undefined) return (half() ? 0 : -1) - Math.min(2, Math.max(0, me.rage - 1));
        return !above(me, 2) ? 1 : fifth() ? -1 : 0;
      case "MIMIC": {
        if (!last) return fast ? 10 : 1;
        const like = match(factsOf(last)[2], foeTypes);
        if (!above(me, 2) || like < 10) return 1;
        const n = like > 10 && !half() ? -1 : 0;
        return n - (lists.useful.includes(last) && !half() ? 1 : 0);
      }
      case "COUNTER": case "MIRROR_COAT": {
        const kind = (m: string) => factsOf(m)[1] > 0 && special.includes(factsOf(m)[2]) === (effect === "MIRROR_COAT");
        const count = shown.filter(kind).length;
        if (!count) return 1;
        return (count >= 3 || (last && kind(last))) && !under(percent(39) + 1) ? -1 : 0;
      }
      case "ENCORE": {
        if (!fast) return 3;
        if (!them.last) return 10;
        const [, force, kind] = factsOf(them.last);
        const back = force ? match(kind, myTypes) : 10;
        if (back > 0 && back < 10) return 0;
        if (back && !(last && lists.encore.includes(last))) return 3;
        return under(percent(28) - 1) ? 0 : -2;
      }
      case "PAIN_SPLIT": return me.hp * 2 > them.hp ? 1 : 0;
      // Not on the turn it's about to wake up.
      case "SNORE": case "SLEEP_TALK": return asleep && !(me.clock ?? 0) ? 3 : -3;
      case "SPITE": {
        if (!last) return fast ? 10 : half() ? 0 : 1;
        // Your moves are taken to be fresh.
        const pp = factsOf(last)[4] ?? 0;
        if (!(them.moves ?? teams.party[foe].moves).some((m) => moveID(m) === last)) return 0;
        return pp < 6 ? (under(percent(39) + 1) ? 0 : -2) : pp >= 15 || under(percent(39) + 1) ? 1 : 0;
      }
      case "DESTINY_BOND": case "REVERSAL": case "SKULL_BASH": return above(me, 4) ? 1 : 0;
      case "HEAL_BELL":
        if (!scene.opponents.some((b) => b.hp > 0 && b.status)) return 10;
        if (!me.status) return 0;
        return -1 - (["frz", "slp"].includes(me.status) && !half() ? 2 : 0);
      case "PRIORITY_HIT": return fast ? 0 : hidden ? 10 : damage(own[at]) > them.hp ? -3 : 0;
      case "THIEF": return 30;
      // Before you've moved, the games read past the end of a table here. That's taken to do nothing.
      case "CONVERSION2": return them.last && !under(percent(10)) ? 1 : 0;
      case "DISABLE":
        if (fast && last && lists.useful.includes(last)) return under(percent(39) + 1) ? 0 : -1;
        return under(percent(8)) ? 0 : 1;
      case "MEAN_LOOK":
        if (!above(me, 2)) return 1;
        if (yourLast) return 10;
        // It means to check whether you're badly poisoned, but checks itself.
        if (me.status === "tox" || them.going?.times || has(them, "ATTRACT", "FORESIGHT", "NIGHTMARE")) return fifth() ? 0 : -3;
        return standing(type) >= 11 ? 0 : 1;
      case "NIGHTMARE": return half() ? 0 : -1;
      case "FLAME_WHEEL": return me.status === "frz" ? -5 : 0;
      case "CURSE": {
        if (!myTypes.includes("Ghost")) {
          const raised = me.boosts.Atk ?? 0;
          if (!above(me, 2) || raised >= 4) return 1;
          if (raised >= 2) return 0;
          if (foeTypes[0] === "Ghost") return 2;
          return foeTypes.some((t) => special.includes(t)) || fifth() ? 0 : -2;
        }
        if (crystal) {
          if (has(them, "CURSE")) return 10;
          if (alone && !yourLast) return 4;
          if (alone || !yourLast) {
            if (!above(me, 4)) return 4;
            if (!above(me, 2)) return 2;
            if (!full(me) || theirs.took) return 0;
          }
        } else {
          if (!above(me, 4)) return 10;
          if (!above(me, 2)) return 1;
          if (has(them, "CURSE")) return 10;
          if (theirs.took) return 0;
        }
        return half() ? 0 : -2;
      }
      case "PROTECT": {
        if (!mine.guards && !has(them, "LOCK_ON") && ((last === "furycutter" && (theirs.run ?? 0) >= 3) || them.charging || toxic || them.seeded || has(them, "CURSE") || (them.going?.times ?? 0) >= 3)) return fifth() ? 0 : -1;
        return (mine.guards ? 1 : 0) + (under(percent(8)) ? 0 : 2);
      }
      case "FORESIGHT":
        if (accuracy(me) < -2 || evasion(them) >= 3 || foeTypes.includes("Ghost")) return under(percent(39) + 1) ? 0 : -2;
        return under(percent(8)) ? 0 : 1;
      case "PERISH_SONG":
        if (alone) return 5;
        if (has(me, "MEAN_LOOK")) return half() ? 0 : -1;
        return standing(type) < 10 || half() ? 0 : 1;
      case "SANDSTORM":
        if (foeTypes.some((t) => ["Rock", "Ground", "Steel"].includes(t))) return 2;
        return !above(them, 2) ? 1 : half() ? 0 : -1;
      case "ENDURE":
        if (mine.guards || full(me)) return 2;
        if (above(me, 4)) return 1;
        if (effects.includes("REVERSAL")) return fifth() ? 0 : -3;
        return has(me, "LOCK_ON") && !half() ? -2 : 0;
      case "FURY_CUTTER": case "ROLLOUT": {
        const count = effect === "FURY_CUTTER" && me.last && moveID(me.last) === "furycutter" ? (mine.run ?? 0) : 0;
        const n = -[0, 1, 3, 6][Math.min(3, count)];
        if (has(me, "ATTRACT", "CONFUSION") || me.status === "par" || !above(me, 4) || accuracy(me) < 0 || evasion(them) >= 1) return n + (fifth() ? 0 : 1);
        return n + (under(percent(79) - 1) ? -2 : 0);
      }
      case "SWAGGER": case "ATTRACT":
        if (theirs.took) return fifth() ? 0 : 1;
        return under(percent(79) - 1) ? -1 : 0;
      case "SAFEGUARD": return above(them, 2) || fifth() ? 0 : 1;
      case "MAGNITUDE": case "EARTHQUAKE": case "TWISTER": case "GUST":
        if (last !== (["TWISTER", "GUST"].includes(effect) ? "fly" : "dig")) return 0;
        if (hidden) return fast ? -2 : 0;
        return fast || half() ? 0 : -1;
      case "PURSUIT":
        if (!above(them, 4)) return half() ? 0 : -2;
        return fifth() ? 0 : 1;
      case "RAPID_SPIN": return (has(me, "BIND") || me.seeded || covered.spikes) && !fifth() ? -2 : 0;
      case "HIDDEN_POWER": {
        const ivs = teams.opponents[i].model?.ivs;
        const dvs = ivs ? [ivs.atk, ivs.def, ivs.spe, ivs.spa].map((n) => Math.floor(n / 2)) : [15, 15, 15, 15];
        const kinds = ["Fighting", "Flying", "Poison", "Ground", "Rock", "Bug", "Ghost", "Steel", "Fire", "Water", "Grass", "Electric", "Psychic", "Ice", "Dragon", "Dark"];
        const force = Math.floor((5 * dvs.reduce((n, dv, k) => n + (dv >> 3 ? 8 >> k : 0), 0) + (dvs[3] & 3)) / 2) + 31;
        const does = match(kinds[(dvs[0] & 3) * 4 + (dvs[1] & 3)], foeTypes);
        return does < 10 || force < 50 ? 1 : does > 10 || force >= 70 ? -1 : 0;
      }
      case "RAIN_DANCE": case "SUNNY_DAY": {
        const [good, bad] = effect === "RAIN_DANCE" ? ["Fire", "Water"] : ["Water", "Fire"];
        const which = foeTypes.find((t) => t === good || t === bad);
        if (which === bad) return 3;
        if (which === good) return above(them, 2) && (!theirs.took || !mine.took) ? -2 : 0;
        if (!ids.some((id) => lists[effect === "RAIN_DANCE" ? "rain_dance" : "sunny_day"].includes(id)) || !above(them, 2)) return 3;
        return half() ? 0 : -1;
      }
      case "BELLY_DRUM":
        if ((me.boosts.Atk ?? 0) >= 3) return 5;
        return full(me) ? 0 : above(me, 2) ? 1 : 6;
      case "PSYCH_UP": {
        const sum = (b: typeof me) => stages(b).reduce((n, x) => n + x, 0);
        if (sum(me) >= sum(them)) return crystal ? 2 : 1;
        // Gold and Silver never get as far as liking it.
        return !crystal || accuracy(them) < -1 || evasion(me) >= 1 || fifth() ? 0 : -1;
      }
      case "FUTURE_SIGHT": return fast && hidden ? -2 : 0;
      case "SOLARBEAM":
        if (sun) return fifth() ? 0 : -2;
        return rain && !under(percent(10)) ? 2 : 0;
      case "THUNDER": return sun && !under(percent(10)) ? 1 : 0;
      default: return 0;
    }
  }

  const on = (name: string) => flags & (1 << ["BASIC", "SETUP", "TYPES", "OFFENSIVE", "SMART", "OPPORTUNIST", "AGGRESSIVE", "CAUTIOUS", "STATUS", "RISKY"].indexOf(name));
  const each = (rule: (at: number, effect: string, power: number, type: string) => number) =>
    own.forEach((m, at) => {
      const [effect, power, type] = factsOf(m);
      scores[at] += rule(at, effect, power, type);
    });
  if (on("BASIC")) each((_, effect) => (wasted(effect) || (statuses.includes(effect) && (them.status || open.safeguard)) ? 10 : 0));
  if (on("SETUP"))
    each((_, effect) => {
      const way = effect.match(/^(?:ATTACK|DEFENSE|SPEED|SP_ATK|SP_DEF|ACCURACY|EVASION)_(UP|DOWN)(?:_2)?$/)?.[1];
      if (!way) return 0;
      if ((way === "UP" ? mine : theirs).took) return under(percent(12)) ? 0 : 2;
      return half() ? 0 : -2;
    });
  if (on("TYPES"))
    each((_, __, power, type) => {
      const n = match(type, foeTypes);
      if (!n) return 10;
      if (n > 10) return power ? -1 : 0;
      return n < 10 && own.some((m) => factsOf(m)[2] !== type && factsOf(m)[1]) ? 1 : 0;
    });
  if (on("OFFENSIVE")) each((_, __, power) => (power ? 0 : 2));
  if (on("SMART")) each(smart);
  if (on("OPPORTUNIST") && !above(me, 2) && (!above(me, 4) || !half())) each((at) => (lists.stall.includes(ids[at]) ? 1 : 0));
  if (on("AGGRESSIVE")) {
    let best = -1,
      most = 0;
    own.forEach((m, at) => {
      if (!factsOf(m)[1]) return;
      const n = damage(m);
      if (n >= most) [best, most] = [at, n];
    });
    if (best >= 0) each((at, effect, power) => (at !== best && power > 1 && !lists.reckless.includes(effect) ? 1 : 0));
  }
  if (on("CAUTIOUS") && mine.took)
    for (const [at, id] of ids.entries()) {
      if (!lists.residual.includes(id)) continue;
      // One lucky roll lets the rest off too.
      if (!under(percent(90) + 1)) break;
      scores[at]++;
    }
  if (on("STATUS"))
    each((_, effect, power, type) => {
      if (["TOXIC", "POISON"].includes(effect) && foeTypes.includes("Poison")) return 10;
      return (statuses.includes(effect) || power) && !match(type, foeTypes) ? 10 : 0;
    });
  if (on("RISKY"))
    each((at, effect, power) => {
      if (!power) return 0;
      if (["SELFDESTRUCT", "OHKO"].includes(effect) && (full(me) || under(percent(79) - 1))) return 0;
      return damage(own[at]) > them.hp ? -5 : 0;
    });
  return scores;
}

// Whether it switches or reaches for an item instead. In Gen I this comes when its turn does.
export function earlyHabit(mind: EarlyMind, board: Board, i: number, move: string | null): Choice | undefined {
  return mind.gen === 1 ? firstHabit(mind, board, i) : (secondSwitch(mind, board, i, move) ?? secondItem(mind, board, i));
}
function firstHabit({ early, habit, uses = 0 }: EarlyMind, board: Board, i: number): Choice | undefined {
  const me = board.scene.opponents[i];
  if (!habit || (board.memoOf("opponents", i).items ?? 0) >= uses) return;
  // One draw does for the whole routine.
  const drawn = Math.floor(board.random() * 256);
  let yes = false;
  for (const [step, value] of early.habits[habit]) {
    if (step === "chance") yes = drawn < (value as number);
    else if (step === "status") yes = !!me.status;
    else if (step === "below") yes = me.hp < Math.floor(me.max / (value as number));
    else if (step === "unless") {
      if (!yes) return;
    } else if (step === "do" || yes) {
      if (value !== "switch") return { act: { item: value as string } };
      const [next] = others(board, i);
      return next === undefined ? undefined : { act: { switch: board.keyOf(next) } };
    }
  }
}

function secondSwitch(mind: EarlyMind, board: Board, i: number, move: string | null): Choice | undefined {
  const { habits = 0 } = mind;
  const { scene, teams } = board;
  const foe = scene.out.party[0];
  const bench = others(board, i);
  if (foe == null || !bench.length || !(habits & 7)) return;
  const { me, factsOf, match, foeTypes, theirs, standing } = view(mind, board, i, foe);
  if (me.marks?.MEAN_LOOK || me.marks?.BIND) return;
  // Every check here means to use some other move's type, but uses the one it has in mind.
  const type = move ? factsOf(move)[2] : "Normal";
  const typesOf = (j: number) => board.typesOf("opponents", j);
  // The first with a good attack, or failing that the first with a fair one.
  function strong(list: number[]): { j?: number; good: boolean } {
    const does = match(type, foeTypes);
    const armed = list.filter((j) => teams.opponents[j].moves.slice(0, 4).some((m) => factsOf(m)[1]));
    if (does < 10 || !armed.length) return { good: false };
    return { j: armed[0], good: does > 10 };
  }
  // It looks for a quarter of full health, but gets the sum wrong.
  const healthy = (j: number) => {
    const { hp, max } = scene.opponents[j];
    let [b, c] = [hp >> 8, hp & 255];
    for (let n = 0; n < 2; n++) [b, c] = [((b << 1) | (c & 1)) & 255, c >> 1];
    return b * 256 + c > max;
  };
  // Gold and Silver are one off here. Each is checked with the types of the one before it, and the
  // first with whoever's Pokédex number is the size of the party.
  const starters = [[], ["Grass", "Poison"], ["Grass", "Poison"], ["Grass", "Poison"], ["Fire"], ["Fire"], ["Fire", "Flying"]];
  const resists = (j: number) => match(type, mind.script === "crystal" ? typesOf(j) : j ? typesOf(j - 1) : (starters[teams.opponents.length] ?? [])) <= 10;
  let found: { j: number; urge: number } | undefined;
  if (me.marks?.PERISH_SONG?.left === 1) {
    const { j, good } = strong(bench.filter((k) => healthy(k) && resists(k)));
    found = { j: good ? j! : bench[0], urge: 3 };
  } else {
    if (standing(type) >= 11) return;
    const immune = theirs.seen && factsOf(theirs.seen)[1] ? bench.filter((j) => !match(type, typesOf(j))) : [];
    if (immune.length) {
      const { j, good } = strong(immune);
      if (j === undefined) return;
      const even = standing(type) >= 10;
      if (!good && even) return;
      found = { j, urge: good && !even ? 2 : 1 };
    } else {
      if (standing(type) >= 10) return;
      const { j, good } = strong(bench.filter((k) => healthy(k) && resists(k)));
      if (!good) return;
      found = { j: j!, urge: 1 };
    }
  }
  const n = Math.floor(board.random() * 256);
  const goes =
    habits & 1 ? [n < percent(50) + 1, n < percent(79) - 1, n >= percent(4)]
    : habits & 2 ? [n < percent(8), n < percent(12), n >= percent(79) - 1]
    : [n < percent(20) - 1, n < percent(50) + 1, n >= percent(20) - 1];
  return goes[found.urge - 1] ? { act: { switch: board.keyOf(found.j) } } : undefined;
}

const shelf = ["Full Restore", "Max Potion", "Hyper Potion", "Super Potion", "Potion", "X Accuracy", "Full Heal", "Guard Spec.", "Dire Hit", "X Attack", "X Defense", "X Speed", "X Sp. Atk"];
function secondItem({ habits = 0 }: EarlyMind, board: Board, i: number): Choice | undefined {
  const bag = board.bags[0] ?? [];
  const { teams, scene } = board;
  if (!bag[0] && !bag[1]) return;
  // Only its highest level is worth one.
  if (teams.opponents[i].level < Math.max(...teams.opponents.map((m) => m.level))) return;
  const me = scene.opponents[i];
  const under = (n: number) => Math.floor(board.random() * 256) < n;
  const [always, careful, context] = [habits & 16, habits & 32, habits & 64];
  const above = (part: number) => me.hp * part > me.max;
  const heals = () => {
    if (above(2)) return false;
    if (context) return !above(4) || under(percent(20) - 1);
    if (careful) return !above(4) && !under(percent(20) - 1);
    return !above(4) || under(percent(50) + 1);
  };
  const cures = () => {
    if (!me.status) return false;
    if (context) return (me.status === "tox" && (me.clock ?? 1) > 4 && under(percent(50) + 1)) || ["frz", "slp"].includes(me.status);
    return !!always || under(percent(20) - 1);
  };
  const boosts = () => {
    if (board.memoOf("opponents", i).took) return !!always && under(percent(20) - 1);
    if (always) return true;
    if (under(percent(50) + 1)) return false;
    return !!context || !under(percent(50) + 1);
  };
  // Once it has turned down its second item, it never looks at the first again.
  let from = 0;
  for (const item of shelf) {
    const at = bag[from] === item ? from : bag[from + 1] === item ? from + 1 : -1;
    if (at < 0) continue;
    from = at;
    const yes = item === "Full Restore" ? heals() || (!!context && cures()) : item.endsWith("Potion") ? heals() : item === "Full Heal" ? cures() : boosts();
    if (yes) return { act: { item }, used: [at] };
  }
}

// Who comes in next.
export function earlyReplacement(mind: EarlyMind, board: Board, i: number): number | undefined {
  const bench = others(board, i);
  const foe = board.scene.out.party[0];
  if (mind.gen === 1 || foe == null || bench.length < 2) return bench[0];
  const { factsOf, match, foeTypes } = view(mind, board, i, foe);
  const hits = (j: number) => board.teams.opponents[j].moves.slice(0, 4).some((m) => match(factsOf(m)[2], foeTypes) > 10);
  const hurt = (j: number) => foeTypes.some((t) => match(t, board.typesOf("opponents", j), !!board.scene.opponents[i].marks?.FORESIGHT) > 10);
  const good = bench.filter((j) => hits(j) && !hurt(j));
  const fair = bench.filter((j) => hits(j) === hurt(j) || !hurt(j));
  return good[0] ?? fair[0] ?? bench[Math.floor(board.random() * bench.length)];
}
