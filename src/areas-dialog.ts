import { artFor } from "./appearance.ts";
import { areaCounts, areasFor, maxArea, withArea, type Area } from "./areas.ts";
import type { Run } from "./run.ts";
import type { Client } from "./sync.ts";
import { validTrainerField } from "./trainer.ts";
import { searchKey } from "./utils/pokemon.ts";
import "./areas.css";

const names = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const states = { caught: "Caught", missed: "Missed", open: "Open" };

export function areasDialog(client: () => Client, select: (id: string) => void) {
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
  function row(area: Area) {
    const line = document.createElement("li");
    line.dataset.state = area.state;
    const name = document.createElement("span");
    name.textContent = area.name;
    const state = document.createElement("small");
    state.textContent = states[area.state];
    line.append(name);
    for (const id of area.members.slice(0, 3)) {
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
      line.append(pick);
    }
    if (area.members.length > 3) state.prepend(`+${area.members.length - 3} · `);
    line.append(state);
    if (area.hidden) line.append(button("Show", () => save("hiddenAreas", area.name, false), area.name));
    else if (area.custom) line.append(button("Remove", () => save("areas", area.name, false), area.name));
    else line.append(button("Hide", () => save("hiddenAreas", area.name, true), area.name));
    return line;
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
    const focus = document.activeElement?.ariaLabel;
    list.replaceChildren(...rows.map(row));
    if (!rows.length) list.textContent = show.value === "hidden" ? "You haven’t hidden any areas." : "No areas here.";
    // Hiding a row takes its button away, so keep the keyboard in the list.
    if (focus && list.contains(document.activeElement) === false && /^(Hide|Show|Remove) /.test(focus)) list.focus();
  }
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
    if (run && run.id !== next.id && dialog.open) dialog.close();
    run = next;
    if (changed && dialog.open) paint();
  };
}
