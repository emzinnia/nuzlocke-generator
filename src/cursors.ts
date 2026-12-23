import { regions, type Cursor, type Spot } from "./presence.ts";
import { nameOf } from "./people.ts";
import { showIcon } from "./person-icon.ts";
import type { Person, Pointer } from "./sync.ts";

// Everyone's pointer, labeled with their Pokémon and name. A pointer is placed
// within the most specific part of the page both people can see, so it lands
// in roughly the same spot even when screens and layouts differ.
const selector = regions.map((id) => (id === "header" ? "header" : "#" + id)).join(",");
const colors = ["#e5484d", "#3e63dd", "#30a46c", "#f76b15", "#8e4ec6", "#0090ff", "#d6409f", "#978365"];
const idle = 30_000;

function color(id: string) {
  let hash = 0;
  for (const c of id) hash = (hash * 31 + c.charCodeAt(0)) | 0;
  return colors[Math.abs(hash) % colors.length];
}
const element = (region: string) =>
  region === "header" ? document.querySelector("header") : document.getElementById(region);

// Position within an element's content, so scrolled panels line up.
function spot(el: Element, x: number, y: number): Spot {
  const rect = el.getBoundingClientRect();
  const width = Math.max(1, el.scrollWidth || rect.width, rect.width);
  const height = Math.max(1, el.scrollHeight || rect.height, rect.height);
  const id = el.tagName === "HEADER" ? "header" : el.id;
  // The image's own box already moves with zoom and pan.
  if (id === "stage") return [id, (x - rect.left) / rect.width, (y - rect.top) / rect.height];
  return [id, (x - rect.left + el.scrollLeft) / width, (y - rect.top + el.scrollTop) / height];
}
function place([region, fx, fy]: Spot): [number, number] | undefined {
  const el = element(region);
  if (!el) return;
  const rect = el.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  let x, y;
  if (region === "stage") {
    x = rect.left + fx * rect.width;
    y = rect.top + fy * rect.height;
  } else {
    x = rect.left + fx * Math.max(el.scrollWidth, rect.width) - el.scrollLeft;
    y = rect.top + fy * Math.max(el.scrollHeight, rect.height) - el.scrollTop;
  }
  // Scrolled out of view here: hide rather than pin to an edge.
  if (x < rect.left - 2 || x > rect.right + 2 || y < rect.top - 2 || y > rect.bottom + 2) return;
  return [x, y];
}

export function cursors(
  point: (cursor: Cursor | null) => void,
  listen: (listener: (pointer: Pointer) => void) => void,
  runId: () => string | undefined,
) {
  const layer = document.getElementById("cursors")!;
  const shown = new Map<string, { el: HTMLElement; cursor: Cursor; seen: number }>();
  let people = new Map<string, Person>();
  let last = 0;
  let queued: PointerEvent | undefined;
  let timer = 0;
  let away = true;

  // Send at most every 50 ms, always ending with the latest position.
  function send(event: PointerEvent) {
    const run = runId();
    if (!run) return;
    const target = document.elementFromPoint(event.clientX, event.clientY);
    const chain: Spot[] = [];
    // A popover or menu belongs to a region in the page's markup but is drawn
    // outside it, where the others have nothing to match. Skip regions the
    // pointer isn't actually over: the server refuses spots far outside them.
    for (let el = target?.closest(selector); el && chain.length < 3; el = el.parentElement?.closest(selector)) {
      const at = spot(el, event.clientX, event.clientY);
      if (at[1] >= 0 && at[1] <= 1 && at[2] >= 0 && at[2] <= 1) chain.push(at);
    }
    if (!chain.length) return leave();
    away = false;
    last = performance.now();
    point({ run, at: chain });
  }
  document.addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch") return;
    queued = event;
    if (timer) return;
    const wait = Math.max(0, 50 - (performance.now() - last));
    timer = window.setTimeout(() => {
      timer = 0;
      if (queued) send(queued);
      queued = undefined;
    }, wait);
  }, { passive: true });
  function leave() {
    if (away) return;
    away = true;
    point(null);
  }
  document.documentElement.addEventListener("pointerleave", leave);
  window.addEventListener("blur", leave);
  document.addEventListener("visibilitychange", () => document.hidden && leave());

  function draw(id: string) {
    const entry = shown.get(id);
    if (!entry) return;
    const person = people.get(id);
    const at = entry.cursor.run === runId() && person ? entry.cursor.at.map(place).find(Boolean) : undefined;
    entry.el.hidden = !at;
    if (at) entry.el.style.transform = `translate(${at[0]}px, ${at[1]}px)`;
    entry.el.classList.toggle("idle", Date.now() - entry.seen > idle);
  }
  function label(el: HTMLElement, person: Person | undefined) {
    const img = el.querySelector("img")!;
    const name = el.querySelector("span")!;
    if (!person) return;
    showIcon(img, person);
    name.textContent = nameOf(person);
  }
  listen((pointer) => {
    if (pointer.gone) {
      shown.get(pointer.id)?.el.remove();
      shown.delete(pointer.id);
      return;
    }
    let entry = shown.get(pointer.id);
    if (!entry) {
      const el = document.createElement("div");
      el.className = "cursor";
      el.style.setProperty("--cursor", color(pointer.id));
      el.innerHTML =
        '<svg viewBox="0 0 16 20" aria-hidden="true"><path d="M1 1v15l4.2-4 2.9 6.6 2.7-1.2-2.9-6.4H14z"/></svg><div class="cursor-tag"><img alt=""><span></span></div>';
      layer.append(el);
      entry = { el, cursor: pointer, seen: Date.now() };
      shown.set(pointer.id, entry);
    }
    entry.cursor = pointer;
    entry.seen = Date.now();
    label(entry.el, people.get(pointer.id));
    draw(pointer.id);
  });
  // Follow scrolling, zooming and resizing here.
  const redraw = () => {
    for (const id of shown.keys()) draw(id);
  };
  window.addEventListener("resize", redraw);
  document.addEventListener("scroll", redraw, { capture: true, passive: true });
  window.setInterval(redraw, 1000);
  new MutationObserver(redraw).observe(document.getElementById("stage")!, {
    attributes: true,
    attributeFilter: ["style"],
  });

  return {
    // Drop pointers of people who left, and keep labels current.
    people(here: Person[]) {
      people = new Map(here.filter((p) => p.id && !p.self).map((p) => [p.id!, p]));
      for (const [id, entry] of shown) {
        if (!people.has(id)) {
          entry.el.remove();
          shown.delete(id);
        } else label(entry.el, people.get(id));
      }
      redraw();
    },
    redraw,
  };
}
