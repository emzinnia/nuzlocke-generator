import { artFor, spritePalette } from "../appearance.ts";
import { games } from "../games.ts";
import charm from "../assets/icons/key-item/shiny-charm.png";
import { mascots } from "../mascots.ts";
import { species } from "../pokemon-suggestions.ts";
import { fieldSprite } from "../profile-sprites.ts";
import type { Run } from "../run.ts";
import type { Details } from "../profile.ts";
import { partyMembers } from "../utils/pokemon.ts";
import { fromHSV, toHSV } from "../utils/color.ts";
import { typeColors } from "../utils/type-color.ts";
import { autocomplete } from "./autocomplete.ts";
import "./color-picker.css";

const markup = `
  <div class="palette-tabs">
   <button type="button">Pokémon</button><button type="button">Types</button><button type="button">Games</button>
  </div>
  <div class="palette-library">
    <div class="palette-team">
      <div class="palette-sprites"></div>
      <div class="palette-lookup">
      <label class="palette-search">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.75"/><path d="m16 16 5 5"/></svg>
        <input aria-label="Find Pokémon colors" placeholder="Search Pokémon" spellcheck="false"/>
      </label>
      <button type="button" class="palette-shiny" aria-label="Shiny colors" data-tooltip><img alt="" /></button>
      </div>
      <div class="palette-shades"></div>
    </div>
    <div class="palette-grid" hidden></div>
    <div class="palette-grid games" hidden></div>
  </div>
  <div class="palette-plane" role="group" aria-label="Saturation and brightness">
    <input type="range" aria-label="Saturation" />
    <input type="range" aria-label="Brightness" />
    <i></i>
  </div>
  <input class="palette-hue" type="range" max="360" aria-label="Hue" />
  <div class="palette-tools">
   <button type="button" class="palette-reset" aria-label="Restore original color" data-tooltip></button>
   <input class="palette-hex" aria-label="Hex color" spellcheck="false" autocomplete="off" />
   <button type="button" class="palette-sample" aria-label="Sample screen color" data-tooltip hidden>
     <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 7 4-4a2.12 2.12 0 0 1 3 3l-4 4m-6-5 8 8M12 6 3 15l-1 6 6-1 9-9"/></svg>
   </button>
   <button type="button" class="palette-done">Done</button>
  </div>`;

