import { isBridge, type AreaMap, type Place, type Point } from "./area-map.ts";

export type Box = [x: number, y: number, width: number, height: number];
export type Decoration = { kind: "tree" | "hill" | "wave"; at: Point; scale: number };
// Outlines as SVG path data, from the open sea up to the high ground.
export type Terrain = { shelf: string; shallows: string; land: string; meadow: string; high: string; decorations: Decoration[] };

// The same map must look the same every time, so chance comes from the position alone.
const chance = (x: number, y: number, seed: number) => {
  let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1274126177);
  n = Math.imul(n ^ (n >>> 13), 1103515245);
  return ((n ^ (n >>> 16)) >>> 0) / 2 ** 32;
};
// Smooth noise from -1 to 1.
function noise(x: number, y: number, seed: number) {
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const [u, v] = [x - i, y - j].map((t) => t * t * (3 - 2 * t));
  const row = (y: number) => chance(i, y, seed) * (1 - u) + chance(i + 1, y, seed) * u;
  return (row(j) * (1 - v) + row(j + 1) * v) * 2 - 1;
}
const rough = (x: number, y: number, seed: number) => noise(x * 0.7, y * 0.7, seed) * 0.6 + noise(x * 1.7, y * 1.7, seed + 1) * 0.4;

function toLine(x: number, y: number, line: readonly Point[]) {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1];
    const [dx, dy] = [line[i][0] - ax, line[i][1] - ay];
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    // Math.hypot is many times slower, and this runs millions of times.
    best = Math.min(best, (x - ax - dx * t) ** 2 + (y - ay - dy * t) ** 2);
  }
  return Math.sqrt(best);
}
const toBox = (x: number, y: number, [left, top, width, height]: Box) => Math.hypot(Math.max(left - x, 0, x - left - width), Math.max(top - y, 0, y - top - height));
function distanceTo(x: number, y: number, { at, line, box }: Place) {
  return at ? Math.sqrt((x - at[0]) ** 2 + (y - at[1]) ** 2) : line ? toLine(x, y, line) : toBox(x, y, box!);
}
// How far inside a polygon a point is. Outside is negative.
function inside(x: number, y: number, points: Point[]) {
  let within = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [[ax, ay], [bx, by]] = [points[i], points[j]];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) within = !within;
  }
  const edge = toLine(x, y, [...points, points[0]]);
  return within ? edge : -edge;
}

// The outline around every grid value above zero, by marching squares.
function contour(field: Float32Array, columns: number, rows: number, place: (column: number, row: number) => Point) {
  const value = (c: number, r: number) => (c > 0 && r > 0 && c < columns - 1 && r < rows - 1 ? field[r * columns + c] : -1);
  const next = new Map<number, number>();
  const points = new Map<number, Point>();
  // Each crossed grid edge has a number: across from a corner, or down from it.
  const cross = (c: number, r: number, down: 0 | 1) => {
    const key = (r * columns + c) * 2 + down;
    if (!points.has(key)) {
      const [a, b] = [value(c, r), value(c + 1 - down, r + down)];
      const t = a / (a - b);
      points.set(key, place(c + (down ? 0 : t), r + (down ? t : 0)));
    }
    return key;
  };
  for (let r = 0; r < rows - 1; r++)
    for (let c = 0; c < columns - 1; c++) {
      const corners = [value(c, r) > 0, value(c + 1, r) > 0, value(c + 1, r + 1) > 0, value(c, r + 1) > 0];
      if (corners.every((corner) => corner === corners[0])) continue;
      const side = [() => cross(c, r, 0), () => cross(c + 1, r, 1), () => cross(c, r + 1, 0), () => cross(c, r, 1)];
      // Going clockwise, pair each way out of the land with the next way back in.
      for (let i = 0; i < 4; i++) {
        if (!corners[i] || corners[(i + 1) % 4]) continue;
        let j = (i + 1) % 4;
        while (corners[j] || !corners[(j + 1) % 4]) j = (j + 1) % 4;
        next.set(side[i](), side[j]());
      }
    }
  const show = ([x, y]: Point) => `${+x.toFixed(2)} ${+y.toFixed(2)}`;
  let path = "";
  while (next.size) {
    const loop: Point[] = [];
    let key: number | undefined = next.keys().next().value;
    while (key !== undefined && next.has(key)) {
      loop.push(points.get(key)!);
      const to: number = next.get(key)!;
      next.delete(key);
      key = to;
    }
    // Specks only look like dirt.
    if (loop.length < 8) continue;
    const middle = (i: number): Point => {
      const [a, b] = [loop[i % loop.length], loop[(i + 1) % loop.length]];
      return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    };
    path += "M" + show(middle(0)) + loop.map((_, i) => `Q${show(loop[(i + 1) % loop.length])} ${show(middle(i + 1))}`).join("") + "Z";
  }
  return path;
}

const detail = 5;
// Built places keep their straight edges and have no wild land.
const built = new Set(["lumiose", "terarium"]);
// Mainland regions, whose places sit further apart.
const mainland = new Set(["unova", "kalos"]);

