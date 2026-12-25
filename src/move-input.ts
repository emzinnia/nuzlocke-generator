import { moveIssue, schemaFor } from "./game-schema.ts";
import { rosterGen } from "./games.ts";
import { autocomplete } from "./ui/autocomplete.ts";
import { moveList, moveBase, movePatch, splitMoves, validMoves } from "./moves.ts";
import { moveID, moveName } from "./move-catalog.ts";
import { moveTypeFor } from "./custom-types.ts";
import { moveSuggestions } from "./pokemon-suggestions.ts";
import { tint } from "./utils/type-color.ts";
import type { Run, Member } from "./run.ts";
import type { Client } from "./sync.ts";
import "./move-input.css";

export function moveInput(client: () => Client) {
  const root = document.createElement("div");
  root.className = "move-editor";
  const label = document.createElement("label");
  label.htmlFor = "move-input";
  label.textContent = "Moves";
  const field = document.createElement("div");
  field.className = "moves";
  const input = document.createElement("input");
  input.id = label.htmlFor;
  input.placeholder = "Add a move…";
  input.enterKeyHint = "done";
  input.spellcheck = false;
  const message = document.createElement("small");
  message.role = "status";
  field.append(input);
  root.append(label, field, message);

  let run: Run, member: Member;
  let editing: { source: Member; index: number } | undefined;
  let previous: string[] = [];
  const reveal = () => input.scrollIntoView({ block: "nearest", inline: "nearest" });
  input.addEventListener("input", reveal);
  const suggestions = autocomplete(
    input,
    () => {
      const choices = moveSuggestions(run, member);
      const schema = schemaFor(run);
      if (!schema) return choices;
      const other = moveList(member.details).filter((_, index) => index !== editing?.index);
      if (other.length >= schema.maxMoves) return [];
      const known = new Set(other.map(moveID));
      return choices.filter(
        (choice) => !known.has(moveID(typeof choice === "string" ? choice : choice.value)),
      );
    },
    false,
    commit,
  );

  function reset() {
    suggestions.close();
    input.value = "";
    editing = undefined;
    field.querySelector(".editing")?.classList.remove("editing");
    message.textContent = "";
  }
  function save(source: Member, list: string[]) {
    const issue = moveIssue(run, source, list);
    if (issue) {
      message.textContent = issue;
      return false;
    }
    const values = movePatch(source.details, list);
    if (!Object.keys(values).length) return true;
    if (!validMoves(values) || list.some((name) => name.length > 120)) {
      message.textContent =
        "Use up to 120 characters per move and 120 total for moves after the fourth.";
      return false;
    }
    const ok = client().change({
      action: "moves",
      id: crypto.randomUUID(),
      runId: run.id,
      member: source.id,
      values,
      base: moveBase(source, values),
    });
    if (!ok) message.textContent = "Could not save moves.";
    return ok;
  }
  function commit() {
    const entries = splitMoves(input.value);
    if (!entries.length) {
      reset();
      return;
    }
    const source = editing?.source ?? member;
    const list = moveList(source.details);
    if (
      editing &&
      entries.length === 1 &&
      entries[0] === moveName(list[editing.index], rosterGen(run))
    ) {
      reset();
      return;
    }
    if (editing) list.splice(editing.index, 1, ...entries);
    else list.push(...entries);
    if (save(source, list)) {
      reset();
      if (document.activeElement === input) reveal();
    }
  }
  input.onblur = commit;
  input.oninput = () => (message.textContent = "");
  input.onkeydown = (e) => {
    if (e.isComposing || e.defaultPrevented) return;
    if (e.key === "Enter" || (e.key === "," && !/\d$/.test(input.value)) || e.key === ";") {
      e.preventDefault();
      commit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      reset();
    } else if (!input.value && !editing && (e.key === "Backspace" || e.key === "ArrowLeft")) {
      e.preventDefault();
      focusTag(moveList(member.details).length - 1);
    }
  };
  input.onpaste = (e) => {
    const text = e.clipboardData?.getData("text/plain");
    if (!text || !/[\r\n;,]/.test(text)) return;
    e.preventDefault();
    input.setRangeText(
      text.replace(/\r?\n/g, ", "),
      input.selectionStart ?? 0,
      input.selectionEnd ?? 0,
      "end",
    );
    commit();
  };
  field.onclick = (e) => {
    if (e.target === field) input.focus();
  };

  function focusTag(index: number) {
    const button = field.querySelectorAll<HTMLButtonElement>(".move-name-button")[index];
    (button ?? input).focus({ preventScroll: true });
  }
  function remove(index: number) {
    const list = moveList(member.details);
    list.splice(index, 1);
    if (save(member, list)) {
      reset();
      focusTag(Math.min(index, list.length - 1));
    }
  }
  function reorder(from: number, to: number) {
    const list = moveList(member.details);
    if (from === to || to < 0 || to >= list.length) return;
    list.splice(to, 0, ...list.splice(from, 1));
    if (save(member, list)) focusTag(to);
  }
  function tag(raw: string, index: number) {
    const chip = document.createElement("span");
    chip.className = "move-chip";
    const gen = rosterGen(run);
    const name = moveName(raw, gen);
    const type = moveTypeFor(run, raw);
    tint(chip, type);
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "move-name-button";
    edit.textContent = name;
    edit.ariaLabel = "Edit " + name;
    edit.dataset.tooltip =
      (type ? type + " · " : "") + "Click to edit · Drag or Alt + ← / → to reorder";
    edit.setAttribute("aria-keyshortcuts", "Alt+ArrowLeft Alt+ArrowRight Delete");
    const del = document.createElement("button");
    del.type = "button";
    del.className = "remove-move";
    del.textContent = "×";
    del.ariaLabel = "Remove " + name;
    del.onclick = () => remove(index);
    edit.onclick = () => {
      editing = { source: member, index };
      chip.classList.add("editing");
      input.value = name;
      input.focus();
      input.select();
    };
    edit.onkeydown = (e) => {
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        remove(index);
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        const to = index + (e.key === "ArrowLeft" ? -1 : 1);
        if (e.altKey) reorder(index, to);
        else if (to >= 0) focusTag(to);
      }
    };
    dragTag(edit, chip, index, reorder);
    chip.append(edit, del);
    return chip;
  }

  function show(next: Run, current: Member) {
    const switched = run?.id !== next.id || member?.id !== current.id;
    const schemaChanged =
      run?.strict !== next.strict || (next.strict && member?.species !== current.species);
    const changedGame =
      schemaChanged || run?.game !== next.game || run?.customGame?.gen !== next.customGame?.gen;
    const retyped = run?.trainer?.moveTypes !== next.trainer?.moveTypes;
    run = next;
    member = current;
    if (switched || schemaChanged) reset();
    if (retyped) previous = [];
    if (changedGame) {
      previous = [];
      if (document.activeElement === input) suggestions.refresh();
    }
    const list = moveList(current.details);
    // Keep unchanged buttons mounted when a pending draft saves on blur,
    // so a click on another tag still reaches its target.
    list.forEach((name, index) => {
      if (previous[index] === name) return;
      const old = field.children[index];
      if (old === input) input.before(tag(name, index));
      else old.replaceWith(tag(name, index));
    });
    while (field.childElementCount > list.length + 1) input.previousElementSibling!.remove();
    if (
      next.strict &&
      document.activeElement === input &&
      (list.length !== previous.length || list.some((m, i) => m !== previous[i]))
    )
      suggestions.refresh();
    previous = list;
  }
  return { root, show };
}

