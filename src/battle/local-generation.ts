import { definitionDex, fullName } from "../definition-dex.ts";
import type { GameDefinition } from "../game-definition.ts";
import { Generations, toID } from "@smogon/calc";
import { hackData, type TypeMatrix } from "../hacks.ts";
import type { Game, GameInput } from "../games.ts";
import { searchKey } from "../utils/pokemon.ts";
import { moveID } from "../move-catalog.ts";
import charts from "../../data/generated/matchups.json" with { type: "json" };

type Generation = ReturnType<typeof Generations.get>;
type Row<T extends { get: (...args: never[]) => unknown }> = NonNullable<ReturnType<T["get"]>>;
type Type = Row<Generation["types"]>;
type Species = Row<Generation["species"]>;
type Move = Row<Generation["moves"]>;
type ID = Species["id"];

export function localChart(game?: GameInput): TypeMatrix | undefined {
  if (game && typeof game !== "string") return definitionDex(game)?.chart;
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
// A definition replaces selected data rows, retaining the base game's mechanics.
// Neither this table nor the base generation is mutated by subsequent calculations.
const custom = new WeakMap<GameDefinition, Generation>();
function definedGeneration(base: Generation, dex: NonNullable<ReturnType<typeof definitionDex>>) {
  const cached = custom.get(dex.def);
  if (cached) return cached;
  const types = table(Object.entries(dex.chart).map(([name, effectiveness]): Type => ({
    kind: "Type", id: toID(name), name: name as Type["name"], effectiveness: effectiveness as Type["effectiveness"],
  })));
  const mons = new Map([...base.species].map((s) => [s.id, s]));
  const latest = Generations.get(9);
  for (const row of [...dex.rows].sort((a, b) => Number(!!a.form) - Number(!!b.form))) {
    const label = fullName(row);
    const id = toID(searchKey(label));
    const stock = mons.get(id) ?? latest.species.get(id) ?? mons.get(toID(searchKey(row.name)));
    const baseStats = row.baseStats ?? stock?.baseStats;
    const typing = row.types ?? stock?.types;
    if (!baseStats || !typing) continue;
    const name = stock?.id === id ? stock.name : label as Species["name"];
    mons.set(id, {
      ...stock, kind: "Species", id, name, baseStats, types: typing as Species["types"], weightkg: stock?.weightkg ?? 0,
    });
  }
  const moves = new Map([...base.moves].map((m) => [m.id, m]));
  for (const row of dex.rows) {
    for (const name of [...(row.moves ?? []), ...(row.levelMoves?.map((m) => m.move) ?? [])]) {
      const id = toID(moveID(name));
      const stock = latest.moves.get(id);
      if (!moves.has(id) && stock && Object.hasOwn(dex.chart, stock.type)) moves.set(id, stock);
    }
  }
  for (const move of dex.moves.values()) {
    const id = toID(moveID(move.name));
    const stock = moves.get(id) ?? latest.moves.get(id);
    moves.set(id, {
      ...stock, kind: "Move", id, name: move.name as Move["name"], type: move.type as Move["type"],
      flags: stock?.flags ?? {}, basePower: move.power, category: move.category,
    });
  }
  const generation = { ...base, types, species: table([...mons.values()]), moves: table([...moves.values()]) };
  custom.set(dex.def, generation);
  return generation;
}

export function localGeneration(base: Generation, game?: GameInput) {
  if (game && typeof game !== "string") {
    const dex = definitionDex(game);
    return dex ? definedGeneration(base, dex) : base;
  }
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
