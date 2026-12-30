import { isGuided, journeyFor, progress } from "../journey.ts";
import { areasFor } from "../areas.ts";
import type { Run } from "../run.ts";
import { element } from "../save-preview.ts";
import { searchKey } from "../utils/pokemon.ts";
import type { Battle } from "./command.ts";
import type { Tracker } from "./controller.ts";
import { field } from "./live-panel.ts";

type State = ReturnType<Tracker["api"]["state"]>;

export function battlePanel(run: Run, { live, pending }: Pick<State, "live" | "pending">, changed: () => void, manual = false) {
  const journey = journeyFor(run);
  const fights = journey.steps.filter((step) => Object.hasOwn(journey.fights, step));
  const places = !isGuided(run) ? [] : journey.steps.filter((step) => !Object.hasOwn(journey.fights, step) && step !== "Starter");
  for (const a of areasFor(run))
    if (!a.hidden && !places.includes(a.name)) places.push(a.name);
  places.push("Run");
  const possibleWipe = !!live?.wipe || !!pending?.party.length && pending.party.every((m) => m.hp === 0);
  const root = element("details", "tracking-battle");
  const summary = element("summary", "", possibleWipe ? "Review possible wipe" : "Add a battle result");
  root.open = manual || possibleWipe;
  summary.hidden = manual;
  const result = element("select", "");
  result.ariaLabel = "Battle result";
  result.add(new Option(manual ? "Choose a result" : "No battle to add", ""));
  result.add(new Option("Won", "win"));
  result.add(new Option("Lost", "loss"));
  result.add(new Option("Wiped out", "wipe"));
  const kind = element("select", "");
  kind.ariaLabel = "Battle type";
  kind.add(new Option("Guide battle", "guide"));
  kind.add(new Option("Other opponent", "other"));
  if (!isGuided(run)) { kind.value = "other"; kind.disabled = true; }
  const grid = element("div", "tracking-battle-fields");
  const step = element("select", "");
  const opponent = element("input", "");
  opponent.maxLength = 60;
  opponent.value = (live?.opponent ?? "").slice(0, 60);
  opponent.placeholder = "Trainer or wild Pokémon";
  const who = field("Opponent", opponent);
  const where = field("Guide battle", step);
  const note = element("input", "");
  note.maxLength = 240;
  note.placeholder = "What happened? (optional)";
  const snapshot = element("input", "");
  snapshot.type = "checkbox";
  snapshot.checked = manual || (!!live && !!pending?.party.length);
  const line = element("label", "tracking-option");
  line.append(snapshot, "Save this party with the battle");
  const help = element("p", "tracking-help", "Checked deaths will be recorded with this battle. Unchecked Pokémon stay alive.");
  grid.append(field("Battle type", kind), where, who, field("Battle note", note), line, help);
  root.append(summary, field("Battle result", result), grid);

  function update() {
    const other = kind.value === "other";
    const choices = other ? places : fights;
    const first = other ? live?.location : live?.opponent;
    const matched = first && choices.find((s) => searchKey(s) === searchKey(first));
    const reported = pending?.battles.length === 1 && result.value === "win" ? pending.battles[0] : undefined;
    const next = progress(journey, run.journal ?? []).nextBoss;
    const suggestion = matched || (!other && reported);
    step.replaceChildren(new Option(other ? "Choose a place" : "Choose a battle", ""));
    for (const value of choices) step.add(new Option(value === next && !other ? value + " · Next in guide" : value, value));
    if (suggestion && choices.includes(suggestion)) step.value = suggestion;
    else if (other && choices.length === 1) step.value = "Run";
    who.hidden = !other;
    where.firstChild!.textContent = step.ariaLabel = other ? "Location" : "Guide battle";
  }
  function select() {
    grid.hidden = !result.value;
    summary.textContent = result.value ? result.selectedOptions[0].text + " · " + (step.value || "choose battle") :
      possibleWipe ? "Review possible wipe" : "Add a battle result";
    changed();
  }
  result.onchange = kind.onchange = () => { update(); select(); };
  step.onchange = select;
  grid.hidden = true;
  return {
    root,
    value(): Battle | undefined {
      if (!result.value) return;
      const text = note.value.trim();
      return {
        step: step.value, result: result.value as Battle["result"], team: snapshot.checked,
        ...(text && { note: text }), ...(kind.value === "other" && { opponent: opponent.value.trim() }),
      };
    },
  };
}
