import species from "../data/core/pokemon.json" with { type: "json" };
import { searchKey } from "./utils/pokemon.ts";
import { paintIcon } from "./person-icon.ts";
import charm from "./assets/icons/key-item/shiny-charm.png";

// An emoji-style picker for your own Pokémon: search every species, toggle
// shiny, pick from a grid. Only the rows in view exist as elements, and
// sprites are prepared only as they scroll into view.
const cell = { width: 44, height: 40 };
const overscan = 2;
const keys = species.map((name, index) => ({ name, key: searchKey(name), number: index + 1 }));

function matches(query: string) {
  const text = query.trim().replace(/^#/, "");
  if (!text) return keys;
  if (/^\d+$/.test(text)) {
    const n = Number(text);
    return keys.filter((k) => String(k.number).startsWith(text) || k.number === n);
  }
  const key = searchKey(text);
  // Names that start with the search come first.
  const starts = keys.filter((k) => k.key.startsWith(key));
  const within = keys.filter((k) => !k.key.startsWith(key) && k.key.includes(key));
  return [...starts, ...within];
}

export function pokemonPicker(options: {
  current: () => { icon: string; shiny: boolean };
  pick: (species: string) => void;
  shiny: (on: boolean) => void;
}) {
  const get = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const toggle = get<HTMLButtonElement>("me-pick");
  const panel = get<HTMLElement>("me-picker");
  const search = get<HTMLInputElement>("me-search");
  const shiny = get<HTMLButtonElement>("me-shiny");
  const grid = get<HTMLElement>("me-grid");
  const none = get<HTMLElement>("me-none");
  const inner = document.createElement("div");
  inner.className = "me-grid-inner";
  grid.append(inner);
  shiny.querySelector("img")!.src = charm;

  let results = keys;
  let columns = 6;
  let active = 0;
  let frame = 0;
  const pool: HTMLButtonElement[] = [];

  function option(i: number) {
    let button = pool[i];
    if (!button) {
      button = document.createElement("button");
      button.type = "button";
      button.role = "option";
      button.tabIndex = -1;
      const icon = document.createElement("span");
      icon.className = "me-sprite";
      button.append(icon);
      button.onclick = () => choose(Number(button.dataset.index));
      pool[i] = button;
    }
    return button;
  }
  // Draw the rows in view, reusing the same few buttons.
  function draw() {
    frame = 0;
    columns = Math.max(1, Math.floor(grid.clientWidth / cell.width));
    const rows = Math.ceil(results.length / columns);
    inner.style.height = rows * cell.height + "px";
    const first = Math.max(0, Math.floor(grid.scrollTop / cell.height) - overscan);
    const last = Math.min(rows, Math.ceil((grid.scrollTop + grid.clientHeight) / cell.height) + overscan);
    const { icon, shiny: isShiny } = options.current();
    const offset = Math.max(0, Math.floor((grid.clientWidth - columns * cell.width) / 2));
    let used = 0;
    for (let row = first; row < last; row++)
      for (let col = 0; col < columns; col++) {
        const index = row * columns + col;
        const entry = results[index];
        if (!entry) break;
        const button = option(used++);
        button.dataset.index = String(index);
        button.id = "me-option-" + index;
        button.ariaLabel = entry.name;
        button.dataset.tooltip = entry.name;
        button.ariaSelected = String(entry.name === icon);
        button.classList.toggle("active", index === active);
        button.style.transform = `translate(${offset + col * cell.width}px, ${row * cell.height}px)`;
        paintIcon(button.firstElementChild as HTMLElement, { icon: entry.name, shiny: isShiny }, [34, 30]);
        if (!button.isConnected) inner.append(button);
      }
    for (const extra of pool.slice(used)) extra.remove();
    none.hidden = results.length > 0;
    grid.setAttribute("aria-activedescendant", results[active] ? "me-option-" + active : "");
  }
  const redraw = () => (frame ||= requestAnimationFrame(draw));
  grid.addEventListener("scroll", redraw, { passive: true });

  function filter() {
    results = matches(search.value);
    active = 0;
    grid.scrollTop = 0;
    draw();
  }
  function reveal() {
    const row = Math.floor(active / columns);
    const top = row * cell.height;
    if (top < grid.scrollTop) grid.scrollTop = top;
    else if (top + cell.height > grid.scrollTop + grid.clientHeight)
      grid.scrollTop = top + cell.height - grid.clientHeight;
    draw();
  }
  function choose(index: number) {
    const entry = results[index];
    if (!entry) return;
    options.pick(entry.name);
    close();
    toggle.focus();
  }
  function open() {
    panel.hidden = false;
    toggle.ariaExpanded = "true";
    search.value = "";
    results = keys;
    // Start at your current Pokémon.
    active = Math.max(0, results.findIndex((k) => k.name === options.current().icon));
    shiny.ariaPressed = String(options.current().shiny);
    draw();
    grid.scrollTop = Math.max(0, Math.floor(active / columns) * cell.height - cell.height * 2);
    draw();
    search.focus();
  }
  function close() {
    panel.hidden = true;
    toggle.ariaExpanded = "false";
  }
  toggle.onclick = () => (panel.hidden ? open() : close());
  search.oninput = filter;
  shiny.onclick = () => {
    const on = shiny.ariaPressed !== "true";
    shiny.ariaPressed = String(on);
    options.shiny(on);
    draw();
  };
  function move(event: KeyboardEvent) {
    const steps: Record<string, number> = {
      ArrowRight: 1,
      ArrowLeft: -1,
      ArrowDown: columns,
      ArrowUp: -columns,
    };
    if (event.key in steps) {
      event.preventDefault();
      active = Math.min(results.length - 1, Math.max(0, active + steps[event.key]));
      reveal();
    } else if (event.key === "Enter") {
      event.preventDefault();
      choose(active);
    } else if (event.key === "Escape" && !panel.hidden) {
      event.preventDefault();
      event.stopPropagation();
      close();
      toggle.focus();
    }
  }
  search.addEventListener("keydown", (event) => {
    // Left and right keep editing the search.
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") return;
    move(event);
  });
  grid.addEventListener("keydown", move);
  return { close };
}
