import { maxMove, maxType, nameIssue, readMoveTypes, readTypes, typesFor, writeMoveTypes, writeTypes, type CustomMove, type CustomType } from "./custom-types.ts";
import { moveID } from "./move-catalog.ts";
import { rosterGen } from "./games.ts";
import { movesIn } from "./hacks.ts";
import type { Run } from "./run.ts";
import type { Client } from "./sync.ts";
import { validTrainerField } from "./trainer.ts";
import { autocomplete } from "./ui/autocomplete.ts";
import { searchKey } from "./utils/pokemon.ts";
import { typeColors, usePalette } from "./utils/type-color.ts";
import "./types-dialog.css";

const known = (name: string) => Object.entries(typeColors).find(([type]) => searchKey(type) === searchKey(name));

export function typesDialog(client: () => Client) {
  const dialog = document.querySelector<HTMLDialogElement>("#custom-types")!;
  const [typeList, moveList] = dialog.querySelectorAll("ul");
  const [typeForm, moveForm] = dialog.querySelectorAll("form");
  const [newType, newColor] = typeForm.querySelectorAll("input");
  const newMove = moveForm.querySelector("input")!;
  const newMoveType = moveForm.querySelector("select")!;
  const error = dialog.querySelector<HTMLElement>("[role=alert]")!;
  newType.maxLength = maxType;
  newMove.maxLength = maxMove;
  let run: Run;
  let shown = "";

  function save(key: "types" | "moveTypes", value: string) {
    if (!validTrainerField(key, value)) {
      error.textContent = "That’s more than this list can hold.";
      return false;
    }
    error.textContent = "";
    if (value === (run.trainer?.[key] ?? "")) return true;
    return client().change({ action: "trainer", id: crypto.randomUUID(), runId: run.id, key, value, base: run.trainerVersions?.[key] ?? "" });
  }
  const saveTypes = (list: CustomType[]) => save("types", writeTypes(list));
  const saveMoves = (list: CustomMove[]) => save("moveTypes", writeMoveTypes(list));

  function options(select: HTMLSelectElement, value: string) {
    const names = Object.keys(typesFor(run));
    // A move can keep a type that has since been removed.
    if (value && !names.some((n) => searchKey(n) === searchKey(value))) names.push(value);
    select.replaceChildren(...names.map((name) => new Option(name, name)));
    select.value = names.find((n) => searchKey(n) === searchKey(value)) ?? names[0];
  }
  function removeButton(name: string, act: () => void) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Remove";
    button.ariaLabel = "Remove " + name;
    button.onclick = act;
    return button;
  }
  const text = (value: string) => Object.assign(document.createElement("span"), { textContent: value });
  function typeRow(type: CustomType, at: number, all: CustomType[]) {
    const row = document.createElement("li");
    const color = document.createElement("input");
    color.type = "color";
    color.value = type.color;
    color.ariaLabel = "Color of " + type.name;
    color.onchange = () => {
      if (!saveTypes(all.with(at, { ...type, color: color.value }))) color.value = type.color;
    };
    row.append(color, text(type.name));
    if (known(type.name)) row.append(Object.assign(document.createElement("small"), { textContent: "Recolored" }));
    row.append(removeButton(type.name, () => saveTypes(all.toSpliced(at, 1))));
    return row;
  }
  function moveRow(move: CustomMove, at: number, all: CustomMove[]) {
    const row = document.createElement("li");
    const type = document.createElement("select");
    type.ariaLabel = "Type of " + move.name;
    options(type, move.type);
    type.onchange = () => {
      if (!saveMoves(all.with(at, { ...move, type: type.value }))) type.value = move.type;
    };
    row.append(text(move.name), type, removeButton(move.name, () => saveMoves(all.toSpliced(at, 1))));
    return row;
  }
  function paint() {
    const focus = document.activeElement?.ariaLabel;
    typeList.replaceChildren(...readTypes(run.trainer).map(typeRow));
    moveList.replaceChildren(...readMoveTypes(run.trainer).map(moveRow));
    options(newMoveType, newMoveType.value);
    if (focus && !dialog.contains(document.activeElement))
      [...dialog.querySelectorAll<HTMLElement>("li :is(button, input, select)")].find((el) => el.ariaLabel === focus)?.focus();
  }
  autocomplete(newMove, () => movesIn(run.game, rosterGen(run)), false);
  // Start a type from the games at its own color.
  newType.oninput = () => {
    error.textContent = "";
    const color = known(newType.value.trim())?.[1];
    if (color) newColor.value = color;
  };
  newMove.addEventListener("input", () => (error.textContent = ""));
  typeForm.onsubmit = (event) => {
    event.preventDefault();
    const typed = newType.value.trim();
    if (!typed) return;
    const list = readTypes(run.trainer);
    const name = known(typed)?.[0] ?? typed;
    error.textContent = nameIssue(name, list.map((t) => t.name));
    if (error.textContent || !saveTypes([...list, { name, color: newColor.value }])) return;
    newType.value = "";
    typeList.lastElementChild?.scrollIntoView({ block: "nearest" });
  };
  moveForm.onsubmit = (event) => {
    event.preventDefault();
    const name = newMove.value.trim();
    if (!name) return;
    const list = readMoveTypes(run.trainer);
    error.textContent = nameIssue(name, list.map((m) => m.name), moveID);
    if (error.textContent || !saveMoves([...list, { name, type: newMoveType.value }])) return;
    newMove.value = "";
    moveList.lastElementChild?.scrollIntoView({ block: "nearest" });
  };
  dialog.querySelector<HTMLButtonElement>(".close")!.onclick = () => dialog.close();
  document.querySelector<HTMLButtonElement>("#edit-types")!.onclick = () => {
    if (run.deleted) return;
    error.textContent = newType.value = newMove.value = "";
    paint();
    dialog.showModal();
  };
  return (next: Run) => {
    if (run && run.id !== next.id && dialog.open) dialog.close();
    run = next;
    const key = JSON.stringify([run.id, run.game, run.trainer?.types, run.trainer?.moveTypes]);
    if (key === shown) return;
    shown = key;
    usePalette(typesFor(run));
    if (dialog.open) paint();
  };
}
