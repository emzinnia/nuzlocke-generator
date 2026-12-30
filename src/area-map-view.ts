import { artFor } from "./appearance.ts";
import { centerOf, isBridge, type AreaMap, type Place, type Point } from "./area-map.ts";
import { terrainOf, type Box, type Terrain } from "./area-terrain.ts";
import type { Area } from "./areas.ts";
import type { Run } from "./run.ts";
import { searchKey } from "./utils/pokemon.ts";

const ns = "http://www.w3.org/2000/svg";
function shape(tag: string, attributes: Record<string, string | number>) {
  const node = document.createElementNS(ns, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  return node;
}
// Corners are rounded off, so roads bend instead of turning sharply.
function bend(line: readonly Point[]) {
  const show = (x: number, y: number) => `${+x.toFixed(2)} ${+y.toFixed(2)}`;
  let path = "M" + show(...line[0]);
  for (let i = 1; i < line.length - 1; i++) {
    const [[ax, ay], [x, y], [bx, by]] = [line[i - 1], line[i], line[i + 1]];
    const [before, after] = [Math.hypot(ax - x, ay - y), Math.hypot(bx - x, by - y)];
    const cut = Math.min(0.5, before / 2, after / 2);
    const [from, to] = [cut / (before || 1), cut / (after || 1)];
    path += `L${show(x + (ax - x) * from, y + (ay - y) * from)}Q${show(x, y)} ${show(x + (bx - x) * to, y + (by - y) * to)}`;
  }
  return path + "L" + show(...line.at(-1)!);
}
// The place itself, or a wider edge around it.
function outline({ kind, at, line, box }: Place, grow = 0) {
  if (line) return shape("path", { d: bend(line) });
  if (box) return shape("rect", { x: box[0] + 0.12, y: box[1] + 0.12, width: box[2] - 0.24, height: box[3] - 0.24, rx: 0.3 });
  const [x, y] = at!;
  const half = 0.33 + grow;
  if (kind === "town") return shape("rect", { x: x - half, y: y - half, width: half * 2, height: half * 2, rx: 0.14 + grow });
  return shape("circle", { cx: x, cy: y, r: 0.36 + grow });
}
// Small drawings for the kinds of places, centered on 0 0. The first match wins.
const symbols: [string, RegExp, string][] = [
  ["water", /\b(Lake|Lakefront|Sea|Bay|Spring|Lagoon|Beach|Falls|Shore|Riverbank|Pool|Marsh|Moor|Bog|Wetlands|Whirl|Cove|Waterhead|Brooklet|Oasis)\b/, "M-.2 -.06q.05 -.08 .1 0t.1 0t.1 0t.1 0M-.2 .09q.05 -.08 .1 0t.1 0t.1 0t.1 0"],
  ["cave", /\b(Cave|Cavern|Caves|Tunnel|Passage|Mt|Mount|Mountain|Victory Road|Chasm|Mine|Hollow|Den|Well|Canyon|Peak|Volcano|Pass|Path|Hills?|Crag|Cliffs|Slopes?|Ridge|Grotto|Underpass|Crater|Quarry|Ravine|Maw|Slab|Gate|Heights|Chamber|Rock|Terrace)\b/, "M-.23 .15l.15 -.27l.08 .13l.06 -.1l.17 .24z"],
  ["forest", /\b(Forest|Woods?|Park|Gardens?|Meadow|Farm|Ranch|Grove|Jungle|Tangle|Thicket|Safari|Bush|Paradise|Weald|Prairie|Fields?|Plains|Heartwood|Tree|Trail|Stand|Lowlands|Wilds)\b/, "M0 -.23l.17 .27h-.12v.15h-.1v-.15h-.12z"],
  ["building", /\b(Tower|Castle|Ruins|Laboratory|Lab|Mansion|Plant|Co|Dojo|Complex|House|Hotel|Palace|Shrine|Temple|HQ|Hideout|Chateau|Ironworks|Windworks|Pillar|School|Cemetery|Center|Mauville|Storage|Academy|Bldg|Building|Colosseum|Altar|Megamart|PWT|Frontier|Resort|Arena|Hall|Plaza|Lair|Camp|Settlement|Village|Lookout)\b/, "M-.17 .17v-.25l.17 -.13l.17 .13v.25h-.12v-.13h-.1v.13z"],
];
const dot = "M-.09 0a.09 .09 0 1 0 .18 0a.09 .09 0 1 0 -.18 0";
// Lines stop short of what they lead to, so draw them on to the town, road or cave they reach.
function joined(places: Place[]) {
  const lines = places.filter((p) => p.line);
  const towns = places.flatMap((p) => (p.kind === "town" && p.at ? [p.at] : []));
  const spots = places.flatMap((p) => (p.kind === "spot" && p.at ? [p.at] : []));
  const far = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const nearest = (from: Point, points: Point[], limit: number) => points.filter((p) => far(from, p) <= limit).sort((a, b) => far(from, a) - far(from, b))[0];
  return new Map(
    lines.map((place): [Place, Point[]] => {
      const line = place.line!;
      const others = lines.filter((p) => p !== place && (p.kind === "sea") === (place.kind === "sea"));
      const ends = others.flatMap((p) => [p.line![0], p.line!.at(-1)!]);
      const reach = (end: Point): Point[] => {
        const town = nearest(end, towns, 1.2);
        if (town) return far(end, town) ? [town] : [];
        const other = nearest(end, ends, 0.8);
        if (other) return far(end, other) ? [[(end[0] + other[0]) / 2, (end[1] + other[1]) / 2]] : [];
        const spot = place.kind !== "sea" && nearest(end, spots, 1.2);
        return spot ? [spot] : [];
      };
      // Roads that meet at right angles share the corner between them.
      const corner = (end: Point, before: Point): Point | undefined => {
        if (nearest(end, towns, 1.2)) return;
        const along = end[1] === before[1] ? 0 : end[0] === before[0] ? 1 : undefined;
        if (along === undefined) return;
        const across = 1 - along;
        const meets = others.flatMap(({ line }) =>
          line!.slice(1).flatMap((b, i) => {
            const a = line![i];
            const [low, high] = [Math.min(a[across], b[across]), Math.max(a[across], b[across])];
            return a[along] === b[along] && end[across] >= low - 0.6 && end[across] <= high + 0.6 ? [a[along]] : [];
          }),
        );
        const met = meets.filter((m) => Math.abs(m - end[along]) <= 0.8).sort((a, b) => Math.abs(a - end[along]) - Math.abs(b - end[along]))[0];
        return met === undefined ? undefined : along ? [end[0], met] : [met, end[1]];
      };
      const [start, stop] = [corner(line[0], line[1]), corner(line.at(-1)!, line.at(-2)!)];
      const full = [...(start ? [start] : [...reach(line[0]), line[0]]), ...line.slice(1, -1), ...(stop ? [stop] : [line.at(-1)!, ...reach(line.at(-1)!)])];
      // A straight road a hair out of line with its town would kink, so it runs straight there instead.
      const [a, b] = [full[0], full.at(-1)!];
      const off = line.map(([x, y]) => Math.abs((b[0] - a[0]) * (a[1] - y) - (a[0] - x) * (b[1] - a[1])) / (far(a, b) || 1));
      return [place, line.length === 2 && Math.max(...off) < 0.35 ? [a, b] : full];
    }),
  );
}
const short = ({ name, kind }: Place) => (kind === "town" ? name.replace(/(?<!^Black) (City|Town|Island)$/, "") : name).replace(/ Province \((.*)\)$/, " $1");
// Routes, and Lumiose's sectors and wild zones, go by a number that fits on the place itself.
function numberOf(name: string) {
  const [, kind, number] = name.match(/^(?:Route|Wild Zone|(\w)\w+ Sector) (\d+)$/) ?? [];
  return number && (kind ?? "") + number;
}
const states = { caught: "Caught", missed: "Missed", open: "Open" };

type Label = { x: number; y: number; anchor: "start" | "middle" | "end" };
type Layout = { terrain: Terrain; roads: Map<Place, Point[]>; labels: Map<Place, Label> };
const layouts = new WeakMap<AreaMap, Layout>();

// Names go wherever they cover the least, starting with below.
function placeLabels(map: AreaMap, roads: Map<Place, Point[]>) {
  const labels = new Map<Place, Label>();
  const taken: Box[] = map.places.filter((p) => !p.line).map(({ at, box }) => (at ? [at[0] - 0.4, at[1] - 0.4, 0.8, 0.8] : [box![0] + 0.3, box![1] + 0.2, 0.8, 0.8]));
  const steps: Point[] = [];
  for (const [place, line] of roads) {
    const [x, y] = centerOf(place);
    if (numberOf(place.name)) taken.push([x - 0.4, y - 0.28, 0.8, 0.56]);
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]];
      const count = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.25) || 1;
      for (let j = 0; j <= count; j++) steps.push([a[0] + ((b[0] - a[0]) * j) / count, a[1] + ((b[1] - a[1]) * j) / count]);
    }
  }
  const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]));
  const boxes: Box[] = [];
  const named = map.places.filter((p) => p.kind === "town" || (map.named && !numberOf(p.name)));
  for (const place of named.sort((a, b) => Number(b.kind === "town") - Number(a.kind === "town"))) {
    const size = place.kind === "town" ? 0.46 : 0.39;
    const wide = short(place).length * size * 0.6;
    const [x, y] = centerOf(place);
    const down = place.line ? 0.3 : 0.58;
    const options: [string, Label][] = [
      ["down", { x, y: y + down + size * 0.85, anchor: "middle" }],
      ["up", { x, y: y - down - size * 0.2, anchor: "middle" }],
      ["right", { x: x + 0.7, y: y + size * 0.35, anchor: "start" }],
      ["left", { x: x - 0.7, y: y + size * 0.35, anchor: "end" }],
      ["", { x: x + 0.35, y: y + 0.75, anchor: "start" }],
      ["", { x: x - 0.35, y: y + 0.75, anchor: "end" }],
      ["", { x: x + 0.35, y: y - 0.45, anchor: "start" }],
      ["", { x: x - 0.35, y: y - 0.45, anchor: "end" }],
    ];
    let best: { cost: number; label: Label; box: Box } | undefined;
    for (const [i, [side, label]] of options.entries()) {
      const left = label.x - { start: 0, middle: wide / 2, end: wide }[label.anchor];
      const box: Box = [left, label.y - size * 0.8, wide, size];
      let cost = side === (place.label ?? "down") ? 0 : 0.05 + i * 0.02;
      for (const other of taken) cost += overlap(box, other) * 4;
      for (const other of boxes) cost += overlap(box, other) * 8;
      for (const [x, y] of steps) if (x > box[0] && x < box[0] + wide && y > box[1] && y < box[1] + size) cost += 0.06;
      cost += (Math.max(0, -0.9 - left) + Math.max(0, left + wide - map.size[0] - 0.3)) * 2;
      if (!best || cost < best.cost) best = { cost, label, box };
    }
    labels.set(place, best!.label);
    boxes.push(best!.box);
  }
  return { labels, boxes };
}
function layoutOf(map: AreaMap) {
  let layout = layouts.get(map);
  if (!layout) {
    const roads = joined(map.places);
    const { labels, boxes } = placeLabels(map, roads);
    layouts.set(map, (layout = { roads, labels, terrain: terrainOf(map, boxes) }));
  }
  return layout;
}
const drawings = {
  tree: "M0 -.3l.17 .3h-.11v.1h-.12v-.1h-.11z",
  hill: "M-.32 .1q.2 -.42 .36 -.3q.12 .08 .28 .3M-.02 -.2q.02 .14 -.07 .22",
  wave: "M-.3 0q.075 -.1 .15 0t.15 0t.15 0t.15 0",
};
function drawTerrain({ shelf, shallows, land, meadow, high, decorations }: Terrain) {
  const terrain = shape("g", { class: "terrain" });
  for (const [name, d] of Object.entries({ shelf, shallows, cliff: land, land, meadow, high })) if (d) terrain.append(shape("path", { class: name, d }));
  for (const { kind, at, scale } of decorations) terrain.append(shape("path", { class: kind, d: drawings[kind], transform: `translate(${at.join(" ")}) scale(${scale})` }));
  return terrain;
}

