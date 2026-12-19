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
const sections: { title: string; rows: Key[][] }[] = [
  {
    title: "Info",
    rows: [
      ["species", "form"],
      ["type1", "type2"],
      ["gender", "number"],
      ["sprite"],
      ["shiny", "alpha"],
    ],
  },
  {
    title: "Battle",
    rows: [
      ["ability", "nature"],
      ["item", "teraType"],
      ["move1", "move2"],
      ["move3", "move4"],
      ["extraMoves"],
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
      ["badges", "deathDate"],
      ["mvp", "hidden"],
      ["notes"],
      ["checkpoints", "extra"],
    ],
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

  const tabs = document.createElement("div");
  tabs.role = "tablist";
  tabs.ariaLabel = "Pokémon information";
  root.append(tabs);
  const pages = sections.map((section, i) => {
    const tab = document.createElement("button");
    tab.type = "button";
    tab.role = "tab";
    tab.textContent = section.title;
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
      pages[next].tab.focus();
    };
    if (section.title === "Stats") {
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
    return { tab, panel };
  });
  function activate(index: number) {
    pages.forEach(({ tab, panel }, i) => {
      tab.ariaSelected = String(i === index);
      tab.tabIndex = i === index ? 0 : -1;
      panel.hidden = i !== index;
    });
  }
  activate(0);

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
