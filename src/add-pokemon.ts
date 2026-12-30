import { askCatch, catchPrompt, type CatchProfile } from "./catch-dialog.ts";
import { dexLimits, genName } from "./games.ts";
import { availableEvolutions, schemaFor } from "./game-schema.ts";
import names from "../data/core/pokemon.json" with { type: "json" };
import { definitionDex } from "./definition-dex.ts";
import { hackData } from "./hacks.ts";
import { artFor } from "./appearance.ts";
import { dexIndex, rosterNames } from "./dex.ts";
import type { Run, Member } from "./run.ts";
import { openPartySlot, searchKey, validName } from "./utils/pokemon.ts";
import { maxRoster } from "./library.ts";

type Choice = { name: string; key: string; number?: number };

function evolutionMenu(evolve: (species: string) => void) {
  const button = document.querySelector<HTMLButtonElement>("#evolve")!;
  const menu = document.querySelector<HTMLElement>("#evolutions")!;
  let previous = "";
  menu.onbeforetoggle = (event) => {
    if (event.newState !== "open") return;
    const rect = button.getBoundingClientRect();
    const above = rect.top - 12;
    const below = innerHeight - rect.bottom - 12;
    const up = below < menu.childElementCount * 36 + 10 && above > below;
    menu.style.left = Math.max(8, rect.right - 172) + "px";
    menu.style.maxHeight = (up ? above : below) + "px";
    menu.style.top = up ? "auto" : rect.bottom + 4 + "px";
    menu.style.bottom = up ? innerHeight - rect.top + 4 + "px" : "auto";
  };
  menu.onkeydown = (event) => {
    const rows = Array.from(menu.querySelectorAll("button"));
    const index = rows.indexOf(event.target as HTMLButtonElement);
    let next: number;
    if (event.key === "ArrowDown") next = (index + 1) % rows.length;
    else if (event.key === "ArrowUp") next = (index + rows.length - 1) % rows.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = rows.length - 1;
    else return;
    event.preventDefault();
    rows[next].focus();
  };
  menu.addEventListener("focusout", (event) => {
    const next = event.relatedTarget;
    if (next instanceof Node && next !== button && !menu.contains(next)) dismiss();
  });
  const dismiss = () => {
    if (menu.matches(":popover-open")) menu.hidePopover();
  };
  window.addEventListener("resize", dismiss);
  document.addEventListener(
    "scroll",
    (e) => {
      if (e.target !== menu) dismiss();
    },
    true,
  );

  return (run: Run, member?: Member) => {
    const key = JSON.stringify([run.id, run.deleted, member?.id, member?.species, member?.details?.form, run.game, run.gameVersion, run.strict]);
    if (previous === key) return;
    previous = key;
    dismiss();
    const options = member ? availableEvolutions(run, member) : [];
    const methods = member && hackData(run.game)?.evolutions?.(member.species, member.details?.form);
    const evolutions = member && definitionDex(run)?.row(member.species, member.details?.form)?.evolutions;
    const hint = (name: string) => evolutions?.find((e) => e.species === name)?.method ?? methods?.find(([target]) => target === name)?.[1];
    const branch = options.length > 1;
    button.hidden = !options.length;
    button.popoverTargetElement = branch ? menu : null;
    button.ariaHasPopup = branch ? "menu" : null;
    button.onclick = null;
    if (!options.length) return;
    if (!branch) {
      button.dataset.tooltip = ["Evolve into " + options[0], hint(options[0])].filter(Boolean).join(" · ");
      button.onclick = (event) => {
        // A single evolution can itself lead to a branch. Don't open that second menu.
        event.preventDefault();
        evolve(options[0]);
      };
      return;
    }
    button.dataset.tooltip = "Choose evolution";
    menu.replaceChildren(
      ...options.map((name, index) => {
        const row = document.createElement("button");
        row.type = "button";
        row.role = "menuitem";
        row.tabIndex = -1;
        row.autofocus = index === 0;
        const icon = new Image();
        icon.alt = "";
        icon.src = artFor(name).icon;
        row.append(icon, name);
        const method = hint(name);
        if (method) row.append(" · " + method);
        row.onclick = () => {
          dismiss();
          button.focus({ preventScroll: true });
          evolve(name);
        };
        return row;
      }),
    );
  };
}

