import type { LocalEdit } from "../edit-history.ts";
import type { Client } from "../sync.ts";
import { colorPicker } from "../ui/color-picker.ts";
import { cardControls } from "./fields.ts";
import type { Run } from "../run.ts";
import type { ResultFace } from "../result.ts";
import { readPhoto } from "../pictures.ts";
import { classic, fonts, isRetro, maxThemeCss, presets, readTheme, sections, type Section, type Theme } from "./theme.ts";
import {
  densities, headers, palettes, timelineDefaults, timelineParts, timelineStyle, timelineWidths,
  type TimelineStyle,
} from "./timeline-style.ts";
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

// The run carries its style, so everyone on a shared run sees the same image.
// Saved themes stay in this browser.
export function stylePanel(
  draw: (run: Run, theme: Theme) => void,
  record: LocalEdit,
  client: () => Client | undefined,
  flip: (face: ResultFace) => void,
) {
  const panel = document.getElementById("style-panel")!;
  const get = <T extends HTMLElement = HTMLButtonElement>(s: string) => panel.querySelector<T>(s)!;
  get<HTMLTextAreaElement>("[name=css]").maxLength = maxThemeCss;
  const options = get<HTMLDivElement>("#style-options");
  const timeline = get<HTMLDivElement>("#timeline-options");
  const sides = get("#style-face").querySelectorAll("button");
  sides[0].onclick = () => flip("team");
  sides[1].onclick = () => flip("timeline");
  function showFace(face: ResultFace) {
    const back = face === "timeline";
    options.hidden = back;
    timeline.hidden = !back;
    sides[0].ariaPressed = String(!back);
    sides[1].ariaPressed = String(back);
    get("#reset-style").textContent = back ? "Reset timeline" : "Reset theme";
  }
  const syncTimeline = timelineControls(timeline, (patch) => apply({ ...theme, ...patch }));
  const fields = panel.querySelectorAll<
    HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLButtonElement
  >("#style-options [name], #timeline-options [name]");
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
    theme = classic;
  // Settings changed here and not yet sent. A slider sends once it rests.
  let pending: Partial<Theme> = {};
  let sendTimer = 0;
  colorPicker(panel, () => run);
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
  const parts = [...options.querySelectorAll<HTMLInputElement>("[data-section]")];
  for (const box of parts)
    box.onchange = () =>
      apply({ ...theme, sections: sections.filter((name) => parts.some((p) => p.checked && p.dataset.section === name)) });
  const preset = get<HTMLSelectElement>("#result-preset");
  const descriptions = ["Simple team", "Round portraits", "Wide cards", "Portrait memorials"];
  presets.forEach(({ design }, i) => preset.add(new Option(design + " · " + descriptions[i], design)));
  preset.add(new Option("Custom", ""));
  preset.options[presets.length].disabled = true;
  preset.onchange = () => {
    customSize = false;
    const next = presets[preset.selectedIndex];
    apply({ ...next, ...timelineStyle(theme), ...(isRetro(next) && { photo: theme.photo }) });
  };
  const file = get<HTMLInputElement>("#result-photo input");
  get("#pick-photo").onclick = () => file.click();
  file.onchange = async () => {
    const image = file.files?.[0];
    if (!image) return;
    file.value = "";
    const id = run.id;
    try {
      const photo = await readPhoto(image);
      if (run.id === id && isRetro(theme)) {
        error.hidden = true;
        apply({ ...theme, photo });
      }
    } catch {
      error.textContent = "Couldn’t read that photo. Try a PNG, JPEG or WebP.";
      error.hidden = false;
    }
  };
  get("#remove-photo").onclick = () => apply({ ...theme, photo: "" });
  const size = get<HTMLSelectElement>("#image-size");
  // Someone who picked Custom keeps its boxes, even at a listed size.
  let customSize = false;
  size.onchange = () => {
    customSize = !size.value;
    const [width, height] = size.value.split("x").map(Number);
    if (customSize) status();
    else apply({ ...theme, width, height });
  };
  function syncLayout() {
    const has = (...names: Section[]) => names.some((name) => theme.sections?.includes(name));
    const show = (id: string, on: boolean) => (get<HTMLElement>(id).hidden = !on);
    preset.value = presets.some((p) => p.design === theme.design) ? theme.design : "";
    show("#result-photo", isRetro(theme) && theme.layout !== "Soul Link");
    get("#pick-photo").textContent = theme.photo ? "Replace photo" : "Add photo";
    show("#remove-photo", !!theme.photo);
    show("#image-layout", theme.layout !== "Soul Link");
    show("#aside-place", has("trainer", "badges") || (isRetro(theme) && (theme.title || !!theme.photo || has("record", "rules"))));
    show("#rules-place", has("rules"));
    show("#header-band", theme.title || has("trainer", "badges"));
    get<HTMLElement>("[name=header]").hidden = !theme.band;
    show("#move-style", theme.fields.includes("moves") && theme.layout !== "Soul Link");
    const value = theme.width + "x" + theme.height;
    const listed = [...size.options].some((o) => o.value === value);
    size.value = listed && !customSize ? value : "";
    show("#custom-size", !size.value);
  }
  function syncFields() {
    for (const field of fields) {
      // Leave a control alone while someone is typing or dragging in it.
      if (field === document.activeElement && field !== document.body) continue;
      const value = theme[field.name as keyof Theme];
      if (field instanceof HTMLInputElement && field.type === "checkbox") field.checked = !!value;
      else field.value = String(value);
    }
  }
  function status() {
    syncTimeline(theme);
    syncCards(theme);
    syncLayout();
    for (const box of parts) box.checked = !!theme.sections?.includes(box.dataset.section as Section);
    get<HTMLElement>("#image-sections").hidden = theme.layout === "Soul Link";
    const exact = library.findIndex((s) => s.theme === theme);
    const index =
      exact >= 0
        ? exact
        : library.findIndex((s) => JSON.stringify(s.theme) === JSON.stringify(theme));
    saved.value = index === -1 ? "" : String(index);
    remove.disabled = index === -1;
    remove.textContent = "Delete";
  }
  function send() {
    clearTimeout(sendTimer);
    if (!Object.keys(pending).length || !run) return false;
    const style = pending;
    pending = {};
    const change = { action: "style" as const, id: crypto.randomUUID(), runId: run.id, style };
    const sent = !!client()?.change(change);
    if (!sent) show(run, true);
    return sent;
  }
  // One undo step per gesture, holding only the settings it touched. Undo sends
  // those settings back, so a teammate's change to another setting survives.
  let gesture: { before: Partial<Theme>; after: Partial<Theme> } | undefined;
  function apply(value: Theme, field = "", history = true) {
    const changed = (Object.keys(value) as (keyof Theme)[]).filter(
      (name) => JSON.stringify(value[name]) !== JSON.stringify(theme[name]),
    );
    if (!field || editing !== field) {
      // A new gesture: send what the last one left first.
      send();
      gesture = undefined;
    }
    if (history && changed.length) {
      const step = (gesture ??= { before: {}, after: {} });
      for (const name of changed) {
        if (!(name in step.before)) Object.assign(step.before, { [name]: theme[name] });
        Object.assign(step.after, { [name]: value[name] });
      }
      record(run.id, "style change", {
        group: step,
        undo: () => apply({ ...theme, ...step.before }, "", false),
        redo: () => apply({ ...theme, ...step.after }, "", false),
      });
    }
    for (const name of changed) Object.assign(pending, { [name]: value[name] });
    editing = field;
    theme = value;
    if (!field) syncFields();
    status();
    clearTimeout(sendTimer);
    if (field) sendTimer = window.setTimeout(send, 250);
    else send();
    clearTimeout(timer);
    timer = window.setTimeout(() => draw(run, theme), field ? 75 : 0);
  }
  get("#reset-style").onclick = () => apply(timeline.hidden
    ? { ...classic, ...timelineStyle(theme) }
    : { ...theme, ...timelineDefaults });
  for (const field of fields) {
    field.oninput = () => {
      // A size is half typed until it's in range.
      if (field instanceof HTMLInputElement && field.type === "number" && (!field.value || !field.checkValidity())) return;
      const value =
        field instanceof HTMLInputElement && field.type === "checkbox"
          ? field.checked
          : field instanceof HTMLInputElement && ["range", "number"].includes(field.type)
            ? field.valueAsNumber
            : field.name === "timelineWidth" ? Number(field.value) : field.value;
      apply({ ...theme, [field.name]: value }, field.name);
    };
    field.onchange = () => {
      if (field instanceof HTMLInputElement && field.type === "number") field.value = String(theme[field.name as "width" | "height"]);
      editing = "";
      send();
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
  // Before beta.45 each browser kept a run's style itself. Its owner shares it once.
  const migrated = new Set<string>();
  function migrate(next: Run) {
    const key = storage + ":" + next.id;
    const local = readTheme(load(key));
    if (next.style || document.body.dataset.guest || !local || !client() || migrated.has(next.id))
      return;
    migrated.add(next.id);
    if (JSON.stringify(local) === JSON.stringify(classic)) return localStorage.removeItem(key);
    pending = { ...local };
    run = next;
    // Keep the old copy until the edit is queued, which needs a ready session.
    if (send()) localStorage.removeItem(key);
  }
  function show(next: Run, force = false) {
    const switched = run?.id !== next.id;
    if (switched) {
      customSize = false;
      if (run) send();
      pending = {};
      editing = "";
      form.hidden = true;
      error.hidden = true;
    }
    if (!next.style && !Object.keys(pending).length) migrate(next);
    run = next;
    const shown = { ...classic, ...next.style, ...pending };
    if (switched || force || JSON.stringify(shown) !== JSON.stringify(theme)) {
      theme = shown;
      syncFields();
      status();
    }
    draw(run, theme);
  }
  return {
    show,
    showFace,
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

function timelineControls(root: HTMLElement, change: (patch: Partial<TimelineStyle>) => void) {
  root.querySelector("textarea")!.maxLength = maxThemeCss;
  const add = (name: string, choices: readonly (string | number)[], labels?: string[]) => {
    const select = root.querySelector<HTMLSelectElement>("[name=" + name + "]")!;
    choices.forEach((value, i) => select.add(new Option(labels?.[i] ?? String(value), String(value))));
  };
  add("timelineDensity", densities);
  add("timelineFont", Object.keys(fonts));
  add("timelineWidth", timelineWidths, timelineWidths.map((n) => n + " px"));
  add("timelineHeader", headers, ["Automatic", "Title + badges", "None"]);
  const choices = root.querySelectorAll<HTMLButtonElement>(".timeline-choices button");
  for (const choice of choices)
    choice.onclick = () => change({ timelineLayout: choice.value as TimelineStyle["timelineLayout"] });
  const parts = root.querySelector("#timeline-parts")!;
  for (const [name, text] of Object.entries(timelineParts)) {
    const label = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.name = name;
    label.append(box, text);
    parts.append(label);
  }
  const colors = root.querySelector("#timeline-palettes")!;
  const swatches = Object.entries(palettes).map(([name, palette]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = name;
    button.style.setProperty("--base", palette.timelineBase);
    button.style.setProperty("--stripes",
      palette.timelineAccent + " 33%, " + palette.timelineWin + " 33% 67%, " + palette.timelineLoss + " 67%");
    button.onclick = () => change(palette);
    colors.append(button);
    return { button, palette };
  });
  return (theme: Theme) => {
    for (const choice of choices) choice.ariaPressed = String(choice.value === theme.timelineLayout);
    for (const { button, palette } of swatches)
      button.ariaPressed = String(Object.entries(palette).every(([key, color]) =>
        theme[key as keyof typeof palette]?.toLowerCase() === color));
  };
}
