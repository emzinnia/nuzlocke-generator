import "./learn-dialog.css";
import { moveTypeFor } from "./custom-types.ts";
import { find } from "./editor-dom.ts";
import { availableEvolutions, moveIssue } from "./game-schema.ts";
import { learnedMoves, newMoves } from "./learned-moves.ts";
import type { LevelMove } from "./level-moves.ts";
import { moveBase, moveKeys, moveList, movePatch } from "./moves.ts";
import { sprite } from "./red/icons.ts";
import type { Member, Run } from "./run.ts";
import type { Client } from "./sync.ts";
import { tint } from "./utils/type-color.ts";

function snapshot(run: Run, member?: Member) {
  if (!member || !run.strict || run.deleted) return;
  const { versions } = member;
  return JSON.stringify([run.id, run.gameVersion, member.id, versions.species, versions.level,
    versions.form, versions.gender, ...moveKeys.map((key) => versions[key])]);
}

export function learnDialog(client: () => Client) {
  const dialog = find<HTMLDialogElement>("#learn-dialog");
  const save = find<HTMLButtonElement>("#learn-save");
  const hint = find("#learn-hint");
  const current = find("#learn-current");
  const offers = find("#learn-offers");
  dialog.querySelector(".close")!.addEventListener("click", () => dialog.close());
  find("#learn-keep").onclick = () => dialog.close();

  let pending: { key: string; rows: LevelMove[] } | undefined;
  let timer: number;
  let key: string | undefined;
  function show(run: Run, member?: Member) {
    key = snapshot(run, member);
    if (dialog.open && key !== pending?.key) dialog.close();
  }
  dialog.onclose = () => {
    pending = undefined;
    save.onclick = null;
    current.replaceChildren();
    offers.replaceChildren();
  };

  // Only local, successful editor gestures start a batch. Sync, undo and imports just refresh the view.
  function changed(run: Run, before: Member, member: Member) {
    if (!key || before.id !== member.id) return;
    clearTimeout(timer);
    const previous = pending && pending.key === snapshot(run, before) ? pending.rows : [];
    pending = undefined;
    const evolving = before.species !== member.species;
    if (evolving && !availableEvolutions(run, before).includes(member.species)) return;
    const added = learnedMoves(run, member, evolving ? "evolution" : before.level);
    const rows = [...previous.filter((row) => row.level <= member.level), ...added];
    if (!rows.length) return;
    const batch = pending = { key, rows };
    function prompt() {
      if (key !== batch.key || pending !== batch) return;
      // Let the player finish choosing a branch or another open dialog first.
      if (document.querySelector("dialog[open], #evolutions:popover-open")) {
        timer = window.setTimeout(prompt, 250);
        return;
      }
      const choices = newMoves(run, member, rows);
      if (choices.length) open(run, member, choices);
    }
    timer = window.setTimeout(prompt, 800);
  }

  function open(run: Run, member: Member, choices: LevelMove[]) {
    const original = moveList(member.details);
    if (original.length > 4) return; // Never truncate extra moves from an older save.
    const slots = Array.from({ length: 4 }, (_, i) => original[i] ?? "");
    let selected = -1;
    let incoming = "";
    find("#learn-title").replaceChildren(sprite(member.species, member.details), member.name + " · Lv. " + member.level);

    function button(parent: HTMLElement, click: () => void) {
      const node = document.createElement("button");
      node.onclick = click;
      parent.append(node);
      return node;
    }
    function label(node: HTMLButtonElement, move: string, note: string, pressed: boolean) {
      const type = moveTypeFor(run, move);
      tint(node, type);
      node.setAttribute("aria-pressed", String(pressed));
      const caption = document.createElement("small");
      caption.textContent = [type, note].filter(Boolean).join(" · ");
      node.replaceChildren(move || "Empty slot", caption);
    }

    const left = slots.map((_, i) => button(current, () => {
      if (incoming) {
        slots[i] = incoming;
        incoming = "";
      } else if (slots[i] !== (original[i] ?? "")) {
        slots[i] = original[i] ?? "";
        selected = -1;
      } else selected = selected === i ? -1 : i;
      render();
    }));
    const right = choices.map(({ move }) => button(offers, () => {
      const used = slots.indexOf(move);
      const target = selected >= 0 ? selected : slots.indexOf("");
      if (used >= 0) slots[used] = original[used] ?? "";
      else if (target >= 0) slots[target] = move;
      else {
        incoming = incoming === move ? "" : move;
        render();
        return;
      }
      selected = -1;
      incoming = "";
      render();
    }));

    function render() {
      left.forEach((node, i) => {
        const old = original[i] ?? "";
        const changed = slots[i] !== old;
        node.classList.toggle("swapped", changed);
        label(node, slots[i], changed ? (old ? "Replaces " + old : "Added") : "", selected === i);
      });
      right.forEach((node, i) => {
        const { move, level } = choices[i];
        const used = slots.includes(move);
        label(node, move, level ? "Lv. " + level : "Evolution", used || move === incoming);
        node.classList.toggle("swapped", used);
      });
      const issue = moveIssue(run, member, slots.filter(Boolean));
      const changed = slots.some((move, i) => move !== (original[i] ?? ""));
      save.disabled = !!issue || !changed || !!incoming || selected >= 0;
      hint.textContent = issue || (incoming ? "Choose a move to replace with " + incoming + "."
        : selected >= 0 ? "Choose a new move for this slot."
        : changed ? "Select a changed move again to undo it."
        : slots.includes("") ? "Choose new moves to fill empty slots, or select a move to replace."
        : "Choose a current move and a new move to swap them.");
    }
    save.onclick = () => {
      if (!pending || key !== pending.key) return;
      const values = movePatch(member.details, slots.filter(Boolean));
      if (client().change({
        action: "moves", id: crypto.randomUUID(), runId: run.id,
        member: member.id, values, base: moveBase(member, values),
      })) dialog.close();
      else hint.textContent = "Could not save moves.";
    };
    render();
    dialog.showModal();
  }
  return { show, changed };
}
