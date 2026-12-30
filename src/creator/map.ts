import type { DefinitionMap, GameDefinition } from "../game-definition.ts";
import { action, check, collection, el, group, hint, number, pick, text } from "./fields.ts";
import { areaNames } from "./route.ts";

type Place = DefinitionMap["places"][number];

function diagram(def: GameDefinition, map: DefinitionMap) {
  const node = el("section");
  const board = el("div", "", "maker-map");
  const options = el("div");
  let active = 0;
  const controls = group();
  const pinList = el("div", "", "maker-pins");
  const add = action("+ Pin", () => {
    const place = next();
    if (!place) return;
    active = map.places.push(place) - 1;
    show();
  });
  function next(): Place | undefined {
    const used = new Set(def.maps?.flatMap(m => m.places.map(p => p.area)));
    const area = areaNames(def).find(a => !used.has(a));
    if (!area || map.places.length >= 100 || map.width < 4 || map.height < 4 ||
      !(map.width <= 48 && map.height <= 40)) return;
    const occupied = new Set(map.places.map(p => p.y * map.width + p.x));
    const start = Math.floor(map.height / 2) * map.width + Math.floor(map.width / 2);
    for (let n = 0; n < map.width * map.height; n++) {
      const pos = (start + n) % (map.width * map.height);
      if (!occupied.has(pos)) return { area, x: pos % map.width, y: Math.floor(pos / map.width) };
    }
  }
  const help = hint("");
  function paint() {
    const { width, height } = map;
    board.replaceChildren();
    add.disabled = !next();
    board.hidden = !(width >= 4 && width <= 48 && height >= 4 && height <= 40);
    if (board.hidden) return;
    board.style.aspectRatio = width + " / " + height;
    board.style.setProperty("--columns", String(width));
    board.style.setProperty("--rows", String(height));
    if (map.trail) {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 " + width + " " + height);
      svg.setAttribute("preserveAspectRatio", "none");
      svg.setAttribute("aria-hidden", "true");
      const path = document.createElementNS(svg.namespaceURI, "polyline");
      path.setAttribute("points", map.places.filter(p => Number.isFinite(p.x) && Number.isFinite(p.y))
        .map(p => (p.x + .5) + "," + (p.y + .5)).join(" "));
      path.setAttribute("vector-effect", "non-scaling-stroke");
      svg.append(path);
      board.append(svg);
    }
    map.places.forEach((spot, i) => {
      if (!(spot.x >= 0 && spot.x < width && spot.y >= 0 && spot.y < height)) return;
      const pin = action(String(i + 1), () => { active = i; show(); }, spot.area);
      pin.ariaPressed = String(active === i);
      pin.dataset.kind = spot.kind ?? "spot";
      pin.style.left = (spot.x + .5) / width * 100 + "%";
      pin.style.top = (spot.y + .5) / height * 100 + "%";
      board.append(pin);
    });
  }
  board.onclick = e => {
    const place = map.places[active];
    if (!place || (e.target as Element).closest("button")) return;
    const rect = board.getBoundingClientRect();
    const x = Math.floor((e.clientX - rect.left) / rect.width * map.width);
    const y = Math.floor((e.clientY - rect.top) / rect.height * map.height);
    if (x < 0 || y < 0 || x >= map.width || y >= map.height) return;
    if (map.places.some(p => p.x === x && p.y === y)) return;
    place.x = x;
    place.y = y;
    show();
  };
  function show() {
    const spot = map.places[active];
    help.textContent = !areaNames(def).length ? "Add encounter areas in Route first." :
      spot ? "Choose a numbered pin, then tap a square to move it. Coordinates start at zero." :
        "Add a pin to place an encounter area on this map.";
    controls.replaceChildren(add);
    options.replaceChildren();
    pinList.replaceChildren();
    if (spot) {
      map.places.forEach((p, i) => {
        const pin = action((i + 1) + " " + p.area, () => { active = i; show(); });
        pin.ariaPressed = String(active === i);
        pinList.append(pin);
      });
      controls.append(action("Remove pin", () => {
        map.places.splice(active, 1);
        active = Math.max(0, active - 1);
        show();
      }));
      options.append(group(pick("Mapped area", spot.area, areaNames(def), s => { spot.area = s; show(); }),
        pick("Marker", spot.kind ?? "spot", [["spot", "Spot"], ["town", "Town"]], s => {
          spot.kind = s as Place["kind"];
          paint();
        })),
        group(number("X", spot.x, n => { spot.x = n; paint(); }, 0, map.width - 1),
          number("Y", spot.y, n => { spot.y = n; paint(); }, 0, map.height - 1)));
    }
    paint();
  }
  node.append(group(text("Map name", map.name, s => map.name = s, "Coast", "", 48),
      number("Width", map.width, n => { map.width = n; show(); }, 4, 48),
      number("Height", map.height, n => { map.height = n; show(); }, 4, 40)),
    check("Join pins with a trail", map.trail, on => { map.trail = on; paint(); }),
    help, board, pinList, controls, options);
  show();
  return node;
}

export function maps(def: GameDefinition) {
  return collection<DefinitionMap>("Map", def.maps ??= [],
    [["Map", () => ({ name: def.region ?? "", width: 12, height: 8, trail: true, places: [] })]],
    m => m.name || "New map", m => diagram(def, m),
    { limit: 12, empty: "Create a grid and place the areas you added in Route." });
}
