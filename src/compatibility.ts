import data from "../data/generated/compatibility.json" with { type: "json" };
import { hackData } from "./hacks.ts";
import type { Game } from "./games.ts";
import { searchKey } from "./utils/pokemon.ts";

// PokeAPI version groups. Paired versions share every table here.
export const versionGroups: Record<Game, number> = {
  red: 1,
  blue: 1,
  green: 1,
  yellow: 2,
  gold: 3,
  silver: 3,
  crystal: 4,
  ruby: 5,
  sapphire: 5,
  emerald: 6,
  firered: 7,
  leafgreen: 7,
  diamond: 8,
  pearl: 8,
  platinum: 9,
  heartgold: 10,
  soulsilver: 10,
  black: 11,
  white: 11,
  colosseum: 12,
  xd: 13,
  "black-2": 14,
  "white-2": 14,
  x: 15,
  y: 15,
  "omega-ruby": 16,
  "alpha-sapphire": 16,
  sun: 17,
  moon: 17,
  "ultra-sun": 18,
  "ultra-moon": 18,
  "lets-go-pikachu": 19,
  "lets-go-eevee": 19,
  sword: 20,
  shield: 20,
  "brilliant-diamond": 23,
  "shining-pearl": 23,
  "legends-arceus": 24,
  scarlet: 25,
  violet: 25,
  "legends-za": 30,
  // Hacks bring their own tables. The version group is the fallback for any missing values.
  "radical-red": 25,
  "radical-red-hardcore": 25,
  odyssey: 9,
  "odyssey-hard": 9,
  "odyssey-picnic": 9,
  "renegade-platinum": 9,
  "renegade-platinum-classic": 9,
};

const moves: Record<string, string> = data.moves;
const learnsets = data.learnsets as Record<string, (string | 0)[]>;
const parents: Record<string, string> = data.parents;
const abilities = data.abilities as Record<string, Record<string, string[]>>;
const items: Record<string, number> = data.items;
const digits = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_";
export const speciesOf = (key: string) => key.replace(/ \([^)]*\)$/, "");

// Each row holds one entry per game group, listing only the moves that differ from the
// group before it. Two characters make one move ID.
function ownMoves(row: (string | 0)[], column: number) {
  if (!row[column] && row[column] !== "") return;
  const set = new Set<number>();
  for (const text of row.slice(0, column + 1)) {
    if (!text) continue;
    for (let i = 0; i < text.length; i += 2) {
      const id = digits.indexOf(text[i]) * 64 + digits.indexOf(text[i + 1]);
      if (!set.delete(id)) set.add(id);
    }
  }
  return set;
}
// Every move each Pokémon can have in a game: by level, machine, tutor or egg, including
// those from its earlier stages. Forms with their own list are named "Vulpix (Alolan)".
export function gameLearnsets(game: Game) {
  const hack = hackData(game);
  if (hack) return hack.learnsets();
  const column = data.groups.indexOf(versionGroups[game]);
  const own = new Map<string, Set<number>>();
  for (const [key, row] of Object.entries(learnsets)) {
    const set = ownMoves(row, column);
    if (set) own.set(key, set);
  }
  const result = new Map<string, string[]>();
  for (const key of own.keys()) {
    const all = new Set<number>();
    for (let stage: string | undefined = key; stage; stage = parents[stage])
      for (const id of own.get(stage) ?? []) all.add(id);
    result.set(key, [...all].map((id) => moves[id]));
  }
  return result;
}
export function gameAbilities(gen: number, game?: Game) {
  const hack = game && hackData(game);
  if (hack) return hack.abilities();
  const result = new Map<string, string[]>();
  for (const [key, history] of Object.entries(abilities)) {
    let list: string[] | undefined;
    for (const [from, names] of Object.entries(history)) if (Number(from) <= gen) list = names;
    if (list) result.set(key, list);
  }
  return result;
}
export function gameItems(game: Game) {
  const hack = hackData(game);
  if (hack) return hack.items;
  const bit = 2 ** data.groups.indexOf(versionGroups[game]);
  return Object.keys(items).filter((name) => Math.floor(items[name] / bit) % 2 === 1);
}
export const itemKeys = new Set(Object.keys(items).map(searchKey));