type Source = { species: string; details?: Details };
type Sampler = new () => { open(): Promise<{ sRGBHex: string }> };
const clamp = (n: number) => Math.max(0, Math.min(1, n));
export function colorPicker(panel: HTMLElement, current: () => Run) {
  const pop = document.createElement("div");
  pop.className = "color-picker";
  pop.popover = "auto";
  pop.role = "dialog";
  pop.innerHTML = markup;
  const dialog = panel.closest("dialog");
  (dialog ?? document.body).append(pop);
  const find = <T extends HTMLElement = HTMLElement>(s: string) => pop.querySelector<T>(s)!;
  const hex = find<HTMLInputElement>(".palette-hex");
  const plane = find(".palette-plane");
  const [sat, val] = plane.querySelectorAll("input");
  const hue = find<HTMLInputElement>(".palette-hue");
  const team = find(".palette-sprites"),
    shades = find(".palette-shades");
  const search = find<HTMLInputElement>(".palette-search input");
  const tabs = pop.querySelectorAll<HTMLButtonElement>(".palette-tabs button");
  const pages = Array.from(find(".palette-library").children) as HTMLElement[];
  let well: HTMLButtonElement,
    original = "",
    hsv = toHSV("#ffffff"),
    ticket = 0;
  let owner = "",
    selection: Source | undefined,
    slot = -1;
  function paint(value: string) {
    pop.style.setProperty("--color", value);
    plane.style.setProperty("--hue", String(hsv.h));
    plane.style.setProperty("--x", hsv.s * 100 + "%");
    plane.style.setProperty("--y", (1 - hsv.v) * 100 + "%");
    hue.value = String(hsv.h);
    sat.value = String(hsv.s * 100);
    val.value = String(hsv.v * 100);
    if (document.activeElement !== hex) hex.value = value.toUpperCase();
    for (const button of pop.querySelectorAll<HTMLButtonElement>("[data-color]"))
      button.ariaPressed = String(button.value === value);
  }
  function change(value = fromHSV(hsv)) {
    if (well.value === value) {
      paint(value);
      return;
    }
    well.value = value;
    paint(value);
    well.dispatchEvent(new Event("input", { bubbles: true }));
  }
  function choose(value: string) {
    hsv = toHSV(value, hsv.h);
    change(value);
  }
  function button(label: string, icon?: string, color?: string) {
    const b = document.createElement("button");
    b.type = "button";
    b.ariaLabel = label;
    b.dataset.tooltip = label;
    if (icon) {
      const image = new Image();
      image.src = icon;
      image.alt = "";
      b.append(image);
    }
    if (color) {
      b.value = color;
      b.dataset.color = color;
      b.style.backgroundColor = color;
      b.onclick = () => choose(color);
    }
    return b;
  }
  const shiny = find<HTMLButtonElement>(".palette-shiny");
  shiny.querySelector("img")!.src = charm;
  shiny.onclick = () => {
    if (!selection) return;
    const details = { ...selection.details };
    if (details.shiny) delete details.shiny;
    else details.shiny = "1";
    void showSprite({ ...selection, details }, slot);
  };
  async function showSprite(source: Source, index = -1) {
    const task = ++ticket;
    selection = source;
    slot = index;
    search.value = source.species;
    const alternate = artFor(source.species, {
      ...source.details,
      shiny: source.details?.shiny ? undefined : "1",
    }).icon;
    const icon = artFor(source.species, source.details).icon;
    shiny.hidden = alternate === icon;
    shiny.ariaPressed = String(!!source.details?.shiny);
    Array.from(team.children).forEach((b, i) => (b.ariaPressed = String(i === index)));
    shades.replaceChildren();
    const colors = await spritePalette(source.species, source.details).catch(() => []);
    if (task !== ticket) return;
    for (const color of colors) {
      const b = button(color.toUpperCase(), undefined, color);
      b.ariaPressed = String(color === well.value);
      shades.append(b);
    }
  }
  const list = autocomplete(
    search,
    () => species,
    false,
    () => {
      void showSprite({ species: search.value });
      search.blur();
    },
  );
  search.onfocus = () => search.select();
  search.onblur = () => {
    search.value = selection?.species ?? "";
  };
  function showParty() {
    const run = current();
    const party: Source[] = partyMembers(run.members);
    if (!party.length)
      for (const name of ["Seedot", "Pikachu", "Bulbasaur", "Charmander", "Squirtle", "Eevee"])
        party.push({ species: name });
    if (owner !== run.id) {
      owner = run.id;
      slot = 0;
    }
    team.replaceChildren(
      ...party.map((m, i) => {
        const b = button(m.species, artFor(m.species, m.details).icon);
        b.onclick = () => void showSprite(m, i);
        return b;
      }),
    );
    if (slot === -1 && selection) void showSprite(selection);
    else void showSprite(party[slot] ?? party[0], party[slot] ? slot : 0);
  }
  for (const [name, color] of Object.entries(typeColors))
    pages[1].append(button(name, fieldSprite("teraType", name), color));
  for (const game of Object.values(games))
    pages[2].append(button(game.name, mascots[game.sprite], game.color));
  function tab(index: number) {
    tabs.forEach((b, i) => (b.ariaPressed = String(index === i)));
    pages.forEach((page, i) => (page.hidden = index !== i));
  }
  tabs.forEach((b, i) => (b.onclick = () => tab(i)));
  tab(0);
  function point(event: PointerEvent) {
    const r = plane.getBoundingClientRect();
    hsv.s = clamp((event.clientX - r.left) / r.width);
    hsv.v = clamp(1 - (event.clientY - r.top) / r.height);
    change();
  }
  plane.onpointerdown = (e) => {
    if (e.button !== 0) return;
    plane.setPointerCapture(e.pointerId);
    point(e);
  };
  plane.onpointermove = (e) => {
    if (plane.hasPointerCapture(e.pointerId)) point(e);
  };
  hue.oninput = () => {
    hsv.h = hue.valueAsNumber;
    change();
  };
  sat.oninput = () => {
    hsv.s = sat.valueAsNumber / 100;
    change();
  };
  val.oninput = () => {
    hsv.v = val.valueAsNumber / 100;
    change();
  };
  hex.onfocus = () => hex.select();
  hex.oninput = () => {
    const raw = hex.value.trim().replace(/^#/, "");
    if (/^[0-9a-f]{6}$/i.test(raw)) choose("#" + raw.toLowerCase());
  };
  hex.onblur = () => {
    const raw = hex.value.trim().replace(/^#/, "");
    if (/^[0-9a-f]{3}$/i.test(raw)) choose("#" + raw.toLowerCase().replace(/./g, "$&$&"));
    hex.value = well.value.toUpperCase();
  };
  const finish = () => {
    hex.blur();
    pop.hidePopover();
    well.focus({ preventScroll: true });
  };
  hex.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      finish();
    }
  };
  find(".palette-done").onclick = finish;
  find(".palette-reset").onclick = () => choose(original);
  const sampler = (window as Window & { EyeDropper?: Sampler }).EyeDropper;
  if (sampler) {
    const sample = find(".palette-sample");
    sample.hidden = false;
    sample.onclick = async () => {
      const target = well;
      try {
        const { sRGBHex } = await new sampler().open();
        if (target === well && pop.matches(":popover-open")) choose(sRGBHex.toLowerCase());
      } catch {
        /* The user can cancel sampling. */
      }
    };
  }
  function position() {
    if (!pop.matches(":popover-open")) return;
    const r = well.getBoundingClientRect();
    if (!r.width || !r.height) return pop.hidePopover();
    const viewport = window.visualViewport;
    const top = viewport?.offsetTop ?? 0,
      left = viewport?.offsetLeft ?? 0;
    const height = viewport?.height ?? innerHeight,
      width = viewport?.width ?? innerWidth;
    const w = pop.offsetWidth,
      h = pop.offsetHeight;
    const above = r.top - top,
      below = top + height - r.bottom;
    // Keep the result visible. On wide screens put the palette beside Stream.
    const bounds = panel.getBoundingClientRect();
    const beside = dialog && bounds.left - left >= w;
    const x = beside ? bounds.left - w - 8 : dialog ? r.left : Math.min(r.left, bounds.right - w);
    const y = beside
      ? r.bottom - h
      : below < h + 12 && above > below
        ? r.top - h - 6
        : r.bottom + 6;
    pop.style.top = Math.max(top + 8, Math.min(y, top + height - h - 8)) + "px";
    pop.style.left = Math.max(left + 8, Math.min(x, left + width - w - 8)) + "px";
  }
  let tracking: AbortController;
  pop.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !e.defaultPrevented) {
      e.preventDefault();
      finish();
    }
  });
  pop.onbeforetoggle = (event) => {
    if ((event as ToggleEvent).newState === "closed") {
      tracking?.abort();
      list.close();
      well.dispatchEvent(new Event("change", { bubbles: true }));
      well.ariaExpanded = "false";
    }
  };
  for (const b of panel.querySelectorAll<HTMLButtonElement>(".color-well")) {
    const update = () => {
      b.style.setProperty("--swatch", b.value);
      if (well === b && pop.matches(":popover-open") && fromHSV(hsv) !== b.value) {
        hsv = toHSV(b.value);
        paint(b.value);
      }
    };
    new MutationObserver(update).observe(b, { attributes: true, attributeFilter: ["value"] });
    b.setAttribute("aria-haspopup", "dialog");
    b.ariaExpanded = "false";
    b.onclick = () => {
      if (pop.matches(":popover-open")) {
        pop.hidePopover();
        if (well === b) return;
      }
      well = b;
      original = b.value.toLowerCase();
      hsv = toHSV(original);
      pop.ariaLabel = b.textContent + " color";
      pop.style.setProperty("--original", original);
      showParty();
      paint(original);
      b.ariaExpanded = "true";
      pop.showPopover({ source: b });
      position();
      tracking = new AbortController();
      const { signal } = tracking;
      window.addEventListener("resize", position, { signal });
      document.addEventListener("scroll", position, { signal, capture: true });
      window.visualViewport?.addEventListener("resize", position, { signal });
      window.visualViewport?.addEventListener("scroll", position, { signal });
      if (b.matches(":focus-visible"))
        find<HTMLButtonElement>('.palette-tabs [aria-pressed="true"]').focus({
          preventScroll: true,
        });
    };
  }
  dialog?.addEventListener("close", () => pop.hidePopover());
}
