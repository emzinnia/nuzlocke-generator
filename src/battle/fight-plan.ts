import { ApiError, object } from "../api.ts";
import { moveID } from "../move-catalog.ts";
import { calling } from "./calls.ts";
import type { Act, FightPlan, Luck, TurnPlan } from "./fight.ts";
import { compatible, isTriStatus, results, resultsOf, type Result } from "./results.ts";
import { canRollHits, hitLimits, validHits, type Rules } from "./generations.ts";
import { endings, mostEndings, type Branch } from "./forks.ts";
import type { Who } from "./turn.ts";

// Plans from outside: the API, and ones this browser kept. Both teams go by key, which is a
// member ID for the party and a place for opponents. A place can be a number or a string.
export { results } from "./results.ts";
export const lucks: Luck[] = ["worst", "average", "best"];
export const longest = 50;
type Known = { party: string[]; opponents: number; rules: Rules; formerSlots?: string };

export function readFightPlan(input: unknown, known: Known): FightPlan {
  object(input, ["luck", "ai", "leads", "turns", "forks", "observed", "finishBy"]);
  const { luck, ai, leads } = input;
  const bad = (text: string): never => {
    throw new ApiError(text, 422);
  };
  const key = (side: Who, value: unknown): string => {
    const text = typeof value === "number" ? String(value) : value;
    const found = typeof text === "string" && (side === "party" ? known.party.includes(text) : /^\d$/.test(text) && Number(text) < known.opponents);
    if (!found) return bad(side === "party" ? "Unknown party member in the plan." : "Unknown opponent in the plan.");
    // Apply a saved plan's old order to leads, switches, targets and every branch alike.
    if (side === "opponents" && known.formerSlots) return known.formerSlots[Number(text)] ?? String(text);
    return text as string;
  };
  function lists(value: unknown, most: number) {
    if (value === undefined) return;
    object(value, ["party", "opponents"]);
    const read = (side: Who) => {
      const list = value[side];
      if (list === undefined) return;
      if (!Array.isArray(list) || list.length > most) return bad("Expected a short list of Pokémon.");
      const keys = list.map((k) => key(side, k));
      return new Set(keys).size === keys.length ? keys : bad("A Pokémon is listed twice.");
    };
    const party = read("party"),
      opponents = read("opponents");
    return { ...(party && { party }), ...(opponents && { opponents }) };
  }
  function readResult(value: unknown): Act["result"] {
    if (value === undefined) return;
    if (!Array.isArray(value)) return results.includes(value as Result) ? (value as Result) : bad("Unknown result.");
    if (!value.length || value.length > 3) bad("Expected one to three move results.");
    for (const part of value) if (!results.includes(part)) bad("Unknown result.");
    if (!compatible(value)) bad("Choose each result once, with at most one roll and one extra effect. A miss or a stopped move must stand alone.");
    return [...value];
  }
  function acts(side: Who, value: unknown) {
    object(value, Object.keys(Object(value)));
    const foes: Who = side === "party" ? "opponents" : "party";
    return Object.fromEntries(
      Object.entries(value).map(([who, asked]): [string, Act] => {
        object(asked, ["move", "switch", "item", "target", "result", "to", "calls", "hits"]);
        const { move, item, calls, hits } = asked;
        for (const text of [move, item, calls]) if (text != null && !(typeof text === "string" && text && text.length <= 120)) bad("Invalid move or item.");
        if (item === null || calls === null) bad("Invalid move or item.");
        if ([move, asked.switch, item].filter((x) => x !== undefined).length > 1) bad("A Pokémon does one thing each turn: a move, a switch or an item.");
        const result = readResult(asked.result);
        if (Array.isArray(result) && (move === null || item || asked.switch !== undefined)) bad("Combined results need a move.");
        if (resultsOf(result).some(isTriStatus)) {
          // An automatic choice or a called move can also resolve to Tri Attack.
          const name = typeof move === "string" ? moveID(move) : "";
          if (known.rules.gen === 1 || move === null || item || asked.switch !== undefined ||
              (name && name !== "triattack" && !calling.includes(name)) || (typeof calls === "string" && moveID(calls) !== "triattack"))
            bad("Choose a status only for Tri Attack from Gen II onward.");
        }
        if (hits !== undefined) {
          // The ability and item can change during the fight. Apply those limits when playing the turn.
          const name = calls ?? move;
          if (typeof move !== "string" || (calls && !calling.includes(moveID(move)))) bad("A hit count needs a named move.");
          const limits = typeof name === "string" ? hitLimits(name, known.rules) : undefined;
          if (!limits || limits.min === limits.max || !(hits === "roll" ? canRollHits(limits) : validHits(hits, limits)))
            bad("Invalid hit count for the planned move.");
        }
        // Whoever the move brings in can be on either side: its own for U-turn, the other for Roar.
        const to = asked.to === undefined ? undefined : key(known.party.includes(asked.to as string) ? "party" : "opponents", asked.to);
        return [
          key(side, who),
          {
            ...(move !== undefined && { move: move as string | null }),
            ...(asked.switch !== undefined && { switch: key(side, asked.switch) }),
            ...(item !== undefined && { item: item as string }),
            ...(asked.target !== undefined && { target: key(foes, asked.target) }),
            ...(result !== undefined && { result }),
            ...(to !== undefined && { to }),
            ...(calls !== undefined && { calls: calls as string }),
            ...(hits !== undefined && { hits: hits as Act["hits"] }),
          },
        ];
      }),
    );
  }
  if (luck !== undefined && !lucks.includes(luck as Luck)) bad("Luck is worst, average or best.");
  if (ai !== undefined && typeof ai !== "boolean") bad("Ai is true or false.");
  const order = lists(leads, 6);
  // `before` counts the turns that lead up to it.
  function branch(turns: unknown, forks: unknown, before = 0): Branch {
    if (!Array.isArray(turns) || before + turns.length > longest) return bad(`Expected up to ${longest} turns.`);
    if (forks !== undefined && (!Array.isArray(forks) || forks.length < 2 || forks.length > mostEndings)) return bad(`Expected 2 to ${mostEndings} forks.`);
    const read = turns.map((turn: unknown): TurnPlan => {
      object(turn, ["party", "opponents", "next"]);
      const next = lists(turn.next, 2);
      return {
        ...(turn.party !== undefined && { party: acts("party", turn.party) }),
        ...(turn.opponents !== undefined && { opponents: acts("opponents", turn.opponents) }),
        ...(next && { next }),
      };
    });
    return {
      turns: read,
      ...(forks !== undefined && {
        forks: (forks as unknown[]).map((fork) => {
          object(fork, ["turns", "forks"]);
          if (!Array.isArray(fork.turns) || !fork.turns.length) return bad("A fork needs a turn.");
          return branch(fork.turns, fork.forks, before + turns.length);
        }),
      }),
    };
  }
  const plan = branch(input.turns ?? [], input.forks);
  const { observed, finishBy } = input;
  if (finishBy !== undefined && (typeof finishBy !== "number" || !Number.isInteger(finishBy) || finishBy < 1 || finishBy > longest))
    throw new ApiError("Choose a final simulation turn from 1 to " + longest + ".", 422);
  if (observed !== undefined && (typeof observed !== "number" || !Number.isInteger(observed) || observed < 0 || observed > plan.turns.length))
    throw new ApiError("Observed turns must fit before the first fork.", 422);
  if (endings(plan).length > mostEndings) bad(`A plan can end in up to ${mostEndings} ways.`);
  return { ...(luck !== undefined && { luck: luck as Luck }), ...(ai === true && { ai: true }), ...(order && { leads: order }),
    ...(observed && { observed }), ...(finishBy && { finishBy }), ...plan };
}
