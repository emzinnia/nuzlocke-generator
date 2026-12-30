// All controls edit a private draft. The shared preview validator decides which
// drafts may become game files. Imported labels are always plain text.
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, css?: string) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (css) node.className = css;
  return node;
}

export function group(...children: HTMLElement[]) {
  const row = el("div", "", "maker-group");
  row.append(...children);
  return row;
}

export function action(text: string, run: () => void, title?: string) {
  const btn = el("button", text);
  btn.type = "button";
  if (title) {
    btn.title = title;
    btn.ariaLabel = title;
  }
  btn.onclick = run;
  return btn;
}

export function field(name: string, control: HTMLElement) {
  const row = el("label", "", "maker-label");
  control.ariaLabel = name;
  row.append(el("span", name), control);
  return row;
}

export function pick(name: string, value: string, choices: (string | [string, string])[], set: (s: string) => void) {
  const input = el("select");
  for (const pair of choices) {
    const [key, text] = Array.isArray(pair) ? pair : [pair, pair];
    input.add(new Option(text, key));
  }
  if (!Array.from(input.options).some(o => o.value === value)) input.add(new Option(value || "Choose…", value));
  input.value = value;
  input.onchange = () => set(input.value);
  return field(name, input);
}

export function text(name: string, value: string | undefined, set: (s: string) => void,
  placeholder = "", list = "", limit = 0) {
  const input = el("input");
  input.type = "text";
  input.autocomplete = "off";
  input.value = value ?? "";
  input.placeholder = placeholder;
  if (list) input.setAttribute("list", "maker-" + list);
  if (limit) input.maxLength = limit;
  input.oninput = () => set(input.value.trim());
  return field(name, input);
}

export function number(name: string, value: number | undefined, set: (n: number) => void,
  min = 1, max = 100, placeholder = "", step = "1") {
  const input = el("input");
  input.type = "number";
  input.inputMode = step === "1" ? "numeric" : "decimal";
  input.placeholder = placeholder;
  input.min = String(min);
  input.max = String(max);
  input.step = step;
  input.value = value === undefined || !Number.isFinite(value) ? "" : String(value);
  input.oninput = () => set(input.valueAsNumber);
  return field(name, input);
}
export function check(name: string, value: boolean | undefined, set: (b: boolean) => void) {
  const label = el("label", "", "maker-check");
  const box = el("input");
  box.type = "checkbox";
  box.checked = !!value;
  box.onchange = () => set(box.checked);
  label.append(box, name);
  return label;
}

export const hint = (s: string) => el("p", s, "maker-hint");
export const heading = (s: string) => el("h4", s);
export const tokens = (s: string) => s ? s.split(",").map(x => x.trim()) : [];
export const levels = (s: string) => tokens(s).flatMap((item) => {
  const pair = /^(\d{1,3})\s*[-–]\s*(\d{1,3})$/.exec(item);
  if (!pair) return [Number(item)];
  const [a, b] = [Number(pair[1]), Number(pair[2])];
  return b >= a && b <= 100 ? Array.from({ length: b - a + 1 }, (_, i) => i + a) : [NaN];
});

// A list of small rows. Reordering operates on the draft first, so labels,
// drag-free keyboard controls and the JSON order always agree.
export function rows<T>(title: string, list: T[], make: () => T, render: (item: T, i: number) => HTMLElement,
  options: { limit?: number; sortable?: boolean; changed?: () => void; label?: string } = {}) {
  const node = el("div", "", "maker-rows");
  const body = el("div");
  const label = options.label ?? title.toLowerCase();
  const add = action("+ " + title, () => {
    list.push(make());
    refresh(list.length - 1);
  });
  function refresh(focus?: number) {
    body.replaceChildren();
    list.forEach((item, i) => {
      const row = el("div", "", "maker-row");
      const remove = action("Remove", () => {
        list.splice(i, 1);
        refresh(Math.min(list.length - 1, i));
      }, "Remove " + label + " " + (i + 1));
      const menu = group(remove);
      menu.classList.add("maker-tools");
      if (options.sortable && list.length > 1) {
        const move = (by: number) => {
          list.splice(i, 1);
          list.splice(i + by, 0, item);
          refresh(i + by);
        };
        const up = action("↑", () => move(-1), "Move " + label + " " + (i + 1) + " up");
        const down = action("↓", () => move(1), "Move " + label + " " + (i + 1) + " down");
        up.disabled = !i;
        down.disabled = i + 1 === list.length;
        menu.prepend(up, down);
      }
      row.append(render(item, i), menu);
      body.append(row);
    });
    add.disabled = list.length >= (options.limit ?? Infinity);
    if (focus !== undefined) {
      options.changed?.();
      (body.children[focus]?.querySelector<HTMLElement>("input, select") ?? add).focus();
    }
  }
  node.append(body, add);
  refresh();
  return node;
}

// Large lists keep one edit form in the DOM, even for a complete Pokédex.
export function collection<T>(title: string, list: T[], choices: [string, () => T][],
  describe: (t: T) => string, render: (t: T, i: number) => HTMLElement,
  options: { limit: number; move?: boolean; empty?: string; onSelect?: () => void }) {
  const node = el("section", "", "maker-collection");
  const select = el("select");
  const form = el("div", "", "maker-record");
  const choose = field(title, select);
  const controls = group();
  controls.classList.add("maker-actions");
  const buttons = choices.map(([label, create]) => action("+ " + label, () => {
    list.push(create());
    show(list.length - 1, true);
    form.querySelector<HTMLElement>("input,select")?.focus();
  }));
  const join = (i: number) => (i + 1) + ". " + describe(list[i]);
  const drop = action("Remove", () => {
    const i = select.selectedIndex;
    if (i < 0) return;
    list.splice(i, 1);
    show(Math.min(i, list.length - 1), true);
  }, "Remove selected " + title.toLowerCase());
  const move = (by: number) => {
    const i = select.selectedIndex;
    list.splice(i + by, 0, ...list.splice(i, 1));
    show(i + by, true);
  };
  const up = action("↑", () => move(-1), "Move up");
  const down = action("↓", () => move(1), "Move down");
  controls.append(...buttons);
  if (options.move) controls.append(up, down);
  controls.append(drop);
  function show(at: number, refresh = false) {
    if (refresh) {
      select.replaceChildren(...list.map((_, i) => new Option(join(i), String(i))));
      options.onSelect?.();
    }
    choose.hidden = drop.hidden = up.hidden = down.hidden = !list.length;
    for (const btn of buttons) btn.disabled = list.length >= options.limit;
    up.disabled = at < 1;
    down.disabled = at >= list.length - 1;
    select.selectedIndex = at;
    form.replaceChildren(...(list.length && at >= 0 ? [render(list[at], at)] :
      options.empty ? [hint(options.empty)] : []));
  }
  form.addEventListener("input", () => {
    const i = select.selectedIndex;
    if (i >= 0) select.options[i].text = join(i);
  });
  select.onchange = () => show(select.selectedIndex);
  node.append(choose, controls, form);
  show(list.length ? 0 : -1, true);
  return node;
}