function dragTag(
  button: HTMLButtonElement,
  chip: HTMLElement,
  index: number,
  move: (from: number, to: number) => void,
) {
  button.onpointerdown = (start) => {
    if (!start.isPrimary || start.button !== 0) return;
    const siblings = Array.from(chip.parentElement!.querySelectorAll<HTMLElement>(".move-chip"));
    const boxes = siblings.map((el) => el.getBoundingClientRect());
    button.setPointerCapture(start.pointerId);
    let dragging = false,
      target = index;
    const clear = () => siblings[target].removeAttribute("data-drop");
    button.onpointermove = (e) => {
      if (e.pointerId !== start.pointerId) return;
      const x = e.clientX - start.clientX,
        y = e.clientY - start.clientY;
      if (!dragging && Math.hypot(x, y) < 5) return;
      dragging = true;
      chip.classList.add("dragging");
      chip.style.translate = x + "px " + y + "px";
      clear();
      target = boxes.findIndex(
        (b) =>
          e.clientX >= b.left - 3 &&
          e.clientX <= b.right + 3 &&
          e.clientY >= b.top - 3 &&
          e.clientY <= b.bottom + 3,
      );
      if (target < 0) target = index;
      if (target !== index) siblings[target].dataset.drop = target < index ? "before" : "after";
    };
    button.onlostpointercapture = () => {
      button.onpointermove = button.onpointerup = null;
      chip.classList.remove("dragging");
      chip.style.translate = "";
      clear();
    };
    button.onpointerup = (e) => {
      if (!dragging || e.pointerId !== start.pointerId) return;
      // Avoid turning a completed drag into a click-to-edit.
      const prevent = (event: MouseEvent) => event.stopImmediatePropagation();
      button.addEventListener("click", prevent, { capture: true, once: true });
      setTimeout(() => button.removeEventListener("click", prevent, true), 0);
      move(index, target);
    };
  };
}
