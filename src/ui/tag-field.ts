import { autocomplete, type Suggestion } from "./autocomplete.ts";
import "./tag-field.css";

// A comma-separated field shown as removable chips with a search box after
// them. The original input stays the stored value: each change goes through
// its own focus and blur handlers, so saving, conflicts and undo are unchanged.
const split = (value: string) =>
  value
    .split(/,(?!\d)/)
    .map((part) => part.trim())
    .filter(Boolean);

export function tagField(
  control: HTMLInputElement,
  name: string,
  choices: () => Suggestion[],
  icon: (value: string) => string | undefined,
) {
  const field = document.createElement("div");
  field.className = "tag-field";
  const chips = document.createElement("ul");
  chips.className = "tags";
  const entry = document.createElement("input");
  entry.className = "tag-entry";
  entry.autocomplete = "off";
  entry.spellcheck = false;
  entry.enterKeyHint = "done";
  entry.placeholder = "Add…";
  entry.ariaLabel = name;
  // Point the label at the search box, not the first chip's remove button.
  entry.id = control.name + "-entry";
  const label = control.closest("label");
  if (label) label.htmlFor = entry.id;
  const message = document.createElement("small");
  message.className = "tag-message";
  message.role = "status";
  field.append(chips, entry);
  control.type = "hidden";
  control.after(field, message);
  field.onclick = (event) => {
    if (event.target === field || event.target === chips) entry.focus();
  };

  const values = () => split(control.value);
  function commit(next: string[]) {
    const value = next.join(", ");
    if (value.length > control.maxLength) {
      message.textContent = "No room for more: the list is limited to " + control.maxLength + " characters.";
      return false;
    }
    message.textContent = "";
    control.dispatchEvent(new FocusEvent("focus"));
    setValue(value);
    control.dispatchEvent(new FocusEvent("blur"));
    // Offer only what's left, even while the box keeps focus.
    suggestions.refresh();
    return true;
  }
  // Typed text becomes the matching suggestion when there is one, so "boul"
  // adds "Boulder Badge"; anything else is kept as written.
  function resolve(text: string, prefix: boolean) {
    const query = text.toLowerCase();
    const names = choices().map((c) => (typeof c === "string" ? c : c.value));
    return (
      names.find((n) => n.toLowerCase() === query) ??
      (prefix ? names.find((n) => n.toLowerCase().startsWith(query)) : undefined) ??
      text
    );
  }
  function add(raw: string, prefix = true) {
    const typed = raw.replace(/,\s*$/, "").trim();
    if (!typed) return;
    const value = resolve(typed, prefix);
    const list = values();
    if (list.some((v) => v.toLowerCase() === value.toLowerCase())) entry.value = "";
    else if (commit([...list, value])) entry.value = "";
  }
  function render() {
    const list = values();
    chips.replaceChildren(
      ...list.map((value, index) => {
        const chip = document.createElement("li");
        const src = icon(value);
        if (src) {
          const image = new Image();
          image.alt = "";
          image.src = src;
          chip.append(image);
        }
        const text = document.createElement("span");
        text.textContent = value;
        const remove = document.createElement("button");
        remove.type = "button";
        remove.ariaLabel = "Remove " + value;
        remove.textContent = "×";
        remove.onclick = () => {
          commit(list.filter((_, i) => i !== index));
          entry.focus();
        };
        chip.append(text, remove);
        return chip;
      }),
    );
    entry.placeholder = list.length ? "Add…" : "Search…";
  }
  // The page writes the stored value straight into the control; redraw the
  // chips whenever it does.
  const native = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!;
  const setValue = (value: string) => {
    native.set!.call(control, value);
    render();
  };
  Object.defineProperty(control, "value", {
    configurable: true,
    get: () => native.get!.call(control),
    set: setValue,
  });

  const suggestions = autocomplete(
    entry,
    () => {
      const chosen = new Set(values().map((v) => v.toLowerCase()));
      return choices().filter((c) => !chosen.has((typeof c === "string" ? c : c.value).toLowerCase()));
    },
    false,
    () => add(entry.value),
    name,
  );
  entry.addEventListener("keydown", (event) => {
    if (event.isComposing || event.defaultPrevented) return;
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      add(entry.value);
    } else if (event.key === "Backspace" && !entry.value) {
      const list = values();
      if (list.length) commit(list.slice(0, -1));
    } else if (event.key === "Escape") {
      entry.value = "";
      message.textContent = "";
    }
  });
  // Leaving keeps what was typed, matched only when it is a whole name.
  entry.addEventListener("blur", () => add(entry.value, false));
  render();
  return { entry, render };
}
