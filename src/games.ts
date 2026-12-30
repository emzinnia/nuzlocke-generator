import { checkDefinition, type GameDefinition } from "./game-definition.ts";
import { romHacks, type Hack } from "./rom-hacks.ts";
export type { Hack } from "./rom-hacks.ts";

// Keys are stable IDs in the edit log and portable saves.
export const games = {
  red: { name: "Red", gen: 1, region: "Kanto", sprite: "charizard", color: "#c72d39" },
  blue: { name: "Blue", gen: 1, region: "Kanto", sprite: "blastoise", color: "#245cc5" },
  green: { name: "Green", gen: 1, region: "Kanto", sprite: "venusaur", color: "#167043" },
  yellow: { name: "Yellow", gen: 1, region: "Kanto", sprite: "pikachu", color: "#ffda43" },
  gold: { name: "Gold", gen: 2, region: "Johto", sprite: "ho-oh", color: "#e5b43e" },
  silver: { name: "Silver", gen: 2, region: "Johto", sprite: "lugia", color: "#c9d2df" },
  crystal: { name: "Crystal", gen: 2, region: "Johto", sprite: "suicune", color: "#72d9f4" },
  ruby: { name: "Ruby", gen: 3, region: "Hoenn", sprite: "groudon", color: "#ac1842" },
  sapphire: { name: "Sapphire", gen: 3, region: "Hoenn", sprite: "kyogre", color: "#2442a1" },
  emerald: { name: "Emerald", gen: 3, region: "Hoenn", sprite: "rayquaza", color: "#007454" },
  firered: { name: "FireRed", gen: 3, region: "Kanto", sprite: "charizard", color: "#c33819" },
  leafgreen: { name: "LeafGreen", gen: 3, region: "Kanto", sprite: "venusaur", color: "#88d559" },
  colosseum: { name: "Colosseum", gen: 3, region: "Orre", sprite: "umbreon", color: "#513885" },
  xd: { name: "XD Gale of Darkness", gen: 3, region: "Orre", sprite: "lugia", color: "#462464" },
  diamond: { name: "Diamond", gen: 4, region: "Sinnoh", sprite: "dialga", color: "#8cc3ef" },
  pearl: { name: "Pearl", gen: 4, region: "Sinnoh", sprite: "palkia", color: "#efa6c9" },
  platinum: {
    name: "Platinum",
    gen: 4,
    region: "Sinnoh",
    sprite: "giratina-origin",
    color: "#b9b7b5",
  },
  heartgold: { name: "HeartGold", gen: 4, region: "Johto", sprite: "ho-oh", color: "#f4bb41" },
  soulsilver: { name: "SoulSilver", gen: 4, region: "Johto", sprite: "lugia", color: "#a9c1e1" },
  black: { name: "Black", gen: 5, region: "Unova", sprite: "reshiram", color: "#24252d" },
  white: { name: "White", gen: 5, region: "Unova", sprite: "zekrom", color: "#fcfcfa" },
  "black-2": { name: "Black 2", gen: 5, region: "Unova", sprite: "kyurem-black", color: "#222d48" },
  "white-2": { name: "White 2", gen: 5, region: "Unova", sprite: "kyurem-white", color: "#fff1df" },
  x: { name: "X", gen: 6, region: "Kalos", sprite: "xerneas", color: "#1256a2" },
  y: { name: "Y", gen: 6, region: "Kalos", sprite: "yveltal", color: "#b71e3a" },
  "omega-ruby": {
    name: "Omega Ruby",
    gen: 6,
    region: "Hoenn",
    sprite: "groudon-primal",
    color: "#a01220",
  },
  "alpha-sapphire": {
    name: "Alpha Sapphire",
    gen: 6,
    region: "Hoenn",
    sprite: "kyogre-primal",
    color: "#1e388c",
  },
  sun: { name: "Sun", gen: 7, region: "Alola", sprite: "solgaleo", color: "#ff9e33" },
  moon: { name: "Moon", gen: 7, region: "Alola", sprite: "lunala", color: "#463c99" },
  "ultra-sun": {
    name: "Ultra Sun",
    gen: 7,
    region: "Alola",
    sprite: "necrozma-dusk-mane",
    color: "#ffc244",
  },
  "ultra-moon": {
    name: "Ultra Moon",
    gen: 7,
    region: "Alola",
    sprite: "necrozma-dawn-wings",
    color: "#392765",
  },
  "lets-go-pikachu": {
    name: "Let’s Go, Pikachu!",
    gen: 7,
    region: "Kanto",
    sprite: "pikachu",
    color: "#ffe457",
  },
  "lets-go-eevee": {
    name: "Let’s Go, Eevee!",
    gen: 7,
    region: "Kanto",
    sprite: "eevee",
    color: "#e4b17c",
  },
  sword: { name: "Sword", gen: 8, region: "Galar", sprite: "zacian", color: "#55ccf3" },
  shield: { name: "Shield", gen: 8, region: "Galar", sprite: "zamazenta", color: "#b71452" },
  "brilliant-diamond": {
    name: "Brilliant Diamond",
    gen: 8,
    region: "Sinnoh",
    sprite: "dialga",
    color: "#77dbed",
  },
  "shining-pearl": {
    name: "Shining Pearl",
    gen: 8,
    region: "Sinnoh",
    sprite: "palkia",
    color: "#ffafd8",
  },
  "legends-arceus": {
    name: "Legends: Arceus",
    gen: 8,
    region: "Hisui",
    sprite: "arceus",
    color: "#275765",
  },
  scarlet: { name: "Scarlet", gen: 9, region: "Paldea", sprite: "koraidon", color: "#bd271c" },
  violet: { name: "Violet", gen: 9, region: "Paldea", sprite: "miraidon", color: "#693bb7" },
  "legends-za": {
    name: "Legends: Z-A",
    gen: 9,
    region: "Lumiose City",
    sprite: "zygarde",
    color: "#95de59",
  },
  ...romHacks,
} as const;

