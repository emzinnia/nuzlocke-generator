import data from "../data/generated/hacks.json" with { type: "json" };
import { definitionDex } from "./definition-dex.ts";
import { baseGame, hackOf, type Game, type Hack, type GameInput } from "./games.ts";
import { speciesTypes } from "./species-types.ts";
import { moveChoices, moveID, moveType } from "./move-catalog.ts";
import type { Details } from "./profile.ts";
import { searchKey } from "./utils/pokemon.ts";

// What a ROM hack changes about its Pokémon and moves. A form is listed as "Vulpix (Alolan)".
type Row = [levels: string, moves: string, abilities: string[], types?: string[]];
export type TypeMatrix = Record<string, Record<string, number>>;
type Source = {
  moves: string[];
  // Type, PP and accuracy of each move, in the same order. An accuracy of zero never misses.
  details: [type: string, pp: number, accuracy: number, power?: number, category?: "Special" | "Physical" | "Status"][];
  // Source order is HP, Attack, Defense, Sp. Atk, Sp. Def, Speed.
  stats?: Record<string, number[]>;
  evolutions?: Record<string, [target: string, method?: string][]>;
  chart?: 1 | 2 | 6 | TypeMatrix;
  moveSlots?: Record<number, string>;
  items: string[];
  species: Record<string, Row>;
  // A local Dex is independent of the National Dex. Omit it for national numbering.
  numbers?: Record<string, number>;
};
const texts: Record<Hack["id"], string> = data;
function load(id: Hack["id"]) {
  const { moves, details, items, species, numbers: dex, stats, evolutions, chart, moveSlots }: Source = JSON.parse(texts[id]);
  const parents = new Map<string, string>();
  for (const [name, options] of Object.entries(evolutions ?? {}))
    for (const [to] of options) parents.set(to, name.replace(/ \(.+\)$/, ""));
  const records = new Map(Object.keys(species).map((name) => [searchKey(name), name]));
  const rows = new Map(Object.entries(species).map(([key, row]) => [searchKey(key), row]));
  const byMove = new Map(moves.map((name, i) => [moveID(name), details[i]]));
  const numbers = (text: string) => (text ? text.split(" ").map(Number) : []);
  const find = (name: string, form?: string) =>
    (form && rows.get(searchKey(name) + searchKey(form))) || rows.get(searchKey(name));
  const forms = new Map<string, string[]>();
  for (const key of Object.keys(species)) {
    const [, name, form] = key.match(/^(.+) \(([^()]+)\)$/) ?? [];
    if (form) forms.set(name, [...(forms.get(name) ?? []), form]);
  }
  return {
    hasStats: !!stats,
    keys: Object.keys(species),
    parents: evolutions && parents,
    chart,
    moveSlots,
    evolutions: evolutions && ((name: string, form?: string) => {
      const key = form && records.get(searchKey(name) + searchKey(form)) || name;
      return Object.hasOwn(evolutions, key) ? evolutions[key] : [];
    }),
    record(key: string) {
      const name = records.get(searchKey(key));
      const base = name && stats?.[name];
      if (!name || !base) return;
      const [hp, atk, def, spa, spd, spe] = base;
      return { name, types: species[name][3]!, baseStats: { hp, atk, def, spa, spd, spe } };
    },
    dex: dex && new Map(Object.entries(dex).map(([name, n]) => [searchKey(name), n])),
    names: Object.keys(species).filter((key) => !key.endsWith(")")),
    forms: (name: string) => forms.get(name) ?? [],
    items,
    moves: moves.map((value, i) => ({ value, hint: details[i][0] })),
    // Every move each Pokémon can have, with those from earlier stages.
    learnsets: () =>
      new Map(
        Object.entries(species).map(([key, [, gaps]]) => {
          let at = 0;
          return [key, numbers(gaps).map((gap) => moves[(at += gap)])];
        }),
      ),
    abilityChoices: (name: string, form?: string) => find(name, form)?.[2] ?? [],
    abilities: () => new Map(Object.entries(species).map(([key, row]) => [key, row[2]])),
    types: (name: string, form?: string) => find(name, form)?.[3],
    move: (name: string) => byMove.get(moveID(name)),
    levelSchedule(name: string, level: number, form?: string) {
      const list = numbers(find(name, form)?.[0] ?? "");
      const rows = [];
      for (let i = 0; i < list.length && list[i] <= level; i += 2)
        rows.push({ level: list[i], move: moves[list[i + 1]] });
      return rows;
    },
  };
}
const loaded = new Map<Hack["id"], ReturnType<typeof load>>();
export function hackData(game: Game) {
  const id = hackOf(game)?.id;
  if (!id) return;
  let found = loaded.get(id);
  if (!found) loaded.set(id, (found = load(id)));
  return found;
}
// Usual types for a Pokémon in this game, before any the player entered.
export const typesIn = (game: GameInput, name: string, gen: number, form?: Details["form"]) =>
  definitionDex(game)?.row(name, form)?.types ?? hackData(baseGame(game))?.types(name, form) ?? speciesTypes(name, gen, form);
// A move's type in this game, and every move to suggest for it.
export const moveTypeIn = (game: GameInput, name: string, gen: number) =>
  definitionDex(game)?.moves.get(moveID(name))?.type ?? hackData(baseGame(game))?.move(name)?.[0] ??
    moveType(name, gen, baseGame(game) === "legends-za" && gen === 9);
export function movesIn(game: GameInput, gen: number) {
  const dex = definitionDex(game);
  const stock = hackData(baseGame(game))?.moves ?? moveChoices(gen, baseGame(game) === "legends-za" && gen === 9);
  if (!dex?.moves.size) return stock;
  return [
    ...[...dex.moves.values()].map(({ name, type }) => ({ value: name, hint: type })),
    ...stock.filter((m) => !dex.moves.has(moveID(m.value))),
  ];
}