// Box sprites have wide margins, mostly above. Full artwork has none, so it shrinks to fit.
function portrait(href: string, x: number, y: number) {
  const image = shape("image", { x: x - 1.45, y: y - 1.72, width: 2.9, height: 2.4, href });
  const art = new Image();
  art.onload = () => {
    if (art.naturalHeight <= 60) return;
    for (const [key, value] of Object.entries({ x: x - 0.5, y: y - 0.5, width: 1, height: 1 })) image.setAttribute(key, String(value));
  };
  art.src = href;
  return image;
}

// Areas not in the list still show, as landmarks.
export function drawMap(map: AreaMap, run: Run, areas: Area[], selected: string | undefined, pick: (area: Area) => void) {
  const byKey = new Map(areas.map((a) => [searchKey(a.name), a]));
  const [width, height] = map.size;
  const svg = shape("svg", { viewBox: `-1.2 -1.2 ${width + 1.8} ${height + 1.9}` }) as SVGSVGElement;
  svg.dataset.map = map.id;
  svg.style.setProperty("--columns", String(width));
  svg.style.setProperty("--rows", String(height));
  svg.role = "group";
  svg.ariaLabel = "Map of " + map.name;
  const { terrain, roads, labels } = layoutOf(map);
  // Every road's edge goes under every road, so they meet without seams.
  const edges = shape("g", { class: "road-edges" });
  const layers = { sea: shape("g", {}), route: shape("g", {}), spot: shape("g", {}), town: shape("g", {}) };
  const names = shape("g", { class: "marks" });
  const marks = shape("g", { class: "marks" });
  const buttons: { node: SVGElement; at: readonly number[] }[] = [];
  for (const place of map.places) {
    const drawn = place.line ? { ...place, line: roads.get(place)! } : place;
    const node = shape("g", { class: "place" });
    node.dataset.kind = place.kind;
    if (place.line) node.dataset.line = "";
    node.append(outline(drawn));
    if (place.line && place.kind !== "sea") {
      const edge = outline(drawn);
      if (isBridge(place)) {
        edge.classList.add("bridge");
        const planks = outline(drawn);
        planks.classList.add("planks");
        node.append(planks);
      }
      edges.append(edge);
    }
    layers[place.kind].append(node);
    const [x, y] = centerOf(place);
    const area = byKey.get(searchKey(place.name));
    const number = numberOf(place.name);
    const label = labels.get(place);
    if (label) {
      const name = shape("text", { x: label.x, y: label.y, class: place.kind === "town" ? "town-name" : "spot-name" });
      name.style.textAnchor = label.anchor;
      name.textContent = short(place);
      names.append(name);
    }
    const member = area?.state === "caught" && run.members.find((m) => m.id === area.members[0]);
    if (member) {
      marks.append(
        shape("circle", { class: "badge", cx: x, cy: y, r: 0.6 }),
        portrait(artFor(member.species, member.details).icon, x, y),
      );
    } else if (area?.state === "missed") {
      marks.append(shape("circle", { class: "badge missed", cx: x, cy: y, r: 0.38 }), shape("path", { class: "cross", d: `M${x - 0.14} ${y - 0.14}l.28 .28m0-.28l-.28 .28` }));
    } else if (number) {
      const wide = 0.34 + number.length * 0.2;
      const text = shape("text", { x, y: y + 0.13, class: "route-number " + place.kind });
      text.textContent = number;
      if (place.kind !== "spot") marks.append(shape("rect", { class: "sign " + place.kind, x: x - wide / 2, y: y - 0.25, width: wide, height: 0.5, rx: 0.16 }));
      marks.append(text);
    } else if (place.kind === "spot" && place.at) {
      const [kind, , d] = symbols.find(([, pattern]) => pattern.test(place.name)) ?? ["", , dot];
      marks.append(shape("path", { class: "symbol " + kind, d, transform: `translate(${x} ${y})` }));
    }
    if (!area) {
      const title = shape("title", {});
      title.textContent = place.name;
      node.append(title);
      continue;
    }
    node.dataset.state = area.state;
    node.role = "button";
    node.ariaLabel = [area.name, states[area.state], ...(member ? [member.species] : [])].join(" · ");
    node.ariaPressed = String(area.name === selected);
    node.dataset.tooltip = "";
    // A wider, unseen edge makes small places easier to hit.
    const target = outline(drawn, member ? 0.3 : 0.06);
    target.classList.add("target");
    node.append(target);
    node.onclick = () => pick(area);
    buttons.push({ node, at: [x, y] });
  }
  // One stop for Tab. The arrow keys then move to the nearest place that way.
  const current = buttons.find(({ node }) => node.ariaPressed === "true") ?? buttons[0];
  for (const { node } of buttons) node.tabIndex = node === current?.node ? 0 : -1;
  svg.onkeydown = (event) => {
    const from = buttons.find(({ node }) => node === event.target);
    if (!from) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      from.node.dispatchEvent(new MouseEvent("click"));
      return;
    }
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!way) return;
    event.preventDefault();
    let next: SVGElement | undefined;
    let best = Infinity;
    for (const { node, at } of buttons) {
      const [dx, dy] = [at[0] - from.at[0], at[1] - from.at[1]];
      const ahead = dx * way[0] + dy * way[1];
      const aside = Math.abs(dx * way[1]) + Math.abs(dy * way[0]);
      if (ahead > 0.05 && ahead + aside * 2 < best) (best = ahead + aside * 2), (next = node);
    }
    if (!next) return;
    from.node.tabIndex = -1;
    next.tabIndex = 0;
    next.focus();
  };
  const ground = drawTerrain(terrain);
  if (map.trail) {
    const line = map.places.flatMap((place) => place.at ? [place.at] : []);
    if (line.length > 1) ground.append(shape("path", { class: "trail", d: bend(line) }));
  }
  svg.append(ground, layers.sea, edges, layers.route, layers.town, layers.spot, names, marks);
  return svg;
}
