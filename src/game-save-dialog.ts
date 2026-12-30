import { openGameSave, saveGames, type GameSave, type Place } from "./game-save.ts";
import { gameSaveBoxes } from "./game-save-boxes.ts";
import { games, type Game } from "./games.ts";
import { planUpdate, sameTrainer, updateChange, type SaveUpdate } from "./save-update.ts";
import type { Run } from "./run.ts";
import type { Converted } from "./v1-save.ts";
import type { Host } from "./v1-import.ts";

const labels: Record<Place, string> = { Boxed: "Boxed", Dead: "Dead", Champs: "Champs", own: "Its own box", skip: "Leave out" };
const option = (value: string, text: string) => new Option(text, value);

const some = (names: string[]) => names.slice(0, 12).join(", ") + (names.length > 12 ? ` and ${names.length - 12} more` : "");
function describe({ changed, added, missing, parts }: SaveUpdate) {
  const minor = changed.filter((c) => c.changes[0] === "details").map((c) => c.name);
  const major = changed.filter((c) => c.changes[0] !== "details");
  return [
    ...(added.length ? ["New: " + some(added) + "."] : []),
    ...major.slice(0, 40).map((c) => c.name + ": " + c.changes.join(", ") + "."),
    ...(major.length > 40 ? [major.length - 40 + " more change too."] : []),
    ...(minor.length ? ["Smaller details: " + some(minor) + "."] : []),
    ...(parts?.entries?.length ? [parts.entries.length + (parts.entries.length === 1 ? " new entry" : " new entries") + " in the timeline."] : []),
    ...(parts?.trainer?.length ? ["Trainer details, such as money and time played."] : []),
    ...(missing.length ? ["Not in the save, or left out, so kept as they are: " + some(missing) + "."] : []),
    ...(parts ? [] : ["This run already matches the save."]),
  ];
}

