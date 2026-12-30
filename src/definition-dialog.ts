import { buildPicker } from "./rom/build-panel.ts";
import { randomizerPicker } from "./rom/randomizer-panel.ts";
import { romPicker } from "./rom/panel.ts";
import { buildGame } from "./creator/editor.ts";
import dexExample from "../data/example.dex.game.json" with { type: "json" };
import { fullName } from "./definition-dex.ts";
import example from "../data/example.game.json" with { type: "json" };
import { games, genName, type GameChoice } from "./games.ts";
import { previewDefinition, type GameDefinition } from "./game-definition.ts";
import { maxDefinitionBytes } from "./definition-validation.ts";
import { downloadFile } from "./result.ts";

const element = (tag: string, text: string) => {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
};

function preview(container: HTMLElement, { choice, summary }: ReturnType<typeof previewDefinition>) {
  const def = choice.customGame!.definition!;
  const game = games[def.base];
  const heading = element("div", "");
  heading.className = "definition-title";
  heading.append(element("h3", def.name), element("small", "v" + def.version));
  container.replaceChildren(heading, element("p", [def.mode, def.region, game.name, genName(game.gen),
    def.by && "by " + def.by].filter(Boolean).join(" · ")));
  if (def.notes) container.append(element("p", def.notes));
  const counts = element("dl", "");
  for (const [name, value] of Object.entries({
    Areas: summary.areas, Trainers: summary.trainers, Badges: summary.badges.length, Maps: summary.maps,
  })) {
    const item = element("div", "");
    item.append(element("dt", name), element("dd", String(value)));
    counts.append(item);
  }
  if (def.steps.length) container.append(counts, element("h4", "Starters"),
    element("p", def.starters.map(({ species, level }) => species + " Lv. " + level).join(" · ")));
  const route = element("details", "");
  const list = element("ol", "");
  for (const step of def.steps) {
    const area = "encounters" in step;
    const row = element("li", "");
    const facts = area
      ? [...new Set(step.encounters.map((e) => e.method))]
      : [step.double && "Doubles", step.cap === null ? "No cap" : "Cap " + (step.cap ?? Math.max(...step.team.map((m) => m.level))),
        step.badge && step.badge + " Badge"];
    const team = area ? [...new Set(step.encounters.map((e) => e.species))] :
      step.team.map((m) => m.species + " Lv. " + m.level);
    row.append(element("strong", area ? step.area : step.trainer),
      element("span", [...facts, step.optional && "Optional"].filter(Boolean).join(" · ")),
      element("small", team.join(", ")));
    list.append(row);
  }
  route.append(element("summary", "Route · " + def.steps.length + " stops"), list);
  if (def.steps.length) container.append(route);
  else container.append(element("p", "No guided route. Add catches and locations as you play."));
  if (summary.dex && def.dex) {
    const dex = element("details", "");
    dex.className = "definition-dex";
    const { species, forms, moves, types } = summary.dex;
    const label = summary.dex.mode === "only" ? "Listed species only" : "Changes to " + game.name;
    const count = (n: number, unit: string) => n + " " + unit + (n === 1 ? "" : "s");
    dex.append(element("summary", "Pokédex · " + label),
      element("p", [species + " species", count(forms, "form"), count(moves, "move"), count(types, "type")].join(" · ")));
    const rows = element("ul", "");
    for (const mon of (def.dex.species ?? []).slice(0, 100)) {
      const row = element("li", "");
      row.append(element("strong", (mon.number ? "#" + mon.number + " " : "") + fullName(mon)));
      if (mon.types) row.append(element("span", mon.types.join(" / ")));
      if (mon.abilities?.length) row.append(element("small", mon.abilities.join(" · ")));
      for (const next of mon.evolutions ?? [])
        row.append(element("small", "→ " + [next.species, next.method].filter(Boolean).join(" · ")));
      rows.append(row);
    }
    dex.append(rows);
    if (species + forms > 100) dex.append(element("p", "Showing the first 100 entries."));
    for (const move of def.dex.moves?.slice(0, 100) ?? [])
      dex.append(element("p", [move.name, move.type, move.category, move.power && move.power + " power", move.pp + " PP"]
        .filter(Boolean).join(" · ")));
    for (const { attack, defense, factor } of def.dex.matchups?.slice(0, 100) ?? [])
      dex.append(element("div", attack + " → " + defense + " ×" + factor));
    container.append(dex, element("p", "Strict mode is available in Game."));
  }
  container.append(element("p", "Battle estimates use " + game.name + " mechanics. For custom save records, open Connect game → Layout after starting the run."));
}

