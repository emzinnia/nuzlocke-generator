import { initial, type Run } from "../run.ts";
import { classic, presets, fonts, isTheme, type Theme } from "./theme.ts";
import { resultImage } from "./portrait.ts";
import "./panel.css";

type Saved = { name: string; theme: Theme };
const storage = "nuzlocke-result-themes-v1";
function load(key: string) {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

export function stylePanel(draw: (run: Run, theme: Theme) => void) {
  const panel = document.getElementById("style-panel")!;
  const get = <T extends HTMLElement = HTMLButtonElement>(s: string) => panel.querySelector<T>(s)!;
  const strip = get<HTMLDivElement>("#presets");
  const options = get<HTMLDivElement>("#style-options");
  const fields = options.querySelectorAll<
    HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
  >("[name]");
  const font = get<HTMLSelectElement>("[name=font]");
  for (const name of Object.keys(fonts)) font.add(new Option(name));
  const details = get<HTMLSelectElement>("#detail-line");
  const line = get<HTMLInputElement>("[name=detail]");
  const form = get<HTMLFormElement>("#name-style");
  const title = get<HTMLInputElement>("#name-style input");
  const saved = get<HTMLSelectElement>("#saved-styles select");
  const remove = get("#remove-style");
  const undo = get("#undo-style"),
    redo = get("#redo-style");
  const error = get<HTMLElement>("#style-error");
  let run: Run,
    key = "",
    theme = classic;
  const past: Theme[] = [],
    future: Theme[] = [];
  let editing = "";
  let timer = 0;
  let library = readLibrary();
  function readLibrary(): Saved[] {
    const stored = load(storage);
    return Array.isArray(stored)
      ? stored.filter((entry) => typeof entry?.name === "string" && isTheme(entry.theme))
      : [];
  }
  function store(key: string, value: unknown) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      error.hidden = true;
      return true;
    } catch {
      error.textContent = "Storage full or unavailable. Changes are temporary.";
      error.hidden = false;
      return false;
    }
  }
  function refreshLibrary() {
    get<HTMLElement>("#saved-styles").hidden = !library.length;
    saved.replaceChildren(
      new Option("Saved themes…", ""),
      ...library.map((s, i) => new Option(s.name, String(i))),
    );
    saved.options[0].disabled = true;
  }
  refreshLibrary();
  function syncFields() {
    for (const field of fields) {
      const value = theme[field.name as keyof Theme];
      if (field instanceof HTMLInputElement && field.type === "checkbox") field.checked = !!value;
      else field.value = String(value);
    }
    details.value = theme.detail;
    if (details.selectedIndex < 0) details.value = "custom";
    get<HTMLElement>("#style-template").hidden = details.value !== "custom";
  }
  function status() {
    undo.disabled = !past.length;
    redo.disabled = !future.length;
    for (const button of strip.querySelectorAll("button"))
      button.ariaPressed = String(button.value === theme.design);
    const exact = library.findIndex((s) => s.theme === theme);
    const index =
      exact >= 0
        ? exact
        : library.findIndex((s) => JSON.stringify(s.theme) === JSON.stringify(theme));
    saved.value = index === -1 ? "" : String(index);
    remove.disabled = index === -1;
    remove.textContent = "Delete";
  }
  function apply(value: Theme, field = "", history = true) {
    if (history && (!field || editing !== field)) {
      past.push(theme);
      if (past.length > 50) past.shift();
    }
    if (history) future.length = 0;
    editing = field;
    theme = value;
    store(key, theme);
    if (!field) syncFields();
    status();
    clearTimeout(timer);
    timer = window.setTimeout(() => draw(run, theme), field ? 75 : 0);
  }
  undo.onclick = () => {
    future.push(theme);
    apply(past.pop()!, "", false);
  };
  redo.onclick = () => {
    past.push(theme);
    apply(future.pop()!, "", false);
  };
  get("#reset-style").onclick = () => apply(presets.find((p) => p.design === theme.design)!);
  for (const preset of presets) {
    const button = document.createElement("button");
    button.value = preset.design;
    button.textContent = preset.design;
    button.onclick = () => apply(preset);
    strip.append(button);
  }
  const samples = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    samples.disconnect();
    presets.forEach(async (preset, i) => {
      const img = await resultImage(initial(), preset, true);
      img.alt = "";
      strip.children[i].prepend(img);
    });
  });
  samples.observe(strip);
  for (const field of fields) {
    field.oninput = () => {
      const value =
        field instanceof HTMLInputElement && field.type === "checkbox"
          ? field.checked
          : field instanceof HTMLInputElement && field.type === "range"
            ? field.valueAsNumber
            : field.value;
      apply({ ...theme, [field.name]: value }, field.name);
    };
    field.onchange = field.onblur = () => {
      editing = "";
    };
  }
  details.onchange = () => {
    if (details.value === "custom") {
      get<HTMLElement>("#style-template").hidden = false;
      line.focus();
      line.select();
    } else apply({ ...theme, detail: details.value });
  };
  get("#save-style").onclick = () => {
    form.hidden = false;
    title.value = "";
    submit.textContent = "Save";
    title.setCustomValidity("");
    title.focus();
  };
  get("#name-style button").onclick = () => (form.hidden = true);
  const submit = get("#name-style .primary");
  const sameName = (entry: Saved) => entry.name.toLowerCase() === title.value.trim().toLowerCase();
  title.oninput = () => {
    title.setCustomValidity("");
    submit.textContent = library.some(sameName) ? "Replace" : "Save";
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    const name = title.value.trim();
    if (!name) {
      title.setCustomValidity("Enter a theme name.");
      title.reportValidity();
      return;
    }
    const next = [{ name, theme }, ...library.filter((s) => !sameName(s))];
    if (!store(storage, next)) return;
    library = next;
    form.hidden = true;
    refreshLibrary();
    status();
  };
  saved.onchange = () => apply(library[Number(saved.value)].theme);
  remove.onclick = () => {
    if (remove.textContent === "Delete") {
      remove.textContent = "Confirm";
      return;
    }
    const next = library.filter((_, i) => i !== Number(saved.value));
    if (!store(storage, next)) return;
    library = next;
    refreshLibrary();
    status();
  };
  remove.onblur = () => (remove.textContent = "Delete");
  window.addEventListener("storage", (event) => {
    if (event.key !== storage) return;
    library = readLibrary();
    refreshLibrary();
    status();
    if (!form.hidden) submit.textContent = library.some(sameName) ? "Replace" : "Save";
  });
  function show(next: Run) {
    if (run?.id !== next.id) {
      key = storage + ":" + next.id;
      const current = load(key);
      theme = isTheme(current) ? current : classic;
      past.length = future.length = 0;
      editing = "";
      form.hidden = true;
      error.hidden = true;
      syncFields();
      status();
    }
    run = next;
    draw(run, theme);
  }
  return {
    show,
    get current() {
      return theme;
    },
  };
}
