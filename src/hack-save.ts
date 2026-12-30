import { games, type Game } from "./games.ts";
import { hackData } from "./hacks.ts";
import { moveID } from "./move-catalog.ts";
import stock from "../data/generated/learnsets.json" with { type: "json" };

// An edition is a user's choice, never a guess from a cartridge header or
// file name. Some hacks can keep the exact same save layout as their base.
export const platinumHacks: Game[] = ["renegade-platinum", "renegade-platinum-classic"];
export const editionNote = "Platinum and Renegade Platinum saves look alike. Choose the edition you played to get its moves, locations and battle rules.";

// The original Platinum reader returns English slot names. Restore the hack's
// names before computing move differences, evolution families or catch history.
const moveIndices = new Map(Object.entries(stock.moves).map(([index, [name]]) => [moveID(String(name)), Number(index)]));
const renamed = new Map([
  ["Contest Pass", "Ice Stone"], ["Loot Sack", "Prism Scale"], ["Coupon 1", "Red Orb"],
  ["Coupon 2", "Blue Orb"], ["Coupon 3", "Jade Orb"], ["Point Card", "Silver Wing"],
  ["Rule Book", "Rainbow Wing"], ["S.S. Ticket", "Tea"], ["Seal Bag", "GS Ball"],
  ["Storage Key", "Mysterious Invitation"],
]);
export function platinumMember(game: Game, input: Record<string, unknown>) {
  const slots = hackData(game)?.moveSlots;
  if (!slots) return input;
  const moves = Array.isArray(input.moves) ? input.moves.map((name) => {
    if (typeof name !== "string") return name;
    const slot = moveIndices.get(moveID(name));
    return slot ? slots[slot] ?? name : name;
  }) : input.moves;
  return {
    ...input,
    moves,
    item: typeof input.item === "string" ? renamed.get(input.item) ?? input.item : input.item,
    gameOfOrigin: input.gameOfOrigin === "Platinum" ? games[game].name : input.gameOfOrigin,
    met: input.met === "T.G. Eterna Bldg" || input.met === "T.G. Eterna Building" ? "Team Galactic Eterna Building" : input.met,
  };
}
