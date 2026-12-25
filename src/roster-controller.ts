import { artFor } from "./appearance.ts";
import { memberPosition } from "./positions.ts";
import { locations } from "./locations.ts";
import { displayMember } from "./game-schema.ts";
import { memberLabel } from "./utils/pokemon.ts";
import { rosterSearch } from "./roster-search.ts";
import type { Member, Run } from "./run.ts";
import type { Client } from "./sync.ts";

export function rosterController(client: () => Client, selectMember: (id: string) => void) {
  const buttons = new Map<string, HTMLButtonElement>();
  const picker = locations(buttons, client);
  const search = rosterSearch(document.querySelector<HTMLElement>("#picker")!, buttons, selectMember);
  let previous: Run | undefined;
  let selected = 0;
  let selectedId = "";

  function rosterButton(id: string, species: string) {
    const button = document.createElement("button");
    button.dataset.member = id;
    const image = new Image();
    image.alt = species;
    const speciesCell = document.createElement("span");
    speciesCell.ariaHidden = "true";
    speciesCell.dataset.value = species;
    button.append(image, speciesCell);
    button.dataset.species = species;
    button.onclick = () => selectMember(id);
    return button;
  }

  function refreshButton(member: Member) {
    const { id, species } = member;
    if (buttons.get(id)?.dataset.species !== species)
      buttons.set(id, rosterButton(id, species));
    const button = buttons.get(id)!;
    const image = button.querySelector("img")!;
    const src = artFor(species, member.details).icon;
    if (image.getAttribute("src") !== src) image.src = src;
    const label = memberLabel(member);
    if (button.dataset.tooltip !== label) {
      button.dataset.tooltip = label;
      button.dataset.label = member.name;
      button.dataset.level = "Lv. " + member.level;
    }
  }

  function show(run: Run) {
    const oldSelection = selected;
    if (previous?.id !== run.id)
      selectedId = run.members.find((m) => m.slot === 1)?.id ?? run.members[0]?.id ?? "";
    selected = Math.max(0, memberPosition(run.members, selectedId));
    let locationsChanged = previous?.members.length !== run.members.length;
    let namesChanged = locationsChanged;
    // changedRun copies only edited members. Unchanged rows need no DOM reads,
    // even on a transition from optimistic to locally saved to confirmed.
    for (let i = 0; i < run.members.length; i++) {
      const member = run.members[i];
      const old = previous?.members[i];
      if (member !== old || previous?.strict !== run.strict) {
        namesChanged ||= old?.id !== member.id || old.name !== member.name;
        locationsChanged ||=
          old?.id !== member.id ||
          old.species !== member.species ||
          old.slot !== member.slot ||
          old.box !== member.box;
        refreshButton(displayMember(run, member));
      } else if (selected === oldSelection || (i !== oldSelection && i !== selected)) continue;
      const pressed = String(i === selected);
      const button = buttons.get(member.id)!;
      if (button.ariaPressed !== pressed) button.ariaPressed = pressed;
    }
    if (locationsChanged) {
      for (const id of buttons.keys())
        if (memberPosition(run.members, id) < 0) buttons.delete(id);
    }
    previous = run;
    return { selected, namesChanged, locationsChanged };
  }

  return {
    picker, show, search,
    select(id: string) { selectedId = id; },
    reveal(id: string) { buttons.get(id)?.scrollIntoView({ block: "nearest" }); },
    // Open its box and scroll the boxes to it, leaving the rest of the page in place.
    showInBoxes(id: string) {
      const button = buttons.get(id);
      const list = button?.closest("#picker");
      if (!button || !list) return;
      button.closest("details")!.open = true;
      const [row, area] = [button.getBoundingClientRect(), list.getBoundingClientRect()];
      if (row.top < area.top) list.scrollTop -= area.top - row.top;
      else if (row.bottom > area.bottom) list.scrollTop += row.bottom - area.bottom;
    },
  };
}
