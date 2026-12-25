import { ApiError } from "./api.ts";
import "./shortcuts.css";

// Single keys, as in the original generator. They stay on this device, and any can be changed or turned off.
export const actions = {
  previous: ["Previous Pokémon", "J"],
  next: ["Next Pokémon", "K"],
  earlier: ["Move Pokémon earlier", "Shift+J"],
  later: ["Move Pokémon later", "Shift+K"],
  up: ["Move to the box above", "U"],
  down: ["Move to the box below", "D"],
  add: ["Add a Pokémon", "N"],
  remove: ["Delete Pokémon (press twice)", "Backspace"],
  search: ["Search your Pokémon", "/"],
  types: ["Team types", "T"],
  sheet: ["Spreadsheet Mode", "M"],
  areas: ["Areas", "A"],
  timeline: ["Show or hide the timeline", "H"],
  sidebars: ["Show or hide both sidebars", "Shift+M"],
  image: ["Download the image", "Shift+D"],
  save: ["Save", "S"],
  import: ["Import save", "I"],
  export: ["Export save", "E"],
  create: ["New Nuzlocke", "Shift+N"],
  library: ["Nuzlockes", "L"],
  appearance: ["Light or dark", "Shift+L"],
  releases: ["Release notes", "Shift+V"],
  shortcuts: ["Keyboard shortcuts", "?"],
} as const;
export type Action = keyof typeof actions;
type Keys = Record<Action, string>;
const ids = Object.keys(actions) as Action[];
const usual = () => Object.fromEntries(ids.map((id) => [id, actions[id][1]])) as Keys;
const storageKey = "nuzlocke-shortcuts";
// Keys that already mean something wherever the keyboard is.
const reserved = ["Enter", "Tab", "Escape", " ", "Shift", "Control", "Alt", "Meta", "CapsLock", "Dead", "Process", "Unidentified"];

export function keyName(event: Pick<KeyboardEvent, "key" | "shiftKey">) {
  const { key, shiftKey } = event;
  if (reserved.includes(key) || /^Arrow/.test(key)) return "";
  // A letter is the same key with Caps Lock on.
  if (/^\p{L}$/u.test(key)) return (shiftKey ? "Shift+" : "") + key.toUpperCase();
  return key;
}
const validKey = (key: unknown): key is string =>
  typeof key === "string" && (key === "" || (key.length <= 24 && keyName({ key: key.replace(/^Shift\+/, ""), shiftKey: key.startsWith("Shift+") }) === key));

