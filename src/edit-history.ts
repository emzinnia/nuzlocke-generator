import type { Client, View } from "./sync.ts";
import type { Change } from "./library.ts";
import { flip, inverse, reversed, type Patch } from "./reverse.ts";
import type { Run } from "./run.ts";
import { trainerFields } from "./trainer.ts";
import { labels, isDetail } from "./profile.ts";

type Shared = { ref: string; patch: Patch };
type Local = {
  undo: () => void | boolean;
  redo: () => void | boolean;
  group?: object;
  available?: (dir: Direction) => boolean;
};
type Item = { label: string } & (Shared | Local);
type Stacks = { undo: Item[]; redo: Item[] };
type Direction = keyof Stacks;
export type LocalEdit = (id: string, label: string, entry: Local) => void;

function describe(edit: Change) {
  if (!("action" in edit))
    return isDetail(edit.field)
      ? labels[edit.field]
      : {
          slot: "move Pokémon",
          cause: "cause of death",
          species: "species",
          level: "level",
          name: "nickname",
        }[edit.field];
  switch (edit.action) {
    case "log":
      return edit.entry.step;
    case "box":
      return edit.assign ? "create box and move" : edit.boxId ? "edit box" : "add box";
    case "remove":
      return "member" in edit ? "delete Pokémon" : "delete box";
    case "order":
      if ("deathId" in edit) return "move a death in the timeline";
      return "member" in edit ? "reorder Pokémon" : "reorder boxes";
    case "partySize":
      return "change party size";
    case "removeMany":
      return edit.boxId ? "clear box" : "delete " + edit.members.length + " Pokémon";
    case "update":
      if (edit.speciesEdit) return "species";
      return edit.bulk !== undefined ? "edit " + edit.members!.length + " Pokémon" : "update from a save";
    case "duplicate":
      return "copy Pokémon";
    case "add":
      return "add " + edit.species;
    case "trainer":
      return trainerFields[edit.key][0];
    case "game":
      return "game version";
    case "create":
      return "create run";
    case "delete":
      return "delete run";
    case "restore":
      return "restore run";
    case "rename":
      return "rename run";
    default:
      return edit.action;
  }
}

export function editHistory(client: () => Client) {
  const stacks = new Map<string, Stacks>();
  const undo = document.querySelector<HTMLButtonElement>("#undo")!;
  const redo = document.querySelector<HTMLButtonElement>("#redo")!;
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  let view: View | undefined;
  function get(id: string) {
    let s = stacks.get(id);
    if (!s) {
      s = { undo: [], redo: [] };
      stacks.set(id, s);
    }
    return s;
  }
  // Never replace someone else's newer value, or resurrect a deleted target.
  function available(dir: Direction) {
    if (!view || view.conflict || view.status === "Save failed") return;
    const { run } = view;
    return get(run.id)[dir].findLast((item, index, list) => {
      if (!("patch" in item)) return !run.deleted && (item.available?.(dir) ?? true);
      // Skipping a superseded edit must never unexpectedly trash an entire run.
      if (index !== list.length - 1 && item.patch.parts.some((p) => p.key === "deleted"))
        return false;
      return !!reversed(run, item.patch);
    });
  }
  function show(next?: View) {
    if (next) view = next;
    for (const dir of ["undo", "redo"] as const) {
      const button = dir === "undo" ? undo : redo;
      const item = available(dir);
      const key = (mac ? "⌘" : "Ctrl+") + (dir === "redo" ? (mac ? "⇧" : "Shift+") : "") + "Z";
      button.disabled = !item;
      const tooltip = button.ariaLabel + (item ? " " + item.label : "") + " · " + key;
      if (button.dataset.tooltip !== tooltip) button.dataset.tooltip = tooltip;
    }
  }
  function push(id: string, item: Item) {
    const state = get(id);
    const last = state.undo.at(-1);
    if ("group" in item && item.group && last && "group" in last && last.group === item.group)
      last.redo = item.redo;
    else state.undo.push(item);
    if (state.undo.length > 100) state.undo.shift();
    state.redo.length = 0;
    show();
  }
  const local: LocalEdit = (id, label, entry) => push(id, { label, ...entry });
  function record(before: Run | undefined, after: Run, edit: Change, confirmed = false) {
    // The Style panel keeps its own undo steps, one per gesture. See themes/panel.ts.
    if ("action" in edit && (edit.action === "reverse" || edit.action === "style")) return;
    // Reconcile optimistic history after a conflict resolution or a concurrent
    // catch claiming the last party slot. Receipts never add new history.
    if (confirmed) {
      const entry = stacks
        .get(after.id)
        ?.undo.find((item) => "ref" in item && item.ref === edit.id);
      if (entry && "patch" in entry) entry.patch = inverse(before, after, edit);
      return;
    }
    const patch = inverse(before, after, edit);
    if (patch.parts.length) push(after.id, { label: describe(edit), ref: edit.id, patch });
  }
  function step(dir: Direction) {
    const item = available(dir);
    if (!view || !item) return;
    const runId = view.run.id;
    const state = get(runId);
    const from = state[dir],
      to = state[dir === "undo" ? "redo" : "undo"];
    if ("patch" in item) {
      const id = crypto.randomUUID();
      if (!client().change({ action: "reverse", runId, id, ref: item.ref, patch: item.patch }))
        return;
      to.push({ label: item.label, ref: id, patch: flip(item.patch) });
    } else {
      if (item[dir]() === false) return;
      to.push(item);
    }
    from.splice(from.indexOf(item));
    show();
  }
  undo.onclick = () => step("undo");
  redo.onclick = () => step("redo");
  document.addEventListener("keydown", (e) => {
    if (
      e.defaultPrevented ||
      e.isComposing ||
      e.altKey ||
      !(e.ctrlKey || e.metaKey) ||
      document.querySelector("dialog[open]")
    )
      return;
    const key = e.key.toLowerCase();
    if (key !== "z" && key !== "y") return;
    const el = e.target;
    if (
      el instanceof HTMLElement &&
      (el.isContentEditable ||
        (el instanceof HTMLTextAreaElement && (el.id !== "new-rule" || el.value)) ||
        (el instanceof HTMLInputElement &&
          !["checkbox", "radio", "range", "color", "button"].includes(el.type) &&
          (el.id !== "move-input" || el.value)))
    )
      return;
    e.preventDefault();
    step(key === "y" || e.shiftKey ? "redo" : "undo");
  });
  return { local, show, record, step, available };
}
