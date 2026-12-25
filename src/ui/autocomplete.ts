// Editable combobox. A suggestion is only committed after explicit selection.
export type Choice = { value: string; hint?: string; icon?: string; alias?: string };
export type Suggestion = Choice | string;
type Input = HTMLInputElement | HTMLTextAreaElement;
const normalize = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFKD")
    .replaceAll("♀", "f")
    .replaceAll("♂", "m")
    .replace(/[^\p{L}\p{N}]/gu, "");

let sequence = 0;
export function autocomplete(
  input: Input,
  choices: () => Suggestion[],
  multiple = false,
  onPick?: () => void,
  name?: string,
) {
  const list = document.createElement("div");
  list.role = "listbox";
  list.className = "completions";
  list.ariaLabel = (name || input.labels?.[0]?.textContent || input.name) + " suggestions";
  list.id = "completions-" + sequence++;
  list.dataset.field = input.name;
  list.popover = "manual";
  input.autocomplete = "off";
  if (input instanceof HTMLInputElement) input.role = "combobox";
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-haspopup", "listbox");
  input.setAttribute("aria-controls", list.id);
  input.ariaExpanded = "false";
  (input.closest("dialog, [popover]") ?? document.body).append(list);
  let options: { choice: Choice; name: string; alias: string }[] = [];
  let results: Choice[] = [];
  let active = -1;
  let prefix = "";
  let tracking: AbortController | undefined;

  function close() {
    tracking?.abort();
    tracking = undefined;
    list.hidePopover();
    list.replaceChildren();
    results = [];
    input.ariaExpanded = "false";
    input.removeAttribute("aria-activedescendant");
    active = -1;
  }
  function position() {
    const rect = input.getBoundingClientRect();
    const viewport = window.visualViewport;
    const top = viewport?.offsetTop ?? 0;
    const left = viewport?.offsetLeft ?? 0;
    const height = viewport?.height ?? innerHeight;
    const width = viewport?.width ?? innerWidth;
    const above = rect.top - top - 10;
    const below = top + height - rect.bottom - 10;
    const up = below < 190 && above > below;
    const w = Math.min(width - 16, Math.max(224, rect.width));
    list.style.width = w + "px";
    list.style.maxHeight = Math.min(242, Math.max(0, up ? above : below)) + "px";
    list.style.left = Math.max(left + 8, Math.min(rect.left, left + width - w - 8)) + "px";
    list.style.top = (up ? rect.top - list.offsetHeight - 4 : rect.bottom + 4) + "px";
  }
  function show() {
    const raw = input.value;
    // Support comma-separated badges and one milestone per line.
    const start = multiple ? (raw.match(/^[\s\S]*(?:,(?!\d)|\n)/)?.[0].length ?? 0) : 0;
    prefix = raw.slice(0, start);
    if (prefix.endsWith(",")) prefix += " ";
    const query = normalize(raw.slice(start)).replace(/^0+(?=\d)/, "");
    const exact: Choice[] = [],
      starts: Choice[] = [],
      contains: Choice[] = [];
    for (const { choice, name, alias } of options) {
      if (prefix.length + choice.value.length > input.maxLength && input.maxLength >= 0) continue;
      if (query && (name === query || alias === query)) exact.push(choice);
      else if (name.startsWith(query) || alias.startsWith(query)) starts.push(choice);
      else if (name.includes(query) || alias.includes(query)) contains.push(choice);
    }
    results = [...exact, ...starts, ...contains].slice(0, 40);
    if (!results.length) return close();
    active = -1;
    input.removeAttribute("aria-activedescendant");
    list.replaceChildren(
      ...results.map(({ value, hint, icon }, i) => {
        const row = document.createElement("div");
        row.id = list.id + "-" + i;
        row.role = "option";
        row.ariaLabel = value;
        if (hint) row.ariaDescription = hint;
        row.ariaSelected = "false";
        if (icon) {
          const image = new Image();
          image.alt = "";
          image.src = icon;
          row.append(image);
        }
        const text = document.createElement("span");
        text.textContent = value;
        row.append(text);
        if (hint) {
          const small = document.createElement("small");
          small.textContent = hint;
          row.append(small);
        }
        row.onclick = () => choose(i);
        return row;
      }),
    );
    if (!tracking) {
      tracking = new AbortController();
      const { signal } = tracking;
      input.ariaExpanded = "true";
      list.showPopover();
      const visibility = new IntersectionObserver(([entry]) => {
        if (!entry.isIntersecting && !signal.aborted) close();
      });
      visibility.observe(input);
      signal.addEventListener("abort", () => visibility.disconnect());
      document.addEventListener(
        "scroll",
        (e) => {
          if (e.target !== list) position();
        },
        { capture: true, signal },
      );
      window.addEventListener("resize", position, { signal });
      window.visualViewport?.addEventListener("resize", position, { signal });
      window.visualViewport?.addEventListener("scroll", position, { signal });
    }
    list.scrollTop = 0;
    position();
  }
  function choose(index: number) {
    input.value = prefix + results[index].value;
    close();
    if (onPick) onPick();
    else input.blur();
  }
  list.onmousedown = (event) => event.preventDefault();
  function refresh() {
    const seen = new Set<string>();
    options = [];
    for (const item of choices()) {
      const choice = typeof item === "string" ? { value: item } : item;
      if (!choice.value || seen.has(choice.value)) continue;
      seen.add(choice.value);
      options.push({ choice, name: normalize(choice.value), alias: normalize(choice.alias ?? "") });
    }
    if (!onPick || tracking) show();
  }
  input.addEventListener("focus", () => {
    // Observe visibility only after a newly focused field has scrolled into view.
    input.scrollIntoView({ block: "nearest", inline: "nearest" });
    refresh();
  });
  input.addEventListener("input", () => (onPick && !input.value ? close() : show()));
  input.addEventListener("click", () => {
    if (!tracking && (!onPick || input.value)) show();
  });
  input.addEventListener("blur", () => {
    close();
    options = [];
  });
  input.addEventListener("keydown", (event) => {
    if (!(event instanceof KeyboardEvent) || event.isComposing) return;
    const down = event.key === "ArrowDown";
    if (down || event.key === "ArrowUp") {
      if (!tracking) show();
      if (!tracking) return;
      event.preventDefault();
      if (active >= 0) list.children[active].ariaSelected = "false";
      active =
        active < 0
          ? down
            ? 0
            : results.length - 1
          : (active + (down ? 1 : -1) + results.length) % results.length;
      const selected = list.children[active];
      input.setAttribute("aria-activedescendant", selected.id);
      selected.ariaSelected = "true";
      selected.scrollIntoView({ block: "nearest" });
    } else if (tracking && event.key === "Escape") {
      event.preventDefault();
      close();
    } else if (active >= 0 && event.key === "Enter") {
      event.preventDefault();
      choose(active);
    } else if (active >= 0 && event.key === "Tab") {
      input.value = prefix + results[active].value;
    }
  });
  return { close, refresh };
}
