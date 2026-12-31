import { derived, displayMember, fixedGender, schemaFor } from "./game-schema.ts";
import { selectGender } from "./gender-options.ts";
import { isHiddenStat, showHiddenStats } from "./hidden-stats.ts";
import { moveInput } from "./move-input.ts";
import type { Client } from "./sync.ts";
import { decorateFlag } from "./pokemon-flag.ts";
import { dexNumber } from "./dex.ts";
import { typesIn } from "./hacks.ts";
import { fieldSprite } from "./profile-sprites.ts";
import { tint } from "./utils/type-color.ts";
import { gameName, rosterGen, starterTown } from "./games.ts";
import {
  flags,
  labels,
  limit,
  multiline,
  stats,
  columns,
  type DetailKey,
  type Details,
} from "./profile.ts";
import { maxName } from "./utils/pokemon.ts";
import type { Run, Member } from "./run.ts";
import { artFor } from "./appearance.ts";

// Only named where every starter in the region is met in the same place.
type Key = DetailKey | "species" | "cause" | "types";
type Control = HTMLInputElement | HTMLTextAreaElement;
// Decorative 24px line icons inherit the active tab's theme color.
const symbols = {
  Info: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM2 12h7m6 0h7m-7 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z",
  Battle: "M3 3l5 1 11 11-4 4L4 8 3 3Zm10 18 8-8m-4 4 5 5M14 7l3-3 4-1-1 4-3 3M3 13l8 8m-4-4-5 5m3-7 2-2m2 6 2-2",
  Stats: "M4 20V10h4v10zm6 0V4h4v16zm6 0v-7h4v7z",
  Met: "M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Zm-5 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z",
  Run: "M5 22V4c6-5 9 4 16-1v11c-7 5-10-4-16 1",
};
const sections: { title: keyof typeof symbols; rows: Key[][] }[] = [
  {
    title: "Info",
    rows: [
      ["species", "form"],
      ["types"],
      ["gender", "sprite"],
      ["shiny", "alpha"],
    ],
  },
  {
    title: "Battle",
    rows: [
      ["ability", "nature"],
      ["item", "teraType"],
    ],
  },
  { title: "Stats", rows: [["friendship"]] },
  {
    title: "Met",
    rows: [
      ["met", "metLevel"],
      ["method", "ball"],
      ["origin", "metDate"],
      ["tradedFor"],
      ["gift", "egg"],
    ],
  },
  {
    title: "Run",
    rows: [
      ["status", "linkedTo"],
      // Badges take a full row: several chips need the width.
      ["badges"],
      ["cause"],
      ["mvp", "hidden"],
      ["notes"],
      ["checkpoints", "extra"],
    ],
  },
];