export function hackOf(game: Game): Hack | undefined {
  const entry = games[game];
  return "hack" in entry ? entry.hack : undefined;
}
export type Game = keyof typeof games;
export function isGame(id: unknown): id is Game {
  return typeof id === "string" && Object.hasOwn(games, id);
}
// Ordinary custom games keep free editing. Shared definitions also carry their own data.
export type CustomGame = { name: string; gen: number; definition?: GameDefinition };
export type GameChoice = { game: Game; customGame?: CustomGame };
export type GameInput = Game | GameChoice;
export const baseGame = (input: GameInput) => typeof input === "string" ? input : input.game;
export const definitionOf = (input: GameInput) => typeof input === "string" ? undefined : input.customGame?.definition;
export function sameGame(a: GameChoice, b: GameChoice) {
  return a.game === b.game && a.customGame?.name === b.customGame?.name && a.customGame?.gen === b.customGame?.gen &&
    (definitionOf(a) === definitionOf(b) || JSON.stringify(definitionOf(a)) === JSON.stringify(definitionOf(b)));
}

export const generations = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX"];
export const genName = (gen: number) => "Gen " + generations[gen - 1];
export const rosterName = (gen: number) => genName(gen) + (gen === generations.length ? "+" : "");
// The latest roster stays open to any newer species in the catalog.
export const dexLimits = [151, 251, 386, 493, 649, 721, 809, 905, Infinity];

export function validCustomGame(value: CustomGame, base?: Game) {
  if (value && typeof value === "object" && "definition" in value) {
    try {
      const def = value.definition;
      checkDefinition(def);
      return Object.keys(value).length === 3 && value.name === def.name && value.gen === games[def.base].gen &&
        (!base || def.base === base);
    } catch {
      return false;
    }
  }
  return (
    !!value &&
    typeof value === "object" &&
    Object.keys(value).length === 2 &&
    typeof value.name === "string" &&
    value.name.length > 0 &&
    value.name.length <= 48 &&
    value.name === value.name.trim() &&
    !/[\x00-\x1f\uD800-\uDFFF]/u.test(value.name) &&
    Number.isInteger(value.gen) &&
    value.gen >= 1 &&
    value.gen <= generations.length
  );
}

export function rosterGen(run: GameChoice) {
  return run.customGame?.gen ?? games[run.game].gen;
}
export function gameName(choice: GameChoice) {
  return choice.customGame?.name ?? games[choice.game].name;
}
export function describeGame(choice: GameChoice) {
  const base = games[choice.game].name;
  const def = definitionOf(choice);
  if (def) return [def.name, def.mode, "v" + def.version, base].filter(Boolean).join(" · ");
  return choice.customGame
    ? choice.customGame.name + " (" + base + " · " + genName(choice.customGame.gen) + ")"
    : base;
}
export function gameTitle(id: Game, custom?: CustomGame) {
  return custom?.name ?? "Pokémon " + games[id].name;
}

// Where the first Pokémon is met, in the regions whose starting town the editor fills in.
export function starterTown({ game, customGame }: GameChoice) {
  if (customGame?.definition) return;
  const { gen, region } = games[game];
  if (region === "Kanto" && gen <= 3) return "Pallet Town";
  return region === "Johto" ? "New Bark Town" : undefined;
}
