import { command } from "./api.ts";
import { isHiddenStat, showHiddenStats, statsVisibility } from "./hidden-stats.ts";
import { artFor } from "./appearance.ts";
import { choicesFor, Draft, groupsFor, heading, savedValue, type Column } from "./bulk-sheet.ts";
import { bulkGrid } from "./bulk-grid.ts";
import { conflicts, type Change } from "./library.ts";
import { moveSuggestions, pokemonChoices } from "./pokemon-suggestions.ts";
import { memberById } from "./positions.ts";
import { locationOf, type Run, type Member } from "./run.ts";
import { maxQuery, searchRoster } from "./search.ts";
import { sheetGroups, type SheetSort } from "./spreadsheet.ts";
import type { Client } from "./sync.ts";
import type { Values } from "./update.ts";
import { autocomplete } from "./ui/autocomplete.ts";
import { memberLabel } from "./utils/pokemon.ts";
import "./bulk-dialog.css";

export function bulkDialog(client: () => Client, picker: HTMLElement, sheet: { active: SheetSort | null }) {
  const trigger = document.querySelector<HTMLButtonElement>("#bulk-edit")!;
  const dialog = document.querySelector<HTMLDialogElement>("#bulk-dialog")!;
  const find = <T extends HTMLElement = HTMLElement>(id: string) => dialog.querySelector<T>("#bulk-" + id)!;
  const button = (id: string) => find<HTMLButtonElement>(id);
  const select = (id: string) => find<HTMLSelectElement>(id);
  const title = find("title"), editor = find("editor"), review = find("review"), notice = find("message");
  const apply = button("apply"), remove = button("remove"), deselect = button("deselect");
  const save = button("save"), cancel = button("cancel"), summary = button("summary");
  const scope = select("location"), columns = select("columns"), field = select("field"), choice = select("choice");
  const value = find<HTMLInputElement>("value"), search = find<HTMLInputElement>("search");
  search.maxLength = maxQuery;
  let run: Run, draft: Draft, groups: ReturnType<typeof groupsFor>, matches: Member[] = [];
  let sort: SheetSort | null = null;
  const selected = new Set<string>();
  let closing: (() => void) | undefined;
  let confirmation: (() => void) | undefined;
  let queryError = "";
  const grid = bulkGrid(dialog, changed, message, (by) => {
    sort = sort?.by !== by ? { by, direction: "asc" } : sort.direction === "asc" ? { by, direction: "desc" } : null;
    filter();
    dialog.querySelector<HTMLButtonElement>(`th[data-column="${by}"] button`)?.focus();
  });

  function message(text: string, error = true) {
    notice.classList.toggle("error", error);
    notice.textContent = text;
  }
  const key = () => field.value as Column;
  const input = () => choice.hidden ? value : choice;
  const group = () => groups[columns.selectedIndex];
  const groupColumns = () => [...new Set<Column>(["name", ...group().keys])];
  const selectedMembers = () => {
    const visible = matches.filter((m) => selected.has(m.id));
    if (visible.length === selected.size) return visible;
    const shown = new Set(visible.map((m) => m.id));
    return visible.concat([...selected].filter((id) => !shown.has(id)).map((id) => memberById(draft.run, id)!));
  };
  function controls() {
    const clear = input().value.trim() === "";
    const required = ["name", "species", "level", "slot"].includes(key());
    apply.disabled = !selected.size || (clear && required) || !!queryError;
    apply.textContent = clear && !required && choice.hidden ? "Clear field" : "Apply";
    remove.disabled = !selected.size || !!draft.changes.size || !!queryError;
    remove.title = draft.changes.size ? "Save or discard your cell edits first." : "Delete selected Pokémon";
  }
  function changed() {
    const hidden = grid.selection();
    find("count").textContent = selected.size + " selected" + (hidden ? " · " + hidden + " hidden" : "");
    deselect.hidden = !selected.size;
    const n = draft.changes.size;
    summary.hidden = !n;
    summary.textContent = "Review (" + n + ")";
    summary.ariaLabel = "Review changes to " + n + " Pokémon";
    save.disabled = !n;
    message(queryError);
    controls();
  }
  function filter() {
    const base = draft.run;
    queryError = "";
    try {
      const found = search.value.trim() ? new Set(searchRoster(base, search.value)) : undefined;
      const groups = sheetGroups(base, sort, found && ((m) => found.has(m.id)));
      matches = groups.filter((g) => !scope.value || scope.value === g.id).flatMap((g) => g.members);
    } catch (error) {
      matches = [];
      queryError = (error as Error).message;
    }
    search.ariaInvalid = String(!!queryError);
    grid.show({ draft, members: matches, selected, columns: groupColumns(), sort });
    changed();
  }
  function filler() {
    const options = choicesFor(draft.run, key());
    value.hidden = !!options;
    choice.hidden = !options;
    choice.replaceChildren(...(options ?? []).map(([id, name]) => new Option(name, id)));
    value.value = "";
    value.placeholder = key() === "level" ? "Level or +2" : heading(key());
    controls();
  }
  const suggestions = autocomplete(value, () => {
    const m = memberById(draft.run, selected.values().next().value ?? "") ?? matches[0];
    if (!m || ["level", "notes"].includes(key())) return [];
    return key().startsWith("move") ? moveSuggestions(draft.run, m) : pokemonChoices(key(), draft.run, m);
  }, false, controls, "New value");
  function fill() {
    if (apply.disabled) return;
    try {
      draft.fill(selectedMembers(), key(), input().value.trim());
      const index = groups.findIndex((g) => g.keys.includes(key()));
      if (!groupColumns().includes(key()) && index >= 0) {
        columns.selectedIndex = index;
        filter();
      } else {
        grid.refresh();
        changed();
      }
      const first = matches.findIndex((m) => selected.has(m.id));
      if (first >= 0) grid.focus(first, key());
    } catch (error) {
      message((error as Error).message);
    }
  }
  field.onchange = filler;
  choice.onchange = value.oninput = controls;
  value.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.defaultPrevented || event.isComposing || !value.value.trim()) return;
    event.preventDefault();
    suggestions.close();
    fill();
  });
  apply.onclick = fill;
  deselect.onclick = () => { selected.clear(); changed(); };
  search.oninput = scope.onchange = columns.onchange = filter;
  search.onkeydown = (event) => {
    if (event.key === "Escape" && search.value) {
      event.preventDefault();
      search.value = "";
      filter();
    }
  };

  function start() {
    title.textContent = "Bulk edit";
    editor.hidden = false;
    review.hidden = true;
    delete dialog.dataset.review;
    confirmation = undefined;
    cancel.textContent = "Cancel";
    save.textContent = "Save changes";
    save.className = "primary";
    changed();
  }
  function ask(question: string, text: string, members: Member[], accept: string, act: () => void, changes?: Map<string, Values>) {
    title.textContent = question;
    dialog.dataset.review = "";
    confirmation = act;
    review.querySelector("p")!.textContent = text;
    review.querySelector("ul")!.replaceChildren(...members.map((m) => {
      const item = document.createElement("li");
      const image = new Image();
      image.src = artFor(m.species, m.details).icon;
      image.alt = "";
      image.loading = "lazy";
      const detail = document.createElement("div");
      detail.append(memberLabel(m));
      if (changes) {
        for (const [key, raw] of Object.entries(changes.get(m.id)!) as [Column, string | number][]) {
          if (!showHiddenStats() && isHiddenStat(key)) continue;
          const value = key === "slot" && typeof raw === "number" ? "party" : String(raw);
          const show = (raw: string) => choicesFor(draft.run, key)?.find(([id]) => id === raw)?.[1] ?? (raw || "—");
          const line = document.createElement("small");
          line.textContent = heading(key) + " · " + show(savedValue(draft.run, m, key)) + " → " + show(value);
          detail.append(line);
        }
      }
      item.append(image, detail);
      return item;
    }));
    editor.hidden = summary.hidden = true;
    review.hidden = save.disabled = false;
    cancel.textContent = closing ? "Cancel" : "Back";
    save.textContent = accept;
    save.className = changes ? "primary" : "danger";
    message("");
    cancel.focus();
    review.scrollTop = 0;
  }
  function submit(edit: Change) {
    if (run.gameVersion !== draft.run.gameVersion || conflicts(run, edit))
      throw Error("The shared roster changed. Close and reopen Bulk edit to review the latest values.");
    if (!client().change(edit)) throw Error("Couldn’t save these changes. Check your connection and permissions.");
    dialog.close();
    closing?.();
  }
  function commit() {
    submit(command(draft.run, { action: "bulk", rows: draft.rows() }));
  }
  summary.onclick = () => {
    try {
      const edit = command(draft.run, { action: "bulk", rows: draft.rows() });
      if (!("action" in edit) || edit.action !== "update") return;
      const changes = new Map(edit.members!.map(({ id, values }) => [id, values]));
      const members = [...changes.keys()].map((id) => memberById(draft.run, id)!);
      ask("Review changes", "Save these edits together and undo them in one step.", members, "Save changes",
        () => submit(edit), changes);
    } catch (error) {
      message((error as Error).message);
    }
  };
  function confirmRemoval(members: Member[], boxId?: string) {
    const box = draft.run.boxes.find((b) => b.id === boxId);
    const count = members.length + " Pokémon";
    const action = box ? "Clear " + box.name + "?" : "Delete " + count + "?";
    const what = box ? "Remove all " + count + " from this run and keep the box." : "Remove these Pokémon from this run.";
    const input = box ? { boxId } : { members: members.map((m) => m.id) };
    ask(action, what + " Their catches and losses will also be removed. Undo restores them together.",
      members, box ? "Clear box" : "Delete " + count,
      () => submit(command(draft.run, { action: "removeMany", ...input })));
  }
  remove.onclick = () => confirmRemoval(selectedMembers());
  save.onclick = () => {
    try {
      (confirmation ?? commit)();
    } catch (error) {
      message((error as Error).message);
    }
  };
  function back() {
    if (closing) return dialog.close();
    if (confirmation) {
      start();
      (summary.hidden ? remove : summary).focus();
    } else if (draft.changes.size) {
      ask("Discard changes?", "You have unsaved edits to " + draft.changes.size + " Pokémon.", [],
        "Discard changes", () => dialog.close());
    } else dialog.close();
  }
  dialog.oncancel = (event) => {
    event.preventDefault();
    back();
  };
  cancel.onclick = dialog.querySelector<HTMLButtonElement>(".close")!.onclick = back;
  dialog.onkeydown = (event) => {
    if (!confirmation && (event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      save.click();
    }
  };
  function showColumns() {
    groups = groupsFor(draft.run, showHiddenStats());
    columns.replaceChildren(...groups.map((g) => new Option(g.name)));
    const seen = new Set<Column>();
    field.replaceChildren(...groups.map((g) => {
      const group = document.createElement("optgroup");
      group.label = g.name;
      for (const key of g.keys) {
        if (!seen.has(key)) group.append(new Option(key === "slot" ? "Move to" : heading(key), key));
        seen.add(key);
      }
      return group;
    }));
    field.value = "level";
    filler();
    filter();
  }
  statsVisibility.addEventListener("change", () => {
    if (!dialog.open || closing) return;
    showColumns();
    start();
  });
  function open(id?: string, key: Column = "name") {
    if (trigger.disabled || dialog.open) return;
    draft = new Draft(run);
    closing = undefined;
    sort = sheet.active;
    selected.clear();
    search.value = document.querySelector<HTMLInputElement>("#roster-search input")!.value;
    scope.replaceChildren(new Option("All locations", ""), new Option("Party", "party"),
      ...run.boxes.map((box) => new Option(box.name, box.id)));
    showColumns();
    start();
    dialog.showModal();
    if (id && !matches.some((m) => m.id === id)) {
      search.value = "";
      filter();
    }
    if (id) grid.focus(matches.findIndex((m) => m.id === id), key);
    else search.focus();
  }
  trigger.onclick = () => open();
  picker.addEventListener("dblclick", (event) => {
    const row = (event.target as Element).closest<HTMLElement>("button[data-member]");
    if (!row || !picker.classList.contains("sheet")) return;
    const species = row.querySelector("span")!.getBoundingClientRect();
    open(row.dataset.member, event.clientX < species.left ? "name" : event.clientX > species.right ? "level" : "species");
  });
  picker.addEventListener("keydown", (event) => {
    const row = (event.target as Element).closest<HTMLElement>("button[data-member]");
    if (!row || event.key !== "F2" || !picker.classList.contains("sheet")) return;
    event.preventDefault();
    open(row.dataset.member);
  });
  return {
    show(next: Run) {
      run = next;
      trigger.disabled = run.deleted || !run.members.length;
      if (dialog.open && (run.deleted || run.id !== draft.run.id)) dialog.close();
    },
    clear(id: string, done: () => void) {
      const members = run.members.filter((m) => locationOf(m) === id);
      if (!members.length || run.deleted || !run.boxes.some((box) => box.id === id)) return;
      draft = new Draft(run);
      closing = done;
      confirmRemoval(members, id);
      dialog.showModal();
      cancel.focus();
    },
  };
}