export function pokemonDetails(client: () => Client, setGender: (value: string) => void) {
  const moves = moveInput(client);
  const root = document.querySelector<HTMLElement>("#profile")!;
  const controls = new Map<Exclude<Key, "cause" | "types">, Control>();
  const gender = root.querySelector<HTMLFieldSetElement>("#gender")!;
  const options = Array.from(gender.querySelectorAll("input"));
  const legacy = gender.querySelector("legend span")!;
  for (const option of options) option.onchange = () => setGender(option.value);
  const icon = document.querySelector<HTMLImageElement>("#member-icon")!;
  const dex = document.getElementById("member-dex")!;
  const subtitle = document.querySelector<HTMLElement>("#member-types")!;
  const previews = new Map<DetailKey, HTMLImageElement>();
  function preview(key: DetailKey, image: HTMLImageElement, value: string) {
    const src = fieldSprite(key, value);
    image.hidden = !src;
    if (src && image.getAttribute("src") !== src) image.src = src;
  }
  // One capsule holds both types. Each half keeps its own input, so they still sync separately.
  const types = document.createElement("fieldset");
  types.className = "types";
  const legend = document.createElement("legend");
  legend.textContent = "Types";
  const pair = document.createElement("div");
  types.append(legend, pair);
  const halves = (["type1", "type2"] as const).map((key) => {
    const label = document.createElement("label");
    const title = document.createElement("span");
    title.textContent = labels[key];
    const image = new Image();
    image.alt = "";
    const control = document.createElement("input");
    control.name = key;
    control.maxLength = limit(key);
    label.append(title, image, control);
    pair.append(label);
    controls.set(key, control);
    const paint = (value: string) => {
      const type = value === "None" ? "" : value;
      label.toggleAttribute("data-empty", !type);
      tint(label, type);
      // Custom types have no icon and show a plain dot.
      const src = fieldSprite(key, type);
      image.hidden = !src;
      if (src && image.getAttribute("src") !== src) image.src = src;
    };
    const repaint = () => paint(control.value || control.placeholder);
    control.addEventListener("input", repaint);
    control.addEventListener("blur", repaint);
    return { key, control, paint };
  });
  function field(key: Key, compact = false) {
    if (key === "types") return types;
    if (key === "gender") return gender;
    if (key === "cause") return document.getElementById("cause-field")!;
    const label = document.createElement("label");
    const title = key === "species" ? "Species" : labels[key];
    const control =
      key !== "species" && multiline(key)
        ? document.createElement("textarea")
        : document.createElement("input");
    control.autocomplete = "off";
    control.maxLength = key === "species" ? maxName : limit(key);
    control.name = key;
    if (compact) {
      control.ariaLabel = title;
      control.inputMode = "numeric";
    } else label.textContent = title;
    if (control instanceof HTMLInputElement) {
      if (Object.hasOwn(flags, key)) {
        control.type = "checkbox";
        decorateFlag(label, key);
      }
    } else {
      control.rows = key === "notes" ? 4 : 2;
      if (key === "extra") control.placeholder = "One per line, e.g.\nRibbon — Champion";
    }
    if (key === "item" || key === "ball" || key === "method" || key === "teraType" || key === "linkedTo") {
      const image = new Image();
      image.alt = "";
      image.hidden = true;
      label.className = "sprite-field";
      label.append(image);
      previews.set(key, image);
      if (key === "linkedTo") label.classList.add("linked-field");
      else control.addEventListener("input", () => preview(key, image, control.value));
    }
    label.append(control);
    controls.set(key, control);
    return label;
  }

  const tabs = document.createElement("div");
  const statsHint = document.createElement("small");
  statsHint.className = "stats-hint";
  statsHint.textContent = "Hidden stats are off. You can turn them on in Settings.";
  statsHint.hidden = true;
  tabs.role = "tablist";
  tabs.ariaLabel = "Pokémon information";
  root.append(tabs);
  const pages = sections.map((section, i) => {
    const tab = document.createElement("button");
    tab.type = "button";
    tab.role = "tab";
    const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    icon.setAttribute("viewBox", "0 0 24 24");
    icon.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(icon.namespaceURI, "path");
    path.setAttribute("d", symbols[section.title]);
    icon.append(path);
    tab.append(icon, section.title);
    tab.id = "profile-tab-" + i;
    const panel = document.createElement("div");
    panel.id = "profile-panel-" + i;
    panel.role = "tabpanel";
    panel.setAttribute("aria-labelledby", tab.id);
    tab.setAttribute("aria-controls", panel.id);
    tabs.append(tab);
    tab.onclick = () => activate(i);
    tab.onkeydown = (event) => {
      const last = sections.length - 1;
      let next = i;
      if (event.key === "ArrowRight") next = i === last ? 0 : i + 1;
      else if (event.key === "ArrowLeft") next = i === 0 ? last : i - 1;
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = last;
      else return;
      event.preventDefault();
      activate(next);
      pages[next].tab.focus({ preventScroll: true });
    };
    if (section.title === "Stats") {
      const grid = document.createElement("div");
      grid.className = "stat-grid";
      for (const group of [stats.slice(0, 3), stats.slice(3)]) {
        const block = document.createElement("div");
        block.className = "stat-group";
        for (const title of ["", ...columns]) {
          const cell = document.createElement("span");
          cell.textContent = title;
          cell.dataset.statLabel = title;
          cell.className = "stat-heading";
          block.append(cell);
        }
        for (const stat of group) {
          const row = document.createElement("span");
          row.textContent = stat;
          row.dataset.statLabel = stat;
          block.append(row, ...columns.map((col) => field(`${stat} ${col}`, true)));
        }
        grid.append(block);
      }
      panel.append(grid);
    }
    for (const row of section.rows) {
      const group = document.createElement("div");
      group.className = "profile-row";
      group.append(...row.map((key) => field(key)));
      panel.append(group);
    }
    if (section.title === "Battle") panel.append(moves.root);
    if (section.title === "Stats") panel.append(statsHint);
    root.append(panel);
    return { tab, panel };
  });
  function activate(index: number) {
    pages.forEach(({ tab, panel }, i) => {
      tab.ariaSelected = String(i === index);
      tab.tabIndex = i === index ? 0 : -1;
      panel.inert = i !== index;
    });
  }
  activate(0);

  function show(run: Run, member: Member, partner?: Member) {
    const schema = schemaFor(run);
    const hidden = !showHiddenStats();
    const early = (!run.customGame || !!run.customGame.definition?.dex) && rosterGen(run) < 3;
    if (root.dataset.strict !== schema?.game || root.hasAttribute("data-hide-stats") !== hidden ||
        root.hasAttribute("data-early") !== early) {
      root.toggleAttribute("data-hide-stats", hidden);
      root.toggleAttribute("data-early", early);
      statsHint.hidden = !hidden;
      if (schema) root.dataset.strict = schema.game;
      else delete root.dataset.strict;
      const shows = (key: string) => !schema || schema.fields.some((field) => field === key);
      gender.hidden = !shows("gender");
      const statLabel = (label: string) => {
        if (!schema) return early ? label.replace("IV", "DV").replace("EV", "Stat exp.") : label;
        // The first two generations store one Special DV and one Special experience value.
        if (schema.gen === 1 || (schema.gen === 2 && /^SpA (IV|EV)$/.test(label)))
          label = label.replace("SpA", "Special");
        return label.replace("IV", schema.ivLabel).replace("EV", schema.evLabel);
      };
      for (const [key, control] of controls) {
        const worked = !!schema && derived(schema, key) !== undefined;
        control.parentElement!.hidden = (hidden && isHiddenStat(key)) || (key !== "species" && !shows(key) && !worked);
        if (control.inputMode === "numeric") control.readOnly = worked;
        if (control.inputMode === "numeric") control.ariaLabel = statLabel(key);
      }
      for (const label of root.querySelectorAll<HTMLElement>("[data-stat-label]")) {
        const name = label.dataset.statLabel!;
        label.hidden = (schema?.gen === 1 && name === "SpD") || (hidden && (name === "IV" || name === "EV"));
        label.textContent = statLabel(name);
      }
      types.hidden = halves.every(({ control }) => control.parentElement!.hidden);
      for (const row of root.querySelectorAll<HTMLElement>(".profile-row"))
        row.hidden = !row.querySelector(":scope > :not([hidden])");
    }
    moves.show(run, member);
    const { species, details = {} } = displayMember(run, member);
    selectGender(options, fixedGender(schema, species), details.gender);
    // Preserve earlier free-form entries until the user explicitly replaces or clears them.
    legacy.textContent = options.some((option) => option.checked) ? "" : " · " + details.gender;
    dex.textContent = dexNumber(species, run, details.form);
    dex.hidden = !dex.textContent;
    const [first, second] = typesIn(run, species, rosterGen(run), details.form);
    const caught = run.journal?.find((e) => e.kind === "catch" && e.id === member.id);
    const defaults: Details = {
      type1: first,
      type2: second,
      sprite: species,
      origin: gameName(run),
      met: caught?.step === "Starter" ? starterTown(run) : caught?.step,
      metLevel: caught?.level?.toString(),
      method: caught?.method,
    };
    for (const key of ["type1", "type2", "sprite", "origin", "met", "metLevel", "method"] as const)
      if (controls.get(key)!.placeholder !== (defaults[key] ?? ""))
        controls.get(key)!.placeholder = defaults[key] ?? "";
    const display = { ...defaults, ...details };
    const linked = previews.get("linkedTo")!;
    linked.hidden = !partner;
    if (partner) linked.src = artFor(partner.species, partner.details).icon;
    for (const [key, image] of previews) {
      if (key === "linkedTo") continue;
      const control = controls.get(key)!;
      if (control !== document.activeElement) preview(key, image, display[key] ?? "");
    }
    for (const { key, control, paint } of halves)
      if (control !== document.activeElement) paint(display[key] ?? "");
    const src = artFor(species, details).icon;
    if (icon.getAttribute("src") !== src) icon.src = src;
    subtitle.textContent = [
      [display.type1, display.type2].filter((t) => t && t !== "None").join(" / "),
      details.mvp && "MVP",
      details.shiny && "Shiny",
    ]
      .filter(Boolean)
      .join(" · ");
  }
  return { controls, show };
}