export function shortcuts(run: Record<Action, () => void>) {
  const dialog = document.querySelector<HTMLDialogElement>("#shortcuts")!;
  const list = dialog.querySelector("ul")!;
  const note = dialog.querySelector<HTMLElement>("[role=status]")!;
  const reset = dialog.querySelector<HTMLButtonElement>("#reset-shortcuts")!;
  let keys = read();
  let listening: Action | undefined;

  // Only changes are kept, so a shortcut added later still gets its key.
  function read() {
    const found = usual();
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? "{}");
      for (const id of ids) if (validKey(saved[id])) found[id] = saved[id];
    } catch {}
    return found;
  }
  function save(next: Keys) {
    keys = next;
    const changed = Object.fromEntries(ids.filter((id) => keys[id] !== actions[id][1]).map((id) => [id, keys[id]]));
    try {
      if (Object.keys(changed).length) localStorage.setItem(storageKey, JSON.stringify(changed));
      else localStorage.removeItem(storageKey);
    } catch {}
    if (dialog.open) paint();
  }
  // One key does one thing, so the action that had it goes without.
  function assign(id: Action, key: string) {
    const other = key ? ids.find((o) => o !== id && keys[o] === key) : undefined;
    save({ ...keys, [id]: key, ...(other && { [other]: "" }) });
    note.textContent = other ? `${actions[other][0]} no longer has a key.` : "";
  }

  function button(text: string, label: string, act: () => void) {
    const node = document.createElement("button");
    node.type = "button";
    node.textContent = text;
    node.ariaLabel = label;
    node.onclick = act;
    return node;
  }
  function paint() {
    const focused = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.action : undefined;
    list.replaceChildren(
      ...ids.map((id) => {
        const [name, first] = actions[id];
        const row = document.createElement("li");
        const text = document.createElement("span");
        text.textContent = name;
        const key = button(listening === id ? "Press a key…" : keys[id] || "Off", `${name}: ${keys[id] || "off"}. Change key`, () => {
          listening = listening === id ? undefined : id;
          note.textContent = listening ? "Press the new key. Escape cancels." : "";
          paint();
        });
        key.dataset.action = id;
        key.className = "key";
        key.ariaPressed = String(listening === id);
        row.append(text);
        if (listening === id && keys[id])
          row.append(button("Turn off", "Turn off " + name, () => {
            listening = undefined;
            assign(id, "");
          }));
        else if (keys[id] !== first) row.append(button("Reset", "Reset " + name, () => assign(id, first)));
        row.append(key);
        return row;
      }),
    );
    reset.disabled = ids.every((id) => keys[id] === actions[id][1]);
    if (focused) list.querySelector<HTMLElement>(`[data-action="${focused}"]`)?.focus();
  }
  dialog.addEventListener("keydown", (event) => {
    if (!listening || event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === "Tab" || event.key === "Shift") return;
    // Turn off and the other buttons still answer to the keyboard.
    if ((event.key === "Enter" || event.key === " ") && (event.target as HTMLElement).dataset.action !== listening) return;
    event.preventDefault();
    event.stopPropagation();
    const id = listening;
    if (event.key === "Escape") {
      listening = undefined;
      note.textContent = "";
      return paint();
    }
    const key = keyName(event);
    if (!key) {
      note.textContent = "That key is already used to get around the page. Try another.";
      return;
    }
    listening = undefined;
    assign(id, key);
  });
  dialog.addEventListener("close", () => (listening = undefined));
  reset.onclick = () => {
    listening = undefined;
    note.textContent = "";
    save(usual());
  };
  dialog.querySelector<HTMLButtonElement>(".close")!.onclick = () => dialog.close();
  function open() {
    note.textContent = "";
    paint();
    dialog.showModal();
  }

  document.addEventListener("keydown", (event) => {
    const el = event.target;
    if (
      event.defaultPrevented || event.isComposing ||
      // Holding the key down can’t also confirm.
      (event.repeat && keys.remove === keyName(event)) ||
      event.metaKey || event.ctrlKey || event.altKey ||
      document.querySelector("dialog[open], [popover]:popover-open") ||
      document.querySelector("main")!.inert ||
      (el instanceof HTMLElement &&
        (el.isContentEditable || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement ||
          (el instanceof HTMLInputElement && !["checkbox", "radio", "range", "color", "button"].includes(el.type))))
    )
      return;
    const key = keyName(event);
    const id = key && ids.find((action) => keys[action] === key);
    if (!id) return;
    event.preventDefault();
    run[id]();
  });
  window.addEventListener("storage", (event) => {
    if (event.key !== storageKey && event.key !== null) return;
    keys = read();
    if (dialog.open) paint();
  });
  return {
    open,
    list: () => ids.map((id) => ({ id, name: actions[id][0], key: keys[id], default: actions[id][1] })),
    set(input: unknown) {
      if (!input || typeof input !== "object" || Array.isArray(input)) throw new ApiError("Pass shortcuts as an object, or {} to reset.");
      const next = usual();
      for (const [id, key] of Object.entries(input)) {
        if (!Object.hasOwn(actions, id)) throw new ApiError("Unknown shortcut: " + id);
        if (!validKey(key)) throw new ApiError("Unusable key for " + id + ".", 422);
        next[id as Action] = key;
      }
      const used = ids.map((id) => next[id]).filter(Boolean);
      if (new Set(used).size < used.length) throw new ApiError("Two shortcuts share a key.", 422);
      save(next);
    },
  };
}