export function addPokemon(
  current: () => Run,
  selected: () => Member,
  evolve: (species: string) => void,
  add: (species: string, destination: string, profile?: CatchProfile) => boolean,
) {
  const trigger = document.querySelector<HTMLButtonElement>("#add-pokemon")!;
  const dialog = document.querySelector<HTMLDialogElement>("#pokemon-dialog")!;
  const search = dialog.querySelector("input")!;
  const destination = dialog.querySelector("select")!;
  const scope = dialog.querySelector<HTMLElement>("#roster-scope")!;
  const includeAll = scope.querySelector("input")!;
  const results = dialog.querySelector<HTMLElement>("#pokemon-results")!;
  let species: Choice[] = [];
  let matches: Choice[] = [];
  let runId = "";
  let gameVersion = "";

  const custom = dialog.querySelector<HTMLButtonElement>("#custom-species")!;
  function choose(name: string) {
    const run = current();
    if (run.id !== runId || run.gameVersion !== gameVersion || run.deleted) return dialog.close();
    const box = destination.value;
    function save(profile?: CatchProfile) {
      const now = current();
      if (!dialog.open || now.id !== run.id || now.gameVersion !== run.gameVersion || now.deleted) return false;
      if (!add(name, box, profile)) return false;
      dialog.close();
      return true;
    }
    if (catchPrompt()) askCatch({ run, species: name, level: 1, save });
    else save();
  }
  custom.onclick = () => choose(search.value.trim());

  function more() {
    const start = results.childElementCount;
    const batch = document.createDocumentFragment();
    for (const { name, number } of matches.slice(start, start + 60)) {
      const button = document.createElement("button");
      button.ariaLabel = name;
      const image = new Image();
      image.src = artFor(name).icon;
      image.alt = "";
      const label = document.createElement("small");
      label.textContent = number ? "#" + String(number).padStart(3, "0") : "";
      button.append(image, name, label);
      button.onclick = () => choose(name);
      batch.append(button);
    }
    results.append(batch);
  }

  function filter() {
    const key = searchKey(search.value);
    matches = /^\d+$/.test(key)
      ? species.filter((entry) => entry.number === Number(key))
      : species.filter((entry) => entry.key.includes(key));
    if (!key && search.value.trim()) matches = [];
    const schema = schemaFor(current());
    const gen = current().customGame?.gen;
    if (gen && !includeAll.checked) matches = matches.filter((m) => !m.number || m.number <= dexLimits[gen - 1]);
    const name = search.value.trim();
    custom.hidden =
      !!schema ||
      !validName(name) ||
      species.some((entry) => entry.key === key) ||
      /^#?\d+$/.test(name);
    custom.textContent = "Add custom Pokémon “" + name + "”";
    results.replaceChildren();
    results.scrollTop = 0;
    if (!matches.length) results.textContent = "No Pokémon found";
    else more();
  }

  results.onscroll = () => {
    if (results.scrollTop + results.clientHeight >= results.scrollHeight - 180) more();
  };
  includeAll.onchange = filter;
  search.oninput = filter;
  search.onkeydown = (event) => {
    if (event.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      dialog.close();
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (!matches.length && !custom.hidden) return custom.click();
      const key = searchKey(search.value);
      const i = matches.findIndex((entry) => entry.key === key);
      (results.children[Math.max(0, i)] as HTMLButtonElement | undefined)?.click();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      results.querySelector("button")?.focus();
    }
  };
  results.onkeydown = (event) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const row = event.target as HTMLButtonElement;
    const next = event.key === "ArrowDown" ? row.nextElementSibling : row.previousElementSibling;
    if (next instanceof HTMLButtonElement) next.focus();
    else if (event.key === "ArrowUp") search.focus();
  };
  dialog.querySelector("button")!.onclick = () => dialog.close();
  let previous = "";
  function destinations(run: Run) {
    const full = !openPartySlot(run.members, run.partySize);
    const signature = JSON.stringify([full, run.boxes]);
    if (dialog.open && signature === previous) return;
    previous = signature;
    const party = new Option("Party", "party");
    if (full) {
      party.disabled = true;
      party.text = "Party (full)";
    }
    destination.replaceChildren(party, ...run.boxes.map((box) => new Option(box.name, box.id)));
  }
  trigger.onclick = () => {
    const run = current();
    runId = run.id;
    gameVersion = run.gameVersion;
    const gen = run.customGame?.gen;
    species = rosterNames(run, schemaFor(run)).map((name) => ({ name, key: searchKey(name), number: dexIndex(name, run) }));
    scope.hidden = !gen || dexLimits[gen - 1] >= names.length;
    includeAll.checked = false;
    if (gen) scope.querySelector("span")!.textContent = "Include Pokémon after " + genName(gen);
    destinations(run);
    search.value = "";
    filter();
    dialog.showModal();
    search.focus();
  };
  const showEvolution = evolutionMenu(evolve);
  return (run: Run) => {
    showEvolution(run, selected());
    trigger.disabled = run.members.length >= maxRoster;
    if (!dialog.open) return;
    if (run.id !== runId || run.gameVersion !== gameVersion || run.deleted || trigger.disabled)
      return dialog.close();
    const value = destination.value;
    destinations(run);
    if (Array.from(destination.options).some((o) => o.value === value && !o.disabled))
      destination.value = value;
  };
}