// Shapes the land. Maps with their own ground get rougher coasts. For the rest, land gathers
// around the places, fills the gaps between them and leaves sea routes and rivers clear.
export function terrainOf(map: AreaMap, keepClear: Box[] = []): Terrain {
  const [width, height] = map.size;
  const { ground, places, rivers = [] } = map;
  const seed = [...map.id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) | 0, 7);
  const wild = !built.has(map.id);
  // Land that runs off the map has to reach the edges of any window.
  const open = ground?.some(({ points }) => points.some(([x, y]) => x < -5 || y < -5 || x > width + 5 || y > height + 5));
  const margin = open ? 13 : 4;
  const [columns, rows] = [(width + margin * 2) * detail + 1, (height + margin * 2) * detail + 1];
  const at = (c: number, r: number): Point => [c / detail - margin, r / detail - margin];
  const field = new Float32Array(columns * rows);
  const spot = (i: number) => at(i % columns, Math.floor(i / columns));
  // A bridge over a river joins two shores. Any other bridge stands in open water.
  const spans = ({ line }: Place) => rivers.some((river) => river.some(([x, y]) => toLine(x, y, line!) < 0.3));
  const dry = places.filter((p) => p.kind !== "sea" && !(p.line && isBridge(p) && !spans(p)));
  const sea = places.filter((p) => p.kind === "sea" && p.line);
  const reach = mainland.has(map.id) ? 1.75 : 1.2;
  for (let i = 0; i < field.length; i++) {
    const [x, y] = spot(i);
    let level = -Infinity;
    if (ground) {
      for (const { kind, points } of ground) level = kind === "land" ? Math.max(level, inside(x, y, points) + 0.25) : Math.min(level, 0.08 - inside(x, y, points));
      if (wild) level += rough(x, y, seed) * 0.32;
    } else {
      let near = 0;
      let closest = Infinity;
      for (const p of dry) {
        const d = distanceTo(x, y, p);
        closest = Math.min(closest, d);
        near += Math.exp(-2.4 * d);
      }
      // Close places merge into one coast, without swelling where many meet.
      level = reach - closest + Math.min(0.4, closest + Math.log(near || 1e-30) / 2.4) + rough(x, y, seed) * 0.5;
      for (const { line } of sea) level = Math.min(level, Math.max(toLine(x, y, line!) - 0.5, 0.62 - closest));
    }
    field[i] = level;
  }
  if (!ground) {
    // Water the land closes in on becomes land too.
    const reached = new Uint8Array(field.length);
    const queue = [0];
    reached[0] = 1;
    while (queue.length) {
      const i = queue.pop()!;
      const c = i % columns;
      for (const j of [c ? i - 1 : -1, c < columns - 1 ? i + 1 : -1, i - columns, i + columns])
        if (j >= 0 && j < field.length && !reached[j] && field[j] <= 0) (reached[j] = 1), queue.push(j);
    }
    for (let i = 0; i < field.length; i++) if (!reached[i] && field[i] <= 0) field[i] = 0.9;
  }
  if (rivers.length)
    for (let i = 0; i < field.length; i++) {
      const [x, y] = spot(i);
      for (const river of rivers) field[i] = Math.min(field[i], toLine(x + noise(x, y, seed) * 0.25, y, river) - 0.34 - noise(x, y, seed + 5) * 0.1);
    }

  const woods = (x: number, y: number) => noise(x * 0.33, y * 0.33, seed + 9) + noise(x, y, seed + 11) * 0.3;
  const hills = (x: number, y: number) => noise(x * 0.3, y * 0.3, seed + 20) + noise(x, y, seed + 21) * 0.3;
  const trace = (shore: number, value?: (x: number, y: number) => number) =>
    contour(
      field.map((level, i) => (value && level > shore ? Math.min(level - shore, value(...spot(i))) : level - shore)),
      columns,
      rows,
      at,
    );
  const decorations: Decoration[] = [];
  const step = 0.92;
  if (wild)
    for (let j = Math.floor(-margin / step); j * step < height + margin; j++)
      for (let i = Math.floor(-margin / step); i * step < width + margin; i++) {
        const x = (i + 0.2 + chance(i, j, seed + 30) * 0.6) * step;
        const y = (j + 0.2 + chance(i, j, seed + 31) * 0.6) * step;
        const [c, r] = [Math.round((x + margin) * detail), Math.round((y + margin) * detail)];
        if (c < 0 || r < 0 || c >= columns || r >= rows) continue;
        const level = field[r * columns + c];
        const roll = chance(i, j, seed + 32);
        let kind: Decoration["kind"] | undefined;
        if (level < -1.3) kind = roll < 0.13 ? "wave" : undefined;
        else if (level < 0.5) continue;
        else if (woods(x, y) > 0.12) kind = roll < 0.8 ? "tree" : undefined;
        else if (hills(x, y) > 0.2) kind = roll < 0.6 ? "hill" : undefined;
        else if (roll < 0.07) kind = "tree";
        if (!kind || places.some((p) => distanceTo(x, y, p) < 0.72) || keepClear.some((box) => toBox(x, y, box) < 0.3)) continue;
        decorations.push({ kind, at: [+x.toFixed(2), +y.toFixed(2)], scale: +(0.8 + chance(i, j, seed + 33) * 0.4).toFixed(2) });
      }
  return {
    shelf: trace(-1.05),
    shallows: trace(-0.48),
    land: trace(0),
    meadow: wild ? trace(0.22, (x, y) => woods(x, y) - 0.05) : "",
    high: wild ? trace(0.4, (x, y) => hills(x, y) - 0.12) : "",
    decorations,
  };
}
