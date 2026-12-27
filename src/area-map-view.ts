import { artFor } from "./appearance.ts";
import { centerOf, type AreaMap, type Place } from "./area-map.ts";
import type { Area } from "./areas.ts";
import type { Run } from "./run.ts";
import { searchKey } from "./utils/pokemon.ts";

const ns = "http://www.w3.org/2000/svg";
function shape(tag: string, attributes: Record<string, string | number>) {
  const node = document.createElementNS(ns, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  return node;
}
// The same outline serves the ground under a place and the place itself.
function outline({ kind, at, line, box }: Place) {
  if (line) return shape("polyline", { points: line.join(" ") });
  if (box) return shape("rect", { x: box[0] + 0.12, y: box[1] + 0.12, width: box[2] - 0.24, height: box[3] - 0.24, rx: 0.3 });
  const [x, y] = at!;
  if (kind === "town") return shape("rect", { x: x - 0.42, y: y - 0.42, width: 0.84, height: 0.84, rx: 0.16 });
  return shape("circle", { cx: x, cy: y, r: 0.34 });
}
const short = ({ name, kind }: Place) => (kind === "town" ? name.replace(/ (City|Town|Island)$/, "") : name).replace(/ Province \((.*)\)$/, " $1");
// Routes, and Lumiose's sectors and wild zones, go by a number that fits on the place itself.
function numberOf(name: string) {
  const [, kind, number] = name.match(/^(?:Route|Wild Zone|(\w)\w+ Sector) (\d+)$/) ?? [];
  return number && (kind ?? "") + number;
}
const states = { caught: "Caught", missed: "Missed", open: "Open" };

// Areas not in the list still show, as landmarks.
export function drawMap(map: AreaMap, run: Run, areas: Area[], selected: string | undefined, pick: (area: Area) => void) {
  const byKey = new Map(areas.map((a) => [searchKey(a.name), a]));
  const [width, height] = map.size;
  const svg = shape("svg", { viewBox: `-1 -0.7 ${width + 1.4} ${height + 0.9}` }) as SVGSVGElement;
  svg.dataset.map = map.id;
  svg.style.setProperty("--columns", String(width));
  svg.style.setProperty("--rows", String(height));
  svg.role = "group";
  svg.ariaLabel = "Map of " + map.name;
  const ground = shape("g", { class: "ground" });
  const terrain = shape("g", { class: "terrain" });
  for (const { kind, points } of map.ground ?? []) terrain.append(shape("polygon", { points: points.join(" "), class: kind }));
  const layers = { sea: shape("g", {}), route: shape("g", {}), spot: shape("g", {}), town: shape("g", {}) };
  const marks = shape("g", { class: "marks" });
  const buttons: { node: SVGElement; at: readonly number[] }[] = [];
  for (const place of map.places) {
    if (place.kind !== "sea" && !map.ground) ground.append(outline(place));
    const node = shape("g", { class: "place" });
    node.dataset.kind = place.kind;
    if (place.line) node.dataset.line = "";
    node.append(outline(place));
    layers[place.kind].append(node);
    const [x, y] = centerOf(place);
    const area = byKey.get(searchKey(place.name));
    const number = numberOf(place.name);
    if (place.kind === "town" || (map.named && !number)) {
      const side = place.label === "left" ? -1 : place.label === "right" || place.box ? 1 : 0;
      const label = shape("text", { x: x + side * (place.box ? -0.3 : 0.6), y: place.label === "up" ? y - 0.58 : side || place.line ? y + 0.16 : y + 0.92, class: place.kind === "town" ? "town-name" : "spot-name" });
      if (side) label.style.textAnchor = side < 0 ? "end" : "start";
      label.textContent = short(place);
      marks.append(label);
    }
    const member = area?.state === "caught" && run.members.find((m) => m.id === area.members[0]);
    if (member) {
      const image = shape("image", { x: x - 0.95, y: y - 1, width: 1.9, height: 1.6, href: artFor(member.species, member.details).icon });
      marks.append(image);
    } else if (area?.state === "missed") marks.append(shape("path", { class: "cross", d: `M${x - 0.24} ${y - 0.24}l.48 .48m0-.48l-.48 .48` }));
    else if (number) {
      const label = shape("text", { x, y: y + 0.15, class: "route-number" });
      label.textContent = number;
      marks.append(label);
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
    const target = outline(place);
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
  svg.append(terrain, ground, layers.sea, layers.route, layers.town, layers.spot, marks);
  return svg;
}
