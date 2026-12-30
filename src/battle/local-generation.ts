import { Generations, toID } from "@smogon/calc";
import { hackData, type TypeMatrix } from "../hacks.ts";
import type { Game } from "../games.ts";
import { searchKey } from "../utils/pokemon.ts";
import { moveID } from "../move-catalog.ts";
import charts from "../../data/generated/matchups.json" with { type: "json" };

type Generation = ReturnType<typeof Generations.get>;
type Row<T extends { get: (...args: never[]) => unknown }> = NonNullable<ReturnType<T["get"]>>;
type Type = Row<Generation["types"]>;
type Species = Row<Generation["species"]>;
type Move = Row<Generation["moves"]>;
type ID = Species["id"];

export function localChart(game?: Game): TypeMatrix | undefined {
  const chart = game && hackData(game)?.chart;
  return typeof chart === "number" ? charts[chart] : chart;
}

// Battle models clone themselves during a calculation. Give them their own
// game's tables to look up by ID, including on subsequent turns and clones.
// No mutation of a shared generation, and no executing imported data.
const computed = new Map<Game, Generation>();
function table<T extends { id: ID }>(rows: T[]) {
  const index = new Map(rows.map((row) => [row.id, row]));
  return { get: (id: ID) => index.get(id), [Symbol.iterator]: () => index.values() };
}
export function localGeneration(base: Generation, game?: Game) {
  const data = game && hackData(game);
  if (!game || !data?.hasStats) return base;
  const cached = computed.get(game);
  if (cached) return cached;
  const matrix = localChart(game);
  const types = matrix && table(Object.entries(matrix).map(([name, effectiveness]): Type => ({
    kind: "Type", id: toID(name), name: name as Type["name"], effectiveness: effectiveness as Type["effectiveness"],
  })));
  const species = table(data.keys.map((name): Species => {
    const id = toID(searchKey(name));
    const stock = base.species.get(id);
    const row = data.record(name)!;
    return {
      ...stock, kind: "Species", id, name: stock?.name ?? name as Species["name"],
      types: row.types as Species["types"], baseStats: row.baseStats,
      weightkg: stock?.weightkg ?? 0,
    };
  }));
  const moves = table(data.moves.map(({ value }): Move => {
    const id = toID(moveID(value));
    const stock = base.moves.get(id) ?? Generations.get(9).moves.get(id);
    const [type, , , power, category] = data.move(value)!;
    return {
      ...stock, kind: "Move", id, name: value as Move["name"], type: type as Move["type"],
      flags: stock?.flags ?? {}, basePower: power ?? stock?.basePower ?? 0, category: category ?? stock?.category,
    };
  }));
  const generation = { ...base, types: types ?? base.types, species, moves };
  computed.set(game, generation);
  return generation;
}
