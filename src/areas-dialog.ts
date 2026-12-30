import { artFor } from "./appearance.ts";
import { mapOf, mapsFor } from "./area-map.ts";
import { drawMap } from "./area-map-view.ts";
import { areaCounts, areasFor, maxArea, withArea, type Area } from "./areas.ts";
import { isGuided, journeyFor } from "./journey.ts";
import { encounterName, sprite, text } from "./red/icons.ts";
import { encounterMethod, tradeLabel } from "./trades.ts";
import type { Run } from "./run.ts";
import type { Client } from "./sync.ts";
import { validTrainerField } from "./trainer.ts";
import { searchKey } from "./utils/pokemon.ts";
import "./areas.css";

const names = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const states = { caught: "Caught", missed: "Missed", open: "Open" };

export function areasDialog(client: () => Client, select: (id: string) => void, visit: (step: string) => void) {
  const dialog = document.querySelector<HTMLDialogElement>("#areas")!;
  const get = <T extends HTMLElement>(selector: string) => dialog.querySelector<T>(selector)!;
  const summary = get("#areas-summary");
  const meter = get("#areas-meter");
  const list = get("#areas-list");
  const show = get<HTMLSelectElement>("#areas-show");
  const order = get<HTMLSelectElement>("#areas-order");
  const gifts = get<HTMLInputElement>("#areas-gifts");
  const form = get<HTMLFormElement>("form");
  const input = form.querySelector("input")!;
  const error = get("#areas-error");
  input.maxLength = maxArea;
  let run: Run;
  // The list or the map, remembered on this device.
  const viewKey = "nuzlocke:areas-view";
  const views = get("#areas-view");
  const mapPane = get("#areas-map");
  const canvas = get("#map-canvas");
  const detail = get("#map-area");
  let view = "list";
  try {
    if (localStorage.getItem(viewKey) === "map") view = "map";
  } catch {
    // Private windows may refuse storage. The list is fine.
  }
  let region = "";
  let selected: string | undefined;

  function save(key: "areas" | "hiddenAreas", name: string, on: boolean) {
    const value = withArea(run, key, name, on);
    if (!validTrainerField(key, value)) {
      error.textContent = "That’s more text than this list can hold.";
      return false;
    }
    error.textContent = "";
    return client().change({ action: "trainer", id: crypto.randomUUID(), runId: run.id, key, value, base: run.trainerVersions?.[key] ?? "" });
  }
  function button(label: string, action: () => void, name: string) {
    const node = document.createElement("button");
    node.type = "button";
    node.textContent = label;
    node.ariaLabel = `${label} ${name}`;
    node.onclick = action;
    return node;
  }
  function goTo(id: string) {
    const member = run.members.find((m) => m.id === id)!;
    const pick = button("", () => {
      dialog.close();
      select(id);
    }, member.name);
    pick.ariaLabel = "Go to " + member.name;
    pick.dataset.tooltip = member.name;
    const icon = new Image();
    icon.src = artFor(member.species, member.details).icon;
    icon.alt = "";
    pick.append(icon);
    return pick;
  }
  function toggle(area: Area) {
    if (area.hidden) return button("Show", () => save("hiddenAreas", area.name, false), area.name);
    if (area.custom) return button("Remove", () => save("areas", area.name, false), area.name);
    return button("Hide", () => save("hiddenAreas", area.name, true), area.name);
  }
  function row(area: Area) {
    const line = document.createElement("li");
    line.dataset.state = area.state;
    const name = document.createElement("span");
    name.textContent = area.name;
    const state = document.createElement("small");
    state.textContent = states[area.state];
    line.append(name, ...area.members.slice(0, 3).map(goTo));
    if (area.members.length > 3) state.prepend(`+${area.members.length - 3} · `);
    line.append(state, toggle(area));
    return line;
  }
  function paintDetail(area: Area | undefined) {
    if (!area) {
      detail.replaceChildren(text("p", "Choose a place to see what lives there."));
      return;
    }
    const title = text("h3", area.name);
    const state = text("small", states[area.state]);
    state.dataset.state = area.state;
    const actions = document.createElement("div");
    actions.className = "area-actions";
    const guided = isGuided(run);
    const { known, encounters, rates, trades } = journeyFor(run.game);
    if (guided && !area.custom && known.has(area.name)) {
      const open = button("Open in timeline", () => {
        dialog.close();
        visit(area.name);
      }, area.name);
      actions.append(open);
    }
    actions.append(toggle(area));
    const met = document.createElement("div");
    met.className = "area-met";
    met.append(...area.members.map(goTo));
    detail.replaceChildren(title, state, met, actions);
    if (!guided || area.custom) return;
    for (const [method, species] of Object.entries(encounters[area.name] ?? {})) {
      const { label, offers, note } = encounterMethod(method, trades[area.name]);
      detail.append(text("h4", label));
      if (note) detail.append(text("small", note));
      const list = document.createElement("ul");
      list.append(
        ...Object.entries(species).map(([name, levels]) => {
          const [low, high] = [levels[0], levels.at(-1)!];
          const item = document.createElement("li");
          // Some gifts and trades have no recorded level.
          const range = levels.length > 60 ? "Any level" : "Lv. " + (low === high ? low : `${low}–${high}`);
          const icon = sprite(name);
          // Box sprites have wide margins to crop. Full artwork has to shrink instead.
          icon.onload = () => icon.classList.toggle("large", icon.naturalHeight > 60);
          const trade = offers?.[name];
          const rate = rates?.[area.name]?.[method]?.[name];
          item.append(icon, encounterName(name, trade && tradeLabel(trade)), text("small", rate ? rate + "% · " + range : range));
          return item;
        }),
      );
      detail.append(list);
    }
  }
  function paintMap(rows: Area[]) {
    const maps = mapsFor(run.game);
    const map = maps.find((m) => m.id === region) ?? maps[0];
    region = map.id;
    const area = rows.find((a) => a.name === selected);
    const choose = (next: Area) => {
      selected = next.name;
      paint();
      detail.scrollTop = 0;
    };
    get("#map-tabs").hidden = maps.length < 2;
    get("#map-tabs").replaceChildren(
      ...maps.map((m) => {
        const tab = text("button", m.name) as HTMLButtonElement;
        tab.type = "button";
        tab.ariaPressed = String(m === map);
        tab.onclick = () => {
          region = m.id;
          selected = undefined;
          paint();
          get("#map-tabs [aria-pressed=true]").focus();
        };
        return tab;
      }),
    );
    const focused = canvas.contains(document.activeElement);
    canvas.replaceChildren(drawMap(map, run, rows, area?.name, choose));
    if (focused) canvas.querySelector<SVGElement>("[tabindex='0']")?.focus({ preventScroll: true });
    // Roaming Pokémon, trades and the player's own areas have no fixed spot.
    const rest = rows.filter((a) => !mapOf(run.game, a.name));
    get("#map-rest").replaceChildren(
      ...(rest.length ? [text("h4", "Not on the map")] : []),
      ...rest.map((a) => {
        const pick = button(a.name, () => choose(a), "");
        pick.ariaLabel = `${a.name} · ${states[a.state]}`;
        pick.ariaPressed = String(a === area);
        pick.dataset.state = a.state;
        return pick;
      }),
    );
    paintDetail(area);
  }
  function paint() {
    const all = areasFor(run, { gifts: !gifts.checked }).filter((a) => !gifts.checked || !a.gift);
    const { total, caught, missed, open } = areaCounts(all);
    summary.textContent = `${caught} caught · ${missed} missed · ${open} open`;
    meter.style.setProperty("--caught", (total ? (caught / total) * 100 : 0) + "%");
    meter.style.setProperty("--missed", (total ? (missed / total) * 100 : 0) + "%");
    const hidden = all.filter((a) => a.hidden).length;
    show.options[3].text = `Hidden (${hidden})`;
    const rows = all.filter((a) => (show.value === "hidden" ? a.hidden : !a.hidden && (show.value === "all" || (show.value === "open") === (a.state === "open"))));
    if (order.value === "name") rows.sort((a, b) => names.compare(a.name, b.name));
    const mapped = mapsFor(run.game).length > 0;
    const onMap = mapped && view === "map";
    views.hidden = !mapped;
    for (const node of views.querySelectorAll("button")) node.ariaPressed = String(node.value === (onMap ? "map" : "list"));
    dialog.dataset.view = onMap ? "map" : "list";
    list.hidden = onMap;
    mapPane.hidden = !onMap;
    order.hidden = onMap;
    if (onMap) return paintMap(rows);
    const focus = document.activeElement?.ariaLabel;
    list.replaceChildren(...rows.map(row));
    if (!rows.length) list.textContent = show.value === "hidden" ? "You haven’t hidden any areas." : "No areas here.";
    // Hiding a row takes its button away, so keep the keyboard in the list.
    if (focus && list.contains(document.activeElement) === false && /^(Hide|Show|Remove) /.test(focus)) list.focus();
  }
  for (const node of views.querySelectorAll("button"))
    node.onclick = () => {
      view = node.value;
      paint();
      try {
        localStorage.setItem(viewKey, view);
      } catch {
        // The choice still lasts until reload.
      }
    };
  show.onchange = order.onchange = gifts.onchange = paint;
  input.oninput = () => (error.textContent = "");
  form.onsubmit = (event) => {
    event.preventDefault();
    const name = input.value.trim();
    if (!name) return;
    const same = areasFor(run).find((a) => searchKey(a.name) === searchKey(name));
    if (same) {
      error.textContent = same.hidden ? `${same.name} is hidden. Find it under Hidden.` : `${same.name} is already here.`;
      return;
    }
    if (!/[\p{L}\p{N}]/u.test(name)) error.textContent = "Use a name with letters or numbers.";
    else if (save("areas", name, true)) input.value = "";
  };
  get<HTMLButtonElement>(".close").onclick = () => dialog.close();
  document.querySelector<HTMLButtonElement>("#open-areas")!.onclick = () => {
    if (run.deleted) return;
    paint();
    dialog.showModal();
  };
  return (next: Run) => {
    const changed = run !== next;
    if (run && run.id !== next.id) {
      selected = undefined;
      if (dialog.open) dialog.close();
    }
    run = next;
    if (changed && dialog.open) paint();
  };
}
