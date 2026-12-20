import type { LocalEdit } from "../edit-history.ts";
import { colorPicker } from "../ui/color-picker.ts";
import { cardControls } from "./fields.ts";
import { initial, type Run } from "../run.ts";
import { classic, presets, fonts, readTheme, type Theme } from "./theme.ts";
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

export function stylePanel(draw: (run: Run, theme: Theme) => void, record: LocalEdit) {
  const panel = document.getElementById("style-panel")!;
  const get = <T extends HTMLElement = HTMLButtonElement>(s: string) => panel.querySelector<T>(s)!;
  const strip = get<HTMLDivElement>("#presets");
  const options = get<HTMLDivElement>("#style-options");
  const fields = options.querySelectorAll<
    HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLButtonElement
  >("[name]");
  const font = get<HTMLSelectElement>("[name=font]");
  for (const name of Object.keys(fonts)) font.add(new Option(name));
  const syncCards = cardControls(panel, (fields, title, clearLine) =>
    apply({ ...theme, fields, title, detail: clearLine ? "" : theme.detail }),
  );
  const form = get<HTMLFormElement>("#name-style");
  const title = get<HTMLInputElement>("#name-style input");
  const saved = get<HTMLSelectElement>("#saved-styles select");
  const remove = get("#remove-style");
  const error = get<HTMLElement>("#style-error");
  let run: Run,
    key = "",
    theme = classic;
  colorPicker(options, () => run);
  let group: object | undefined;
  let editing = "";
  let timer = 0;
  let library = readLibrary();
  function readLibrary(): Saved[] {
    const stored = load(storage);
    return Array.isArray(stored)
      ? stored.flatMap((entry) => {
          const theme = readTheme(entry?.theme);
          return typeof entry?.name === "string" && theme ? [{ name: entry.name, theme }] : [];
        })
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
  }
  function status() {
    syncCards(theme);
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
    if (history && JSON.stringify(value) !== JSON.stringify(theme)) {
      const previous = theme;
      if (!field || editing !== field) group = field ? {} : undefined;
      record(run.id, "style change", {
        group,
        undo: () => apply(previous, "", false),
        redo: () => apply(value, "", false),
      });
    }
    editing = field;
    theme = value;
    store(key, theme);
    if (!field) syncFields();
    status();
    clearTimeout(timer);
    timer = window.setTimeout(() => draw(run, theme), field ? 75 : 0);
  }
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
    field.onchange = () => {
      editing = "";
    };
    if (!(field instanceof HTMLButtonElement)) field.onblur = field.onchange;
  }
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
  function updateLibrary(next: Saved[]) {
    if (!store(storage, next)) return false;
    library = next;
    refreshLibrary();
    status();
    return true;
  }
  function editLibrary(next: Saved[], label: string) {
    const previous = library;
    if (!updateLibrary(next)) return false;
    record(run.id, label, {
      available: (dir) => library === (dir === "undo" ? next : previous),
      undo: () => updateLibrary(previous),
      redo: () => updateLibrary(next),
    });
    return true;
  }
  function saveTheme(name: string) {
    const keep = library.filter((s) => s.name.toLowerCase() !== name.toLowerCase());
    return editLibrary([{ name, theme }, ...keep], "save theme");
  }
  function removeTheme(name: string) {
    const next = library.filter((s) => s.name !== name);
    return next.length < library.length && editLibrary(next, "delete theme");
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    const name = title.value.trim();
    if (!name) {
      title.setCustomValidity("Enter a theme name.");
      title.reportValidity();
      return;
    }
    if (saveTheme(name)) form.hidden = true;
  };
  saved.onchange = () => apply(library[Number(saved.value)].theme);
  remove.onclick = () => {
    if (remove.textContent === "Delete") {
      remove.textContent = "Confirm";
      return;
    }
    const entry = library[Number(saved.value)];
    if (entry) removeTheme(entry.name);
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
      theme = readTheme(current) ?? classic;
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
    apply,
    saveTheme,
    removeTheme,
    get library() {
      return library;
    },
    get current() {
      return theme;
    },
  };
}
