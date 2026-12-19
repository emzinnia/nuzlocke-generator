import speciesData from "../reference/species.json";
import forms from "../reference/forms.json";
import movesByType from "../reference/movesByType.json";
import abilities from "../reference/abilities.json";
import items from "../reference/items.json";
import natures from "../reference/natures.json";
import balls from "../reference/pokeballs.json";
import locations from "../reference/locations.json";
import { games } from "./games.ts";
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

const types = [...Object.keys(movesByType), "Stellar"];
const species = Object.keys(speciesData);
const moves = [...new Set(Object.values(movesByType).flat())].sort();
const suggestions = {
  species,
  sprite: species,
  form: Object.keys(forms).sort((a, b) => Number(a.length === 1) - Number(b.length === 1)),
  gender: ["Female", "Male", "Genderless", "Unknown"],
  type1: types,
  type2: ["None", ...types],
  teraType: types,
  nature: natures,
  ability: abilities,
  item: items,
  move1: moves,
  move2: moves,
  move3: moves,
  move4: moves,
  met: [...new Set(Object.values(locations.locations).flat())],
  origin: Object.values(games).map((g) => g.name),
  ball: balls.map((b) => (b === "poke" ? "Poké Ball" : b[0].toUpperCase() + b.slice(1) + " Ball")),
  method: ["Starter", "Grass", "Surf", "Fishing", "Gift", "Trade", "Hatched", "Static"],
};
type Key = DetailKey | "species";
type Control = HTMLInputElement | HTMLTextAreaElement;
type Section = {
  title: string;
  rows: Key[][];
  summary: (d: Details) => string;
};
const join = (...items: (string | undefined)[]) => items.filter(Boolean).join(" · ");
const sections: Section[] = [
  {
    title: "Identity",
    rows: [
      ["species"],
      ["form", "gender"],
      ["type1", "type2"],
      ["sprite", "number"],
      ["shiny", "alpha"],
    ],
    summary: (d) => join(d.form, d.gender, d.shiny && "Shiny", d.alpha && "Alpha"),
  },
  {
    title: "Battle",
    rows: [["ability"], ["item"], ["nature", "teraType"], ["friendship"]],
    summary: (d) => join(d.ability, d.item, d.nature),
  },
  {
    title: "Moves",
    rows: [["move1"], ["move2"], ["move3"], ["move4"], ["extraMoves"]],
    summary: (d) => join(d.move1, d.move2, d.move3, d.move4, d.extraMoves),
  },
  { title: "Stats", rows: [], summary: (d) => join(...stats.map((s) => d[`${s} Stat`])) },
  {
    title: "Encounter",
    rows: [
      ["met"],
      ["metLevel", "method"],
      ["ball"],
      ["origin"],
      ["metDate"],
      ["tradedFor"],
      ["gift", "egg"],
    ],
    summary: (d) => join(d.met, d.metLevel && "Lv. " + d.metLevel, d.method),
  },
  {
    title: "Run & notes",
    rows: [
      ["mvp", "hidden"],
      ["status"],
      ["linkedTo"],
      ["badges"],
      ["checkpoints"],
      ["deathDate"],
      ["notes"],
      ["extra"],
    ],
    summary: (d) => join(d.mvp && "MVP", d.hidden && "Hidden", d.status, d.notes, d.extra),
  },
];

// Keep a single native list per vocabulary. Only materialize it when someone uses it.
const lists = new Map<string[], HTMLDataListElement>();
function suggest(input: HTMLInputElement, values: string[]) {
  let list = lists.get(values);
  if (!list) {
    list = document.createElement("datalist");
    list.id = "suggest-" + lists.size;
    lists.set(values, list);
    document.body.append(list);
  }
  input.setAttribute("list", list.id);
  input.addEventListener(
    "focus",
    () => {
      if (!list.children.length) list.append(...values.map((value) => new Option(value)));
    },
    { once: true },
  );
}

export function pokemonDetails() {
  const root = document.querySelector<HTMLElement>("#profile")!;
  const controls = new Map<Key, Control>();
  const icon = document.querySelector<HTMLImageElement>("#member-icon")!;
  const subtitle = document.querySelector<HTMLElement>("#member-types")!;
  function field(key: Key, compact = false) {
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
        label.className = "flag";
      } else if (Object.hasOwn(suggestions, key))
        suggest(control, suggestions[key as keyof typeof suggestions]);
    } else {
      control.rows = key === "notes" ? 4 : 2;
      if (key === "extra") control.placeholder = "One per line, e.g.\nRibbon — Champion";
    }
    label.append(control);
    controls.set(key, control);
    return label;
  }

  const summaries = sections.map((section) => {
    const panel = document.createElement("details");
    const summary = document.createElement("summary");
    const hint = document.createElement("small");
    summary.append(section.title, hint);
    panel.append(summary);
    if (!section.rows.length) {
      const grid = document.createElement("div");
      grid.className = "stat-grid";
      for (const title of ["", ...columns]) {
        const cell = document.createElement("span");
        cell.textContent = title;
        grid.append(cell);
      }
      for (const stat of stats) {
        const row = document.createElement("span");
        row.textContent = stat;
        grid.append(row, ...columns.map((col) => field(`${stat} ${col}`, true)));
      }
      panel.append(grid);
    }
    for (const row of section.rows) {
      const group = document.createElement("div");
      group.className = "profile-row";
      group.append(...row.map((key) => field(key)));
      panel.append(group);
    }
    root.append(panel);
    return hint;
  });

  function show(run: Run, member: Member) {
    const { species, details = {} } = member;
    const reference: Record<string, { types: string[] }> = speciesData;
    const [first, second] = Object.hasOwn(reference, species) ? reference[species].types : [];
    const caught = run.journal?.find((e) => e.kind === "catch" && e.id === member.id);
    const defaults: Details = {
      type1: first,
      type2: second,
      sprite: species,
      origin: games[run.game].name,
      met: caught?.step === "Starter" ? "Pallet Town" : caught?.step,
      metLevel: caught?.level?.toString(),
      method: caught?.method,
    };
    for (const key of ["type1", "type2", "sprite", "origin", "met", "metLevel", "method"] as const)
      if (controls.get(key)!.placeholder !== (defaults[key] ?? ""))
        controls.get(key)!.placeholder = defaults[key] ?? "";
    const display = { ...defaults, ...details };
    const src = artFor(species, details).icon;
    if (icon.getAttribute("src") !== src) icon.src = src;
    subtitle.textContent = join(
      [display.type1, display.type2].filter((t) => t && t !== "None").join(" / "),
      details.mvp && "MVP",
      details.shiny && "Shiny",
    );
    summaries.forEach((hint, i) => (hint.textContent = sections[i].summary(display)));
  }
  return { controls, show };
}
