import evolutions from "../reference/evolutions.json" with { type: "json" };
import names from "../reference/pokemon.json" with { type: "json" };
import art from "virtual:roster-art";
import type { Run, Member } from "./run.ts";
import { openPartySlot, searchKey, validName } from "./utils/pokemon.ts";
import { maxRoster } from "./library.ts";

const species = names.map((name, i) => ({ name, key: searchKey(name), number: i + 1 }));

// Fill missing lines in the archived table without changing the source snapshot.
const nextSpecies: Record<string, string[]> = {
  ...evolutions,
  Bonsly: ["Sudowoodo"],
  Poipole: ["Naganadel"],
  Poltchageist: ["Sinistcha"],
};

function evolutionOptions(species: string) {
  return Object.hasOwn(nextSpecies, species) ? nextSpecies[species] : [];
}

function evolutionMenu(evolve: (species: string) => void, custom: () => void) {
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
    const key = JSON.stringify([run.id, run.deleted, member?.id, member?.species]);
    if (previous === key) return;
    previous = key;
    dismiss();
    if (!member) return;
    const options = evolutionOptions(member.species);
    const branch = options.length > 1;
    button.popoverTargetElement = branch ? menu : null;
    button.ariaHasPopup = branch ? "menu" : options.length ? null : "dialog";
    button.onclick = branch
      ? null
      : (event) => {
          // A single evolution can itself lead to a branch. Don't open that second menu.
          event.preventDefault();
          if (options.length) evolve(options[0]);
          else custom();
        };
    button.dataset.tooltip = branch
      ? "Choose evolution"
      : options.length
        ? "Evolve into " + options[0]
        : "Choose a custom evolution";
    if (!branch) return;
    menu.replaceChildren(
      ...options.map((name, index) => {
        const row = document.createElement("button");
        row.type = "button";
        row.role = "menuitem";
        row.tabIndex = -1;
        row.autofocus = index === 0;
        const icon = new Image();
        icon.alt = "";
        icon.src = art[name].icon;
        row.append(icon, name);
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
  add: (species: string, destination: string) => boolean,
) {
  const trigger = document.querySelector<HTMLButtonElement>("#add-pokemon")!;
  const dialog = document.querySelector<HTMLDialogElement>("#pokemon-dialog")!;
  const search = dialog.querySelector("input")!;
  const destination = dialog.querySelector("select")!;
  const results = dialog.querySelector<HTMLElement>("#pokemon-results")!;
  const heading = dialog.querySelector("h2")!;
  let source: Member | undefined;
  let matches = species;
  let runId = "";

  const custom = dialog.querySelector<HTMLButtonElement>("#custom-species")!;
  function choose(name: string) {
    const run = current();
    if (run.id !== runId || run.deleted) return dialog.close();
    if (source) {
      if (selected().id === source.id && selected().species === source.species) evolve(name);
      dialog.close();
    } else if (add(name, destination.value)) dialog.close();
  }
  custom.onclick = () => choose(search.value.trim());

  function more() {
    const start = results.childElementCount;
    const batch = document.createDocumentFragment();
    for (const { name, number } of matches.slice(start, start + 60)) {
      const button = document.createElement("button");
      button.ariaLabel = name;
      const image = new Image();
      image.src = art[name].icon;
      image.alt = "";
      const label = document.createElement("small");
      label.textContent = "#" + String(number).padStart(3, "0");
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
    if (source) {
      matches = key ? matches.filter((entry) => entry.name !== source!.species) : [];
    }
    const name = search.value.trim();
    custom.hidden =
      !validName(name) ||
      name === source?.species ||
      names.some((n) => n.toLowerCase() === name.toLowerCase()) ||
      /^#?\d+$/.test(name);
    custom.textContent = (source ? "Evolve into “" : "Add custom Pokémon “") + name + "”";
    results.replaceChildren();
    results.scrollTop = 0;
    if (!matches.length)
      results.textContent =
        source && !search.value.trim()
          ? "No further evolution. Search for a custom species."
          : "No Pokémon found";
    else more();
  }

  results.onscroll = () => {
    if (results.scrollTop + results.clientHeight >= results.scrollHeight - 180) more();
  };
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
    const full = !openPartySlot(run.members);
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
  function open(member?: Member) {
    source = member;
    dialog.classList.toggle("evolving", !!member);
    destination.hidden = !!member;
    heading.textContent = member ? "Evolve " + member.species : "Add New Pokémon";
    search.placeholder = member ? "Search all Pokémon" : "Name or Pokédex number";
    const run = current();
    runId = run.id;
    destinations(run);
    search.value = "";
    filter();
    dialog.showModal();
    search.focus();
  }
  trigger.onclick = () => open();
  const showEvolution = evolutionMenu(evolve, () => open(selected()));
  return (run: Run) => {
    showEvolution(run, selected());
    trigger.disabled = run.members.length >= maxRoster;
    if (!dialog.open) return;
    if (run.id !== runId || run.deleted) return dialog.close();
    if (source) {
      if (selected().id !== source.id || selected().species !== source.species) dialog.close();
      return;
    }
    if (trigger.disabled) return dialog.close();
    const value = destination.value;
    destinations(run);
    if (Array.from(destination.options).some((o) => o.value === value && !o.disabled))
      destination.value = value;
  };
}
