import catalog from "../data/trades.json" with { type: "json" };
import type { Game } from "./games.ts";

// Keys are the Pokémon received, including any regional form. "give" lists alternatives.
export type Trade = { give: string[]; condition?: "female" | "purified" } | { kind: "any" | "league-club" | "gift" };
type Group = { games: Game[]; offers: [area: string, receive: string | string[], request: string | Trade][] };
type Offers = Record<string, Trade>;

export function tradesFor(game: Game) {
  const trades: Record<string, Offers> = {};
  for (const group of catalog as Group[]) {
    if (!group.games.includes(game)) continue;
    for (const [area, receive, request] of group.offers) {
      const offers = trades[area] ??= {};
      for (const species of [receive].flat()) {
        if (Object.hasOwn(offers, species)) throw new Error(`Duplicate trade in ${game} at ${area} for ${species}`);
        offers[species] = typeof request === "string" ? { give: [request] } : request;
      }
    }
  }
  return trades;
}

export function tradeLabel(trade: Trade) {
  if ("kind" in trade) {
    if (trade.kind === "gift") return "No Pokémon needed";
    return trade.kind === "league-club" ? "Give any eligible Pokémon" : "Give any tradeable Pokémon";
  }
  const prefix = trade.condition === "female" ? "a female " : trade.condition === "purified" ? "a purified " : "";
  return "Give " + prefix + trade.give.join(" or ");
}

// The League Club lists many offers with the same restrictions. Explain them once per list.
export const clubNote = "For League Club trades, you must be the original Trainer. Shiny and special Pokémon don’t qualify.";
export const leagueClub = (trade: Trade) => "kind" in trade && trade.kind === "league-club";

export function encounterMethod(method: string, trades?: Offers) {
  // A Pokémon can also appear in the wild at the same stop.
  if (method !== "Trade" || !trades) return { label: method };
  const requests = Object.values(trades);
  // Colosseum records Duking's gift as a trade. Keep the saved method intact.
  const gift = requests.every((t) => "kind" in t && t.kind === "gift");
  return { label: gift ? "Gift" : method, offers: trades, note: requests.some(leagueClub) ? clubNote : undefined };
}