// Shows what a save from the games holds, and where each PC box should go, before adding a run.
export async function importGame(bytes: Uint8Array, fileName: string, host: Host, warn: (message: string) => void) {
  const dialog = document.querySelector<HTMLDialogElement>("#game-save")!;
  const part = <T extends HTMLElement>(id: string) => dialog.querySelector<T>("#game-save-" + id)!;
  const [game, title, folder] = [part<HTMLSelectElement>("game"), part<HTMLInputElement>("name"), part<HTMLSelectElement>("folder")];
  const [summary, error, list, notes, all] = [part("summary"), part("error"), part("boxes"), part("notes"), part<HTMLSelectElement>("all")];
  const [cancel, submit] = dialog.querySelectorAll<HTMLButtonElement>(".form-actions button");
  let save: GameSave | undefined;
  let found: Converted | undefined;
  const memory = part("memory"), remember = part<HTMLInputElement>("remember");
  remember.checked = true;
  let saved: Record<number, Place> = {};
  let edits: Record<number, Place> = {};
  const changedBoxes = () => Object.entries(edits).some(([box, place]) => place !== saved[Number(box)]);
  const shouldRemember = () => !remember.disabled && remember.checked && changedBoxes();
  let reading = 0;
  // The open run can take the changes when it's from the same game.
  const mode = part("mode");
  const [fresh, onto] = mode.querySelectorAll<HTMLInputElement>("input");
  let run: Run | undefined;
  let plan: SaveUpdate | undefined;
  let chosen = false;
  title.value = "";
  (notes.parentElement as HTMLDetailsElement).open = false;

  function actions() {
    // A box can already be in the right place, especially for fallen Pokémon.
    const unchanged = !!plan && !plan.parts;
    submit.textContent = unchanged && shouldRemember() ? "Save box choices" : plan ? "Update" : "Import";
    submit.disabled = !found || (unchanged && !shouldRemember());
    memory.querySelector("small")!.hidden = changedBoxes() || !Object.values(saved).some((place) => place !== "Boxed");
  }
  function show() {
    found = save?.read({ ...saved, ...edits });
    run = host.current();
    if (!save || !run || run.deleted || run.customGame || run.game !== save.game || !run.members.length) run = undefined;
    mode.hidden = !run;
    if (run) mode.querySelector("span")!.textContent = "Changes to " + run.title;
    if (!chosen) (run && found && sameTrainer(run, found.change) ? onto : fresh).checked = true;
    const updating = !!run && onto.checked;
    // What an update does matters more than what an import leaves out.
    if (updating && !plan) (notes.parentElement as HTMLDetailsElement).open = true;
    plan = updating ? planUpdate(run!, found!.change) : undefined;
    actions();
    title.parentElement!.hidden = updating;
    folder.parentElement!.hidden = updating || !host.folder.any();
    dialog.querySelector<HTMLElement>("#game-save-places")!.hidden = !save?.boxes.length;
    const lines = plan ? describe(plan) : (found?.notes ?? []);
    notes.parentElement!.hidden = !lines.length;
    if (!found) return;
    const { trainer } = found.change;
    title.placeholder = found.title;
    summary.textContent = [trainer?.name, `${found.party} in party`, `${found.boxed} in boxes`, trainer?.time && trainer.time + " played"].filter(Boolean).join(" · ");
    notes.replaceChildren(...lines.map((note) => Object.assign(document.createElement("li"), { textContent: note })));
  }
  async function open(choice?: Game) {
    const turn = ++reading;
    submit.disabled = true;
    error.textContent = summary.textContent = title.placeholder = "";
    let next: GameSave | undefined;
    try {
      next = await openGameSave(bytes, { game: choice, fileName });
    } catch (problem) {
      if (turn === reading) error.textContent = (problem as Error).message;
    }
    if (turn !== reading) return;
    // Switching paired versions keeps manual edits, never the other game's defaults.
    if (JSON.stringify(next?.boxes) !== JSON.stringify(save?.boxes)) edits = {};
    save = next;
    saved = save ? gameSaveBoxes(save) : {};
    memory.hidden = !save?.trainerId;
    remember.disabled = memory.hidden;
    memory.querySelector("span")!.textContent = "Remember box choices for " + (save?.trainer || "this trainer");
    game.replaceChildren(...(save || choice ? [] : [option("", "Choose a game…")]), ...saveGames.map((id) => option(id, games[id].name)));
    game.value = save?.game ?? choice ?? "";
    all.value = "";
    list.replaceChildren(
      ...(save?.boxes ?? []).map(({ number, count, names }) => {
        const row = document.createElement("li");
        const label = document.createElement("label");
        const text = document.createElement("span");
        text.append("Box " + number, Object.assign(document.createElement("small"), { textContent: `${count} · ${names.join(", ")}${count > names.length ? "…" : ""}` }));
        const select = document.createElement("select");
        select.setAttribute("aria-label", "Box " + number + " goes to");
        select.append(...(Object.keys(labels) as Place[]).map((place) => option(place, labels[place])));
        select.value = edits[number] ?? saved[number];
        select.onchange = () => {
          edits[number] = select.value as Place;
          all.value = "";
          show();
        };
        label.append(text, select);
        row.append(label);
        return row;
      }),
    );
    show();
  }
  fresh.onchange = onto.onchange = () => {
    chosen = true;
    show();
  };
  game.onchange = () => open(game.value as Game);
  remember.onchange = actions;
  all.onchange = () => {
    for (const { number } of save?.boxes ?? []) edits[number] = all.value as Place;
    for (const select of list.querySelectorAll("select")) select.value = all.value;
    show();
  };
  await open();
  host.folder.select(folder);
  cancel.onclick = dialog.querySelector<HTMLButtonElement>(".close")!.onclick = () => dialog.close();
  function finish() {
    dialog.close();
    if (!save || !shouldRemember()) return;
    try {
      gameSaveBoxes(save, edits);
    } catch (problem) {
      warn((problem as Error).message);
    }
  }
  dialog.querySelector("form")!.onsubmit = (event) => {
    event.preventDefault();
    if (!found || submit.disabled) return;
    if (plan) {
      if (!plan.parts) return finish();
      // Someone else may have changed the run while this was open.
      const now = host.current();
      if (!now || now.id !== run?.id || now.deleted) return dialog.close();
      const { parts } = planUpdate(now, found.change);
      if (!parts || host.update(updateChange(now, parts))) finish();
      else error.textContent = "The run changed, and this no longer fits. Check the changes and try again.";
      return;
    }
    const change = { ...found.change, title: title.value.trim() || found.title };
    if (!host.add(change)) return;
    if (folder.value) host.folder.move(change.id, folder.value);
    finish();
    host.open(change.id);
  };
  dialog.showModal();
  (save ? submit : game).focus();
}
