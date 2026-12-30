import data from "../data/maps.json" with { type: "json" };
import { baseGame, definitionOf, games, type Game, type GameInput } from "./games.ts";
import type { GameDefinition } from "./game-definition.ts";
import { journeyFor } from "./journey.ts";
import { searchKey } from "./utils/pokemon.ts";

export type Point = [x: number, y: number];
// One place on a map, in grid squares from the top left. It's a point, a line along a route, or a
// box of open sea given as x, y, width and height.
export type Place = {
  name: string;
  kind: "town" | "route" | "sea" | "spot";
  at?: Point;
  line?: Point[];
  box?: [x: number, y: number, width: number, height: number];
  // Which side a town's name goes, when below would cover a route.
  label?: "up" | "left" | "right";
  // Only these games have it here.
  games?: string[];
};
// Land and lakes, drawn in order under the places.
export type Ground = { kind: "land" | "water"; points: Point[] };
// On a named map every place shows its name, as its areas are regions rather than routes.
// A trail connects points in order on a route diagram.
// Rivers cut across land that has no ground of its own.
export type AreaMap = { id: string; name: string; size: Point; named?: boolean; trail?: boolean; ground?: Ground[]; rivers?: Point[][]; places: Place[] };

const maps = data as unknown as Record<string, Omit<AreaMap, "id">>;
const regions: Record<string, string[]> = {
  Kanto: ["kanto", "sevii-1", "sevii-4", "sevii-6"],
  Johto: ["johto", "kanto"],
  Hoenn: ["hoenn"],
  Sinnoh: ["sinnoh"],
  Unova: ["unova"],
  Kalos: ["kalos"],
  Alola: ["melemele", "akala", "ulaula", "poni"],
  Galar: ["galar-south", "galar-north", "isle-of-armor", "crown-tundra"],
  Hisui: ["fieldlands", "mirelands", "coastlands", "highlands", "icelands"],
  Paldea: ["paldea", "kitakami", "terarium"],
  "Lumiose City": ["lumiose"],
  Orre: ["orre"],
  Talrega: ["talrega", "odyssey-grove", "odyssey-depths"],
};
const diagrams = new WeakMap<GameDefinition, AreaMap[]>();
const drawn = new Map<Game, AreaMap[]>();
// The maps of a game's world. Games without one get an empty list.
export function mapsFor(input: GameInput): AreaMap[] {
  const def = definitionOf(input);
  if (def) {
    let result = diagrams.get(def);
    if (!result) {
      result = (def.maps ?? []).map(({ name, width, height, places, trail }, index) => ({
        id: "custom-" + index, name, size: [width, height], named: true, trail,
        places: places.map(({ area, x, y, kind }) => ({ name: area, kind: kind ?? "spot", at: [x, y] })),
      }));
      diagrams.set(def, result);
    }
    return result;
  }
  const game = baseGame(input);
  let list = drawn.get(game);
  if (list) return list;
  const { encounters } = journeyFor(game);
  // A place shared by two maps belongs to the first, as Victory Road does in Johto's games.
  const taken = new Set<string>();
  list = (regions[games[game].region] ?? []).flatMap((id) => {
    const { places, ...map } = maps[id];
    const here = places.filter((p) => {
      if (taken.has(p.name) || (p.games && !p.games.includes(game))) return false;
      // Towns and routes always help find the way. Caves and the like need something to catch.
      return p.kind !== "spot" || Object.hasOwn(encounters, p.name);
    });
    if (!here.some((p) => Object.hasOwn(encounters, p.name))) return [];
    for (const p of here) taken.add(p.name);
    return [{ id, ...map, places: here }];
  });
  drawn.set(game, list);
  return list;
}
export const isBridge = ({ name }: Place) => /bridge$/i.test(name);
// The map each area is on, by search key.
const found = new WeakMap<AreaMap[], Map<string, string>>();
export function mapOf(game: GameInput, area: string) {
  const list = mapsFor(game);
  let index = found.get(list);
  if (!index) found.set(list, (index = new Map(list.flatMap((m) => m.places.map((p) => [searchKey(p.name), m.id])))));
  return index.get(searchKey(area));
}
// Where a place's marker goes: halfway along a line, or in the corner of a box, clear of the towns in it.
export function centerOf({ at, line, box }: Place): Point {
  if (at) return at;
  if (box) return [box[0] + 0.7, box[1] + 0.6];
  const points = line!;
  const steps = points.slice(1).map(([x, y], i) => Math.hypot(x - points[i][0], y - points[i][1]));
  let left = steps.reduce((a, b) => a + b, 0) / 2;
  let i = 0;
  while (i < steps.length - 1 && left > steps[i]) left -= steps[i++];
  const [[x, y], [X, Y]] = [points[i], points[i + 1]];
  const t = steps[i] ? left / steps[i] : 0;
  return [x + (X - x) * t, y + (Y - y) * t];
}
