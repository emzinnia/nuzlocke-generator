import { el, action, hint } from "./fields.ts";
import { basics, route } from "./route.ts";
import { maps } from "./map.ts";
import { moves, pokedex, types } from "./dex.ts";
import { checkDefinition, type GameDefinition } from "../game-definition.ts";
import { fullName, type DefinitionDex } from "../definition-dex.ts";
import { moveChoices } from "../move-catalog.ts";
import { games } from "../games.ts";
import national from "../../data/core/pokemon.json" with { type: "json" };
import charts from "../../data/generated/matchups.json" with { type: "json" };
import { gameDraft } from "./template.ts";

function options(id: string, list: string[]) {
  const choices = el("datalist");
  choices.id = "maker-" + id;
  choices.append(...[...new Set(list)].map(s => new Option(s, s)));
  return choices;
}

// The builder can show empty sections. Leave empty optional tables out of
// the portable file while preserving an explicit, meaningful [] on a Pokémon.
function content(def: GameDefinition, dex: DefinitionDex) {
  const game = structuredClone(def);
  const tables = structuredClone(dex);
  for (const key of ["species", "moves", "items", "matchups", "types"] as const) {
    if (!tables[key]?.length) delete tables[key];
  }
  if (tables.mode === "only" || Object.keys(tables).length > 1) {
    game.dex = tables;
    game.schema = 2;
  } else {
    delete game.dex;
    game.schema = 1;
  }
  if (!game.maps?.length) delete game.maps;
  checkDefinition(game);
  return game;
}

export function buildGame(root: HTMLElement, initial: GameDefinition | undefined,
  preview: (draft: GameDefinition) => void, back: () => void) {
  const def = structuredClone(initial ?? gameDraft);
  const dex = def.dex ?? { mode: "extend" } as DefinitionDex;
  const sections = {
    Game: () => basics(def), Route: () => route(def), Maps: () => maps(def),
    Pokédex: () => pokedex(dex), Moves: () => moves(dex), Types: () => types(dex),
  };
  type Tab = keyof typeof sections;
  const tabs = el("div", "", "maker-tabs");
  tabs.setAttribute("role", "group");
  tabs.setAttribute("aria-label", "Edit game sections");
  const pane = el("div", "", "maker-pane");
  const error = el("div", "", "maker-error");
  error.role = "alert";
  error.hidden = true;
  let dirty = false;
  const clear = () => { error.hidden = true; dirty = true; };
  pane.oninput = clear;
  pane.onclick = e => { if ((e.target as Element).closest("button")) clear(); };
  const lists = el("div");
  const tip = hint("This draft stays in this window. Preview it to download the file or use it in a run.");
  const footer = el("div", "", "form-actions");
  const check = action("Preview game", () => {
    try {
      preview(content(def, dex));
    } catch (e) {
      error.textContent = e instanceof Error ? e.message : "Check the highlighted game data.";
      error.hidden = false;
    }
  });
  check.className = "primary";
  const discard = el("div", "", "maker-discard");
  discard.hidden = true;
  const resume = action("Keep editing", () => {
    discard.hidden = true;
    footer.hidden = false;
    leave.focus();
  });
  const actions = el("div");
  actions.append(resume, action("Discard draft", back));
  discard.append(el("p", "Leave without keeping these changes?"), actions);
  function close() {
    if (!dirty) return back();
    discard.hidden = false;
    footer.hidden = true;
    resume.focus();
  }
  const leave = action("Cancel", close);
  footer.append(leave, check);

  const buttons = new Map<Tab, HTMLButtonElement>();
  function open(key: Tab) {
    for (const [name, btn] of buttons) btn.ariaPressed = String(key === name);
    const gen = games[def.base].gen;
    const species = dex.species?.map(fullName) ?? [];
    lists.replaceChildren(
      options("species", dex.mode === "only" ? species : [...species, ...national]),
      options("methods", ["Grass", "Surf", "Old Rod", "Good Rod", "Super Rod", "Gift", "Trade", "Static", "Cave"]),
      options("types", [...Object.keys(charts[gen === 1 ? 1 : gen < 6 ? 2 : 6]), ...(dex.types ?? []).map(t => t.name)]),
      options("moves", [...(dex.moves ?? []).map(m => m.name), ...moveChoices(gen).map(m => m.value)]),
    );
    pane.replaceChildren(sections[key]());
    pane.scrollTop = 0;
  }
  for (const key of Object.keys(sections) as Tab[]) {
    const btn = action(key, () => open(key));
    buttons.set(key, btn);
    tabs.append(btn);
  }
  root.replaceChildren(tabs, tip, pane, error, discard, footer, lists);
  open("Game");
  pane.querySelector("input")?.focus();
  return close;
}