export function definitionDialog(initial: GameDefinition | undefined, select: (choice: GameChoice) => void,
  savedGames: () => GameChoice[] = () => []) {
  const dialog = document.querySelector<HTMLDialogElement>("#game-definition")!;
  const get = <T extends HTMLElement = HTMLButtonElement>(selector: string) => dialog.querySelector<T>(selector)!;
  const body = get<HTMLDivElement>(".definition-body");
  const source = get<HTMLTextAreaElement>("textarea");
  const details = get<HTMLDetailsElement>("#definition-json");
  const upload = get<HTMLInputElement>("#definition-upload");
  const message = get<HTMLDivElement>("#definition-error");
  const result = get<HTMLDivElement>("#definition-preview");
  const use = get("#definition-apply");
  const make = get("#definition-build");
  const maker = get<HTMLDivElement>("#definition-maker");
  const title = get("#definition-heading");
  const save = get("#definition-export");
  let choice: GameChoice | undefined;
  let generation = 0;
  const builds = buildPicker(dialog, () => choice ? [choice, ...savedGames()] : savedGames(), select, () => {
    generation++;
    clearRom();
    clearLog();
  });
  function beginFile() {
    reset();
    source.value = "";
    details.open = false;
  }
  const clearLog = randomizerPicker(dialog, () => generation, beginFile, load);
  const clearRom = romPicker(dialog, () => generation, beginFile, load, builds.show);
  function reset() {
    generation++;
    clearRom();
    clearLog();
    builds.clear();
    result.replaceChildren();
    choice = undefined;
    make.textContent = "Build a game";
    save.disabled = use.disabled = true;
    message.hidden = true;
    message.textContent = "";
  }
  function trouble(error: unknown) {
    reset();
    message.hidden = false;
    message.textContent = error instanceof SyntaxError ? "Check the JSON. " + error.message :
      error instanceof Error ? error.message : "Couldn’t read this game file.";
    message.scrollIntoView({ block: "nearest" });
  }
  function load(data: unknown) {
    reset();
    try {
      if (data && typeof data === "object" && "format" in data && data.format === "nuzlocke-game-profile")
        throw Error("This file includes run settings. Open it in Menu → Game profiles.");
      const checked = previewDefinition(data);
      preview(result, checked);
      choice = checked.choice;
      make.textContent = "Edit game";
      save.disabled = use.disabled = false;
      source.value = JSON.stringify(data, null, 2);
      details.open = false;
      body.scrollTop = 0;
    } catch (error) {
      trouble(error);
    }
  }
  function check() {
    try {
      load(JSON.parse(source.value));
    } catch (error) {
      trouble(error);
    }
  }
  let cancel = () => {};
  function finishEditing() {
    cancel = () => {};
    maker.hidden = true;
    maker.replaceChildren();
    delete dialog.dataset.building;
    title.textContent = "ROM hack game file";
    make.focus();
  }
  make.onclick = () => {
    generation++;
    clearRom();
    clearLog();
    builds.clear();
    const initialGame = choice?.customGame?.definition;
    maker.hidden = false;
    dialog.dataset.building = "";
    title.textContent = initialGame ? "Edit game" : "Build a game";
    cancel = buildGame(maker, initialGame, (draft) => {
      finishEditing();
      load(draft);
    }, finishEditing);
  };
  dialog.oncancel = (e) => {
    if (!maker.hidden) {
      e.preventDefault();
      cancel();
    }
  };
  get(".close").onclick = () => maker.hidden ? dialog.close() : cancel();
  get("#definition-choose").onclick = () => upload.click();
  upload.onchange = async () => {
    const file = upload.files?.[0];
    if (!file) return;
    upload.value = "";
    reset();
    source.value = "";
    if (file.size > maxDefinitionBytes) return trouble(Error("Choose a game definition up to 1 MiB."));
    const serial = generation;
    try {
      const bytes = await file.arrayBuffer();
      if (serial !== generation || !dialog.open) return;
      source.value = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      check();
    } catch (error) {
      if (serial === generation && dialog.open) trouble(error);
    }
  };
  get("#definition-dex-example").onclick = () => load(dexExample);
  get("#definition-example").onclick = () => load(example);
  get("#definition-check").onclick = check;
  source.oninput = reset;
  use.onclick = () => {
    if (!choice) return;
    const selected = choice;
    dialog.close();
    select(selected);
  };
  save.onclick = () => {
    const def = choice?.customGame?.definition;
    if (!def) return;
    const pretty = new Blob([JSON.stringify(def, null, 2) + "\n"], { type: "application/json" });
    const file = pretty.size <= maxDefinitionBytes ? pretty : new Blob([JSON.stringify(def)], { type: "application/json" });
    downloadFile(file, def.id + ".game.json");
  };
  dialog.onclose = () => {
    if (!maker.hidden) finishEditing();
    reset();
    source.value = "";
  };
  details.open = false;
  source.value = "";
  reset();
  if (initial) load(initial);
  dialog.showModal();
  body.scrollTop = 0;
}
