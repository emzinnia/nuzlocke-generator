import { command } from "./api.ts";
import { artFor } from "./appearance.ts";
import { isChamps, isDead } from "./box.ts";
import { resizeBase } from "./party.ts";
import type { Run } from "./run.ts";
import type { Client } from "./sync.ts";
import { isPartySize, maxPartySize, memberLabel, partyLimit, partyMembers, partySize } from "./utils/pokemon.ts";
import "./party-dialog.css";

export function partyDialog(client: () => Client) {
  const dialog = document.querySelector<HTMLDialogElement>("#party-dialog")!;
  const form = dialog.querySelector("form")!;
  const limit = form.querySelector("input")!;
  const [less, more] = form.querySelectorAll<HTMLButtonElement>(".party-limit button");
  const presets = form.querySelector(".party-presets")!;
  const overflow = form.querySelector<HTMLElement>("#party-overflow")!;
  const box = form.querySelector("select")!;
  const list = form.querySelector("ul")!;
  const summary = form.querySelector("output")!;
  const [cancel, save] = form.querySelectorAll<HTMLButtonElement>(".form-actions button");
  let run: Run;
  let reviewed = "";

  function paint() {
    const n = limit.valueAsNumber;
    const valid = isPartySize(n);
    const lineup = partyMembers(run.members);
    const moving = valid ? lineup.slice(n) : [];
    less.disabled = n <= 1;
    more.disabled = n >= maxPartySize;
    for (const choice of presets.querySelectorAll("button"))
      choice.ariaPressed = String(n === Number(choice.value));
    save.disabled = !valid || n === partyLimit(run);
    save.textContent = moving.length ? "Move and save" : "Save";
    overflow.hidden = !moving.length;
    list.replaceChildren(...moving.map((m) => {
      const item = document.createElement("li");
      const image = new Image();
      image.src = artFor(m.species, m.details).icon;
      image.alt = "";
      item.append(image, memberLabel(m));
      return item;
    }));
    summary.textContent = !valid ? "Enter a whole number from 1 to " + maxPartySize + "." :
      moving.length ? `Keep the first ${n} in party order. Move ${moving.length} to ${box.selectedOptions[0].text}.` :
      lineup.length + " in the party · " + (n - lineup.length) + " open " + (n - lineup.length === 1 ? "slot" : "slots");
    reviewed = resizeBase(run, n, moving.length ? box.value : undefined);
  }
  function choose(n: number) {
    limit.valueAsNumber = n;
    paint();
  }
  limit.max = String(maxPartySize);
  for (const size of [1, 3, partySize, 9, 12, maxPartySize]) {
    const option = document.createElement("button");
    option.type = "button";
    option.value = String(size);
    option.textContent = String(size);
    if (size === partySize) option.ariaLabel = "6 (default)";
    option.onclick = () => choose(size);
    presets.append(option);
  }
  less.onclick = () => choose(Math.max(1, Math.min(maxPartySize, Math.ceil(limit.valueAsNumber - 1) || partyLimit(run))));
  more.onclick = () => choose(Math.min(maxPartySize, Math.max(1, Math.floor(limit.valueAsNumber + 1) || partyLimit(run))));
  limit.oninput = box.onchange = paint;
  cancel.onclick = dialog.querySelector<HTMLButtonElement>(".close")!.onclick = () => dialog.close();
  form.onsubmit = (event) => {
    event.preventDefault();
    const size = limit.valueAsNumber;
    const boxId = overflow.hidden ? undefined : box.value;
    if (save.disabled || reviewed !== resizeBase(run, size, boxId)) return;
    const change = command(run, { action: "partySize", size, boxId });
    if (!client().change(change)) {
      summary.textContent = "Couldn’t change the party size. Check your connection and try again.";
      return;
    }
    dialog.close();
    document.getElementById("party-size")?.focus({ preventScroll: true });
  };

  function destinations() {
    const keep = box.value;
    box.replaceChildren(...run.boxes.map((b) => new Option(b.name, b.id)));
    box.value = run.boxes.find((b) => b.id === keep)?.id ??
      run.boxes.find((b) => !isDead(b) && !isChamps(b))?.id ?? "0";
  }
  return {
    show(next: Run) {
      const previous = run;
      run = next;
      if (!dialog.open) return;
      if (run.id !== previous.id || run.deleted) return dialog.close();
      if (run.members === previous.members && run.boxes === previous.boxes && run.partyVersion === previous.partyVersion) return;
      const before = reviewed;
      destinations();
      paint();
      if (before !== reviewed) summary.textContent = "The shared party changed. Check the new lineup before saving.";
    },
    trigger(count: number) {
      const button = document.createElement("a");
      button.id = "party-size";
      button.href = "#party-dialog";
      button.role = "button";
      button.onkeydown = (event) => {
        if (event.key !== " ") return;
        event.preventDefault();
        button.click();
      };
      button.ariaLabel = "Change party size";
      button.ariaDescription = count + " of " + partyLimit(run) + " slots filled";
      button.setAttribute("aria-haspopup", "dialog");
      button.setAttribute("aria-controls", dialog.id);
      button.dataset.tooltip = "Change party size";
      button.textContent = count + " / " + partyLimit(run);
      button.onclick = (event) => {
        event.preventDefault();
        box.replaceChildren();
        destinations();
        choose(partyLimit(run));
        dialog.showModal();
        limit.select();
      };
      return button;
    },
  };
}
