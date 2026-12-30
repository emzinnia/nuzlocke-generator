import { artFor } from "./appearance.ts";
import { hasHiddenStats, showHiddenStats } from "./hidden-stats.ts";
import type { Run } from "./run.ts";
import { maxRoster, openPartySlot, partyLimit, partyMembers } from "./utils/pokemon.ts";
import type { Pasted } from "./showdown.ts";
import "./showdown-dialog.css";

export function showdownDialog(host: {
  run: () => Run;
  add: (pokemon: Pasted, destination: string) => string | undefined;
  select: (id: string) => void;
}) {
  const dialog = document.querySelector<HTMLDialogElement>("#showdown")!;
  const form = dialog.querySelector("form")!;
  const text = dialog.querySelector("textarea")!;
  const list = dialog.querySelector("#showdown-found")!;
  const destination = dialog.querySelector("select")!;
  const spill = dialog.querySelector("small")!;
  const copy = dialog.querySelector<HTMLButtonElement>("#copy-showdown")!;
  const error = dialog.querySelector<HTMLElement>("[role=alert]")!;
  const submit = dialog.querySelector<HTMLButtonElement>("[type=submit]")!;
  // The parser's tables load the first time someone opens this.
  let reader: typeof import("./showdown.ts") | undefined;
  let found: Pasted[] = [];
  let runId = "";

  function refresh() {
    error.hidden = true;
    const run = host.run();
    const result = reader?.readTeam(text.value, run) ?? { pokemon: [], skipped: [] };
    const room = maxRoster - run.members.length;
    found = result.pokemon.slice(0, room);
    list.replaceChildren(
      ...found.map(({ species, name, level, details, notes }) => {
        const row = document.createElement("li");
        const icon = new Image();
        icon.src = artFor(species, details).icon;
        icon.alt = "";
        const label = document.createElement("span");
        label.textContent = name === species ? species : `${name} (${species})`;
        const facts = document.createElement("small");
        facts.textContent = ["Lv. " + level, details.item, details.ability].filter(Boolean).join(" · ");
        label.append(facts);
        if (notes.length) {
          const left = document.createElement("small");
          left.className = "left-out";
          left.textContent = "Left out: " + notes.join(" ");
          label.append(left);
        }
        row.append(icon, label);
        return row;
      }),
      ...result.skipped.map(({ text, reason }) => {
        const row = document.createElement("li");
        row.className = "left-out";
        row.textContent = `“${text}” was skipped. ${reason}.`;
        return row;
      }),
    );
    submit.disabled = !found.length;
    submit.textContent = found.length ? `Add ${found.length} Pokémon` : "Add Pokémon";
    const open = partyLimit(run) - partyMembers(run.members).length;
    spill.hidden = destination.value !== "party" || found.length <= open;
  }
  text.oninput = destination.onchange = refresh;
  const close = () => dialog.close();
  dialog.querySelector<HTMLButtonElement>(".close")!.onclick = close;

  document.querySelector<HTMLButtonElement>("#open-showdown")!.onclick = async () => {
    const run = host.run();
    runId = run.id;
    const choice = document.querySelector<HTMLDialogElement>("#pokemon-dialog")!;
    const chosen = choice.querySelector("select")!.value;
    choice.close();
    const party = new Option("Party", "party");
    party.disabled = !openPartySlot(run.members, run.partySize);
    destination.replaceChildren(party, ...run.boxes.map((box) => new Option(box.name, box.id)));
    destination.value = chosen || run.boxes[0].id;
    text.value = "";
    copy.textContent = "Copy my party";
    copy.disabled = !partyMembers(run.members).length;
    refresh();
    dialog.showModal();
    text.focus();
    reader ??= await import("./showdown.ts");
    refresh();
  };
  copy.onclick = async () => {
    reader ??= await import("./showdown.ts");
    const party = partyMembers(host.run().members);
    const team = reader.writeTeam(party);
    error.hidden = true;
    try {
      await navigator.clipboard.writeText(team);
      copy.textContent = "Copied";
    } catch {
      if (!showHiddenStats() && party.some(hasHiddenStats)) {
        error.hidden = false;
        return;
      }
      // Without clipboard access, leave the text selected to copy by hand.
      text.value = team;
      refresh();
      text.select();
    }
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    const run = host.run();
    if (run.id !== runId || run.deleted) return close();
    // The run may have changed while this was open.
    refresh();
    let first: string | undefined;
    for (const pokemon of found) {
      const id = host.add(pokemon, destination.value);
      first ??= id;
    }
    if (!first) return;
    close();
    host.select(first);
  };
}
