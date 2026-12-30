import type { GameDefinition } from "../game-definition.ts";
import { games } from "../games.ts";
import { action, check, el, field, group, hint } from "../creator/fields.ts";
import { inspectRandomizer, scanLog } from "./integration.ts";
import { randomizerFormat, type LogOptions } from "./randomizer.mjs";

export function randomizerPicker(dialog: HTMLDialogElement, serial: () => number, begin: () => void,
  load: (draft: GameDefinition) => void) {
  const host = dialog.querySelector<HTMLElement>("#definition-randomizer")!;
  const block = el("details");
  const status = el("div", "", "log-status");
  status.setAttribute("role", "status");
  const picker = el("input");
  picker.type = "file";
  picker.accept = ".log,.txt,text/plain";
  picker.id = "randomizer-log";
  picker.ariaLabel = "Randomizer log";
  picker.hidden = true;
  const choose = action("Choose log…", () => picker.click());
  const form = el("div", "", "log-form");
  block.append(el("summary", "Read a randomizer log · Gen III"),
    hint("Universal Pokémon Randomizer ZX 4.6.1 · English Ruby, Sapphire, Emerald, FireRed or LeafGreen. Your log stays on this device. The preview can reveal spoilers."),
    choose, picker, form);
  host.replaceChildren(block, status);

  function clear() {
    choose.disabled = false;
    form.replaceChildren();
    status.replaceChildren();
  }
  function problem(e: unknown) {
    status.replaceChildren(el("p", e instanceof Error ? e.message : "Check the randomizer log.", "rom-warning"));
    status.scrollIntoView({ block: "nearest" });
  }
  function select(text: string) {
    const { base, counts, trainers } = scanLog(text);
    const options: LogOptions = {};
    const sections = el("fieldset");
    sections.append(el("legend", games[base].name + " · Choose data"));
    for (const [key, label] of [
      ["traits", "Stats, types and abilities"], ["evolutions", "Evolution targets"],
      ["movesets", "Level moves"], ["encounters", "Wild encounter tables"],
    ] as const) {
      if (counts[key]) sections.append(check(label + " · " + counts[key], true, on => options[key] = on));
    }
    if (counts.starters) sections.append(hint("Routes use the " + counts.starters + " starters in this log at Lv. 5."));
    form.append(sections);
    const selected = new Map<number, string>();
    if (trainers.length) {
      const extra = el("details");
      const search = el("input");
      search.type = "search";
      search.placeholder = "Name or trainer number";
      search.autocomplete = "off";
      const choices = el("select");
      const picks = el("div", "", "log-picks");
      const add = action("Add team", () => {
        if (!choices.value) return;
        selected.set(Number(choices.value), choices.selectedOptions[0].text);
        refresh();
      });
      function refresh() {
        const query = search.value.toLowerCase().trim();
        choices.replaceChildren();
        for (const { id, name, size } of trainers) {
          const label = "#" + id + " · " + name;
          if (selected.has(id) || !label.toLowerCase().includes(query)) continue;
          const option = new Option(label + " · " + size + " Pokémon", String(id));
          option.disabled = size < 1 || size > 6;
          choices.add(option);
        }
        add.disabled = !choices.value;
        if (!choices.length) choices.add(new Option("No more matches", ""));
        picks.replaceChildren(...Array.from(selected, ([id, label]) => {
          const remove = action("Remove", () => { selected.delete(id); refresh(); }, "Remove team #" + id);
          return group(el("span", label), remove);
        }));
      }
      search.oninput = refresh;
      choices.onchange = () => add.disabled = !choices.value;
      refresh();
      extra.append(el("summary", "Trainer teams · " + trainers.length), hint("Add the battles you want in order. You can move them between areas in Edit game."),
        field("Find a trainer", search), field("Trainer team", choices), add, picks);
      form.append(extra);
    }
    const preview = action("Preview randomizer game", () => {
      try {
        const result = inspectRandomizer(text, { ...options, trainers: [...selected.keys()] });
        load(result.definition);
        block.open = false;
        const notes = el("details");
        notes.append(el("summary", "Review import notes · " + result.warnings.length),
          ...result.warnings.map(w => el("p", w, "rom-warning")));
        status.replaceChildren(el("strong", games[base].name + " · ZX " + result.version),
          hint("Check the route and version in Edit game. The seed and settings stay out of the game file."),
          ...(result.warnings.length ? [notes] : []));
        status.scrollIntoView({ block: "nearest" });
      } catch (e) { problem(e); }
    });
    preview.classList.add("primary");
    form.append(preview);
  }

  picker.onchange = async () => {
    const file = picker.files?.[0];
    picker.value = "";
    if (!file) return;
    begin();
    choose.disabled = true;
    const turn = serial();
    try {
      if (file.size > randomizerFormat.maxBytes) throw Error("Choose a text log up to 4 MiB.");
      const bytes = await file.arrayBuffer();
      if (!dialog.open || serial() !== turn) return;
      select(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch (e) {
      if (dialog.open && serial() === turn) problem(e);
    } finally {
      if (turn === serial()) choose.disabled = false;
    }
  };
  return clear;
}
