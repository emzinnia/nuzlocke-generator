import { artFor } from "./appearance.ts";
import { choicesFor, flag, heading, type Column, type Draft } from "./bulk-sheet.ts";
import { isDetail, multiline } from "./profile.ts";
import type { Member } from "./run.ts";
import { sheetFields, type SheetSort } from "./spreadsheet.ts";
import { memberLabel } from "./utils/pokemon.ts";

const pageSize = 50;
type Cell = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
type State = {
  draft: Draft;
  members: Member[];
  columns: Column[];
  selected: Set<string>;
  sort: SheetSort | null;
};

// Page only the controls. Selection, paste and Enter navigation operate on the
// full filtered list, including when the list is larger than the visible page.
export function bulkGrid(dialog: HTMLDialogElement, changed: () => void, message: (text: string, error?: boolean) => void, sortBy: (key: SheetSort["by"]) => void) {
  const grid = dialog.querySelector<HTMLElement>("#bulk-grid")!;
  const head = grid.querySelector("tr")!;
  const body = grid.querySelector("tbody")!;
  const empty = grid.querySelector<HTMLElement>("#bulk-empty")!;
  const prev = dialog.querySelector<HTMLButtonElement>("#bulk-prev")!;
  const next = dialog.querySelector<HTMLButtonElement>("#bulk-next")!;
  const range = dialog.querySelector("#bulk-range")!;
  const all = document.createElement("input");
  all.type = "checkbox";
  grid.onscroll = () => grid.classList.toggle("sideways", grid.scrollLeft > 48);
  let start = 0, anchor = -1;
  let state: State;
  function check(m: Member, value: boolean) {
    if (value) state.selected.add(m.id);
    else state.selected.delete(m.id);
  }
  function selection() {
    const { members, selected } = state;
    const count = members.reduce((n, m) => n + Number(selected.has(m.id)), 0);
    all.checked = !!count && count === members.length;
    all.indeterminate = !!count && !all.checked;
    all.disabled = !members.length;
    all.ariaLabel = "Select all " + members.length + " matching Pokémon";
    for (const tr of body.rows) {
      const checked = selected.has(tr.dataset.id!);
      tr.classList.toggle("picked", checked);
      tr.querySelector("input")!.checked = checked;
    }
    return selected.size - count;
  }
  all.onchange = () => {
    for (const m of state.members) check(m, all.checked);
    anchor = -1;
    changed();
  };
  function focus(index: number, key: Column) {
    if (!state.members[index]) return;
    const page = Math.floor(index / pageSize) * pageSize;
    if (start !== page) render(page);
    const cell = body.rows[index - start].querySelector<Cell>(`[data-key="${key}"]`)!;
    cell.focus();
    cell.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (cell instanceof HTMLInputElement && cell.type === "text") cell.select();
  }
  function editor(m: Member, key: Column, index: number) {
    const { draft, columns, members } = state;
    const value = draft.read(m, key);
    let el: Cell;
    if (flag(key)) {
      el = document.createElement("input");
      el.type = "checkbox";
      el.checked = !!value;
    } else if (key === "slot" || key === "gender") {
      el = document.createElement("select");
      for (const [id, name] of choicesFor(draft.run, key)!) el.add(new Option(name, id));
      if (![...el.options].some((o) => o.value === value)) el.add(new Option(value, value));
      el.value = value;
    } else {
      el = document.createElement(isDetail(key) && multiline(key) ? "textarea" : "input");
      el.value = value;
      if (el instanceof HTMLInputElement) el.size = 1;
      el.autocomplete = "off";
      if (key === "level" || key === "metLevel" || key === "friendship" || / (IV|EV|Stat)$/.test(key))
        el.inputMode = "numeric";
    }
    el.dataset.key = key;
    el.ariaLabel = heading(key) + " · " + m.name;
    el.classList.toggle("edited", !!draft.changes.get(m.id)?.has(key));
    el.oninput = () => {
      const text = el instanceof HTMLInputElement && el.type === "checkbox" ? (el.checked ? "1" : "") : el.value;
      draft.write(m, key, text);
      if (key === "species") {
        const gender = el.closest("tr")?.querySelector<HTMLSelectElement>('[data-key="gender"]');
        if (gender) {
          gender.value = draft.read(m, "gender");
          gender.classList.toggle("edited", !!draft.changes.get(m.id)?.has("gender"));
        }
      }
      el.classList.toggle("edited", !!draft.changes.get(m.id)?.has(key));
      changed();
    };
    el.onkeydown = (event) => {
      if (event.isComposing || event.altKey || event.metaKey || event.ctrlKey ||
          el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) return;
      if (event.key === "Enter" || event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        focus(index + (event.key === "ArrowUp" || event.key === "Enter" && event.shiftKey ? -1 : 1), key);
      }
    };
    el.onpaste = (event) => {
      const text = event.clipboardData?.getData("text/plain");
      if (!text || !/[\t\r\n]/.test(text) || el instanceof HTMLTextAreaElement && !text.includes("\t")) return;
      event.preventDefault();
      try {
        const count = draft.paste(members, columns, index, columns.indexOf(key), text);
        render(start);
        focus(index, key);
        changed();
        message(count + " cells pasted. Review before saving.", false);
      } catch (error) {
        message((error as Error).message);
      }
    };
    return el;
  }
  function row(m: Member, index: number) {
    const tr = document.createElement("tr");
    tr.dataset.id = m.id;
    const lead = tr.insertCell();
    const label = document.createElement("label");
    const tick = document.createElement("input");
    tick.type = "checkbox";
    tick.ariaLabel = "Select " + memberLabel(m);
    tick.onclick = (event) => {
      const from = event.shiftKey && anchor >= 0 ? anchor : index;
      for (let i = Math.min(index, from); i <= Math.max(index, from); i++) check(state.members[i], tick.checked);
      anchor = index;
      changed();
    };
    const icon = new Image();
    icon.src = artFor(m.species, m.details).icon;
    icon.alt = "";
    icon.title = memberLabel(m);
    const short = document.createElement("span");
    short.ariaHidden = "true";
    short.textContent = m.name;
    label.append(tick, icon, short);
    lead.append(label);
    for (const key of state.columns) {
      const td = tr.insertCell();
      td.dataset.column = key;
      td.append(editor(m, key, index));
    }
    return tr;
  }
  function render(offset = 0) {
    start = offset;
    const { members, columns, sort } = state;
    head.replaceChildren();
    const corner = document.createElement("th");
    const select = document.createElement("label");
    select.append(all, "All");
    corner.append(select);
    head.append(corner);
    for (const key of columns) {
      const th = document.createElement("th");
      th.scope = "col";
      th.dataset.column = key;
      if (flag(key)) th.className = "flag";
      const sortable = sheetFields.find((field) => field === key);
      if (sortable) {
        const button = document.createElement("button");
        const direction = sort?.by === key ? sort.direction : "";
        th.ariaSort = direction === "asc" ? "ascending" : direction === "desc" ? "descending" : "none";
        button.textContent = heading(key) + (direction === "asc" ? " ↑" : direction ? " ↓" : "");
        button.ariaLabel = "Sort by " + heading(key);
        button.onclick = () => sortBy(sortable);
        th.append(button);
      } else th.textContent = heading(key);
      head.append(th);
    }
    const end = Math.min(members.length, start + pageSize);
    body.replaceChildren(...members.slice(start, end).map((m, i) => row(m, start + i)));
    prev.hidden = next.hidden = members.length <= pageSize;
    prev.disabled = start === 0;
    next.disabled = end >= members.length;
    empty.hidden = !!members.length;
    range.textContent = (next.hidden ? "" : (start + 1) + "–" + end + " of ") + members.length + " Pokémon";
    grid.scrollTop = 0;
    selection();
  }
  prev.onclick = () => render(start - pageSize);
  next.onclick = () => render(start + pageSize);
  return {
    show(next: State) {
      state = next;
      anchor = -1;
      grid.scrollLeft = 0;
      render();
    },
    refresh() { render(start); },
    focus, selection,
  };
}
