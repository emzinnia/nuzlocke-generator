import { chooseEdition, EditionRequired, gbaEditions } from "./rom/cfru.ts";
import { editionNote, platinumHacks } from "./hack-save.ts";
import { openGameSave, saveGames, type GameSave, type Place } from "./game-save.ts";
import { gameSaveBoxes } from "./game-save-boxes.ts";
import { backupFailure, backupSuccess, gameSaveLimit, type GameSaveArchive } from "./game-save-backups.ts";
import { boxContents, changePreview } from "./game-save-preview.ts";
import { element, savePreview, totals } from "./save-preview.ts";
import { sourceBoxes } from "./save-summary.ts";
import { createRun } from "./library.ts";
import { games, type Game } from "./games.ts";
import { showHiddenStats, statsOption } from "./hidden-stats.ts";
import { planUpdate, sameTrainer, updateChange, type SaveUpdate } from "./save-update.ts";
import type { Run } from "./run.ts";
import type { Converted } from "./v1-save.ts";
import type { Host } from "./v1-import.ts";

const labels: Record<Place, string> = { Boxed: "Boxed", Dead: "Dead", Champs: "Champs", own: "Its own box", skip: "Leave out" };
const option = (value: string, text: string) => new Option(text, value);

// Shows what a save from the games holds, and where each PC box should go, before adding a run.
export async function importGame(bytes: Uint8Array, fileName: string, host: Host, warn: (message: string) => void, archive: GameSaveArchive) {
  const dialog = document.querySelector<HTMLDialogElement>("#game-save")!;
  const part = <T extends HTMLElement>(id: string) => dialog.querySelector<T>("#game-save-" + id)!;
  const [game, title, folder] = [part<HTMLSelectElement>("game"), part<HTMLInputElement>("name"), part<HTMLSelectElement>("folder")];
  const [summary, error, list, notes, all] = [part("summary"), part("error"), part("boxes"), part("notes"), part<HTMLSelectElement>("all")];
  const [review, cancel, submit] = dialog.querySelectorAll<HTMLButtonElement>(".form-actions button");
  let save: GameSave | undefined;
  let found: Converted | undefined;
  let backupId: string | undefined;
  const backup = part("backup");
  const memory = part("memory"), remember = part<HTMLInputElement>("remember");
  remember.checked = true;
  const optionArea = part("stats-option");
  const stats = statsOption(optionArea);
  let saved: Record<number, Place> = {};
  let edits: Record<number, Place> = {};
  const changedBoxes = () => Object.entries(edits).some(([box, place]) => place !== saved[Number(box)]);
  const shouldRemember = () => !remember.disabled && remember.checked && changedBoxes();
  let reading = 0;
  let modified = false;
  // The open run can take the changes when it's from the same game.
  const mode = part("mode");
  const [fresh, onto] = mode.querySelectorAll<HTMLInputElement>("input");
  let run: Run | undefined;
  let plan: SaveUpdate | undefined;
  let chosen = false;
  title.value = "";
  const changes = part<HTMLDetailsElement>("changes");
  changes.open = false;
  // Activating a sticky button can itself scroll the dialog. Use the action displayed
  // to the player, not the scroll position at the instant of the click.
  let back = false;
  const reviewLabel = () => {
    if (!dialog.open || review.hidden) return;
    back = changes.open && dialog.scrollTop > 0 && (
      changes.getBoundingClientRect().top <= dialog.getBoundingClientRect().top + 72 ||
      dialog.scrollTop + dialog.clientHeight >= dialog.scrollHeight - 1
    );
    const label = back ? "Back" : "Review";
    if (review.textContent !== label) review.textContent = label;
  };
  dialog.onscroll = reviewLabel;
  changes.ontoggle = reviewLabel;
  review.onclick = () => {
    if (back) {
      dialog.scrollTop = 0;
      part("heading").focus({ preventScroll: true });
      return;
    }
    changes.open = true;
    changes.querySelector("summary")!.focus({ preventScroll: true });
    changes.scrollIntoView({ block: "start" });
  };

  function actions() {
    // A box can already be in the right place, especially for fallen Pokémon.
    const unchanged = !!plan && !plan.parts;
    const preference = stats.input.checked !== showHiddenStats();
    const preferencesOnly = unchanged && (preference || shouldRemember());
    submit.textContent = preferencesOnly ? (preference ? "Save preferences" : "Save box choices") : plan ? "Update" : "Import";
    submit.disabled = !found || (unchanged && !preferencesOnly);
    memory.querySelector("small")!.hidden = changedBoxes() || !Object.values(saved).some((place) => place !== "Boxed");
  }
  function show() {
    found = save?.read({ ...saved, ...edits });
    run = host.current();
    if (!save || save.importOnly || !run || run.deleted || run.customGame || run.game !== save.game || !run.members.length) run = undefined;
    mode.hidden = !run;
    if (run) mode.querySelector("span")!.textContent = "Changes to " + run.title;
    if (!chosen || !run) (run && found && sameTrainer(run, found.change) ? onto : fresh).checked = true;
    const updating = !!run && onto.checked;
    // What an update does matters more than what an import leaves out.
    if (updating && !plan) changes.open = true;
    if (!updating && plan) changes.open = false;
    dialog.classList.toggle("updating", updating);
    plan = updating ? planUpdate(run!, found!.change) : undefined;
    actions();
    title.parentElement!.hidden = updating || (modified && !save);
    folder.parentElement!.hidden = updating || !host.folder.any();
    dialog.querySelector<HTMLElement>("#game-save-places")!.hidden = !save?.boxes.length;
    const rows = plan ? changePreview(run!, plan, stats.input.checked) : (found?.notes ?? []).filter((n) => n !== editionNote && !save?.warnings?.includes(n)).map((note) => element("li", "save-note", note));
    changes.hidden = !rows.length;
    review.hidden = !plan?.parts;
    part("counts").textContent = plan ? [
      plan.added.length && plan.added.length + " new",
      plan.changed.length && plan.changed.length + " changed",
    ].filter(Boolean).join(" · ") : "";
    notes.replaceChildren(...rows);
    notes.scrollTop = 0;
    if (!found) return;
    title.placeholder = found.title;
    if (!summary.childElementCount) summary.append(savePreview(createRun(found.change), false, save?.badgesRead));
    summary.querySelector(".save-totals")!.textContent = totals(found.party, found.boxed);
    for (const select of list.querySelectorAll("select")) select.parentElement!.dataset.place = select.value;
    reviewLabel();
  }
  async function open(choice?: Game) {
    const turn = ++reading;
    submit.disabled = true;
    error.textContent = summary.textContent = title.placeholder = "";
    let next: GameSave | undefined;
    try {
      if (bytes.length > gameSaveLimit) throw Error("This file is too large for automatic import. The game reader accepts up to 1 MiB.");
      next = await openGameSave(bytes, { game: choice, fileName });
    } catch (problem) {
      if (turn !== reading) return;
      if (problem instanceof EditionRequired) modified = true;
      else error.textContent = (problem as Error).message;
    }
    if (turn !== reading) return;
    // Switching paired versions keeps manual edits, never the other game's defaults.
    if (JSON.stringify(next?.boxes) !== JSON.stringify(save?.boxes)) edits = {};
    save = next;
    optionArea.hidden = !save;
    if (save) stats.describe(games[save.game].gen);
    saved = save ? gameSaveBoxes(save) : {};
    memory.hidden = !save?.trainerId;
    remember.disabled = memory.hidden;
    memory.querySelector("span")!.textContent = "Remember box choices for " + (save?.trainer || "this trainer");
    const offered = modified ? [...gbaEditions, ...saveGames.filter(id => !gbaEditions.includes(id))] : saveGames;
    const label = (id: Game) => id === "renegade-platinum" ? "Renegade Platinum Complete"
      : id === "radical-red" ? "Radical Red Normal" : id === "odyssey" ? "Odyssey Normal" : games[id].name;
    game.replaceChildren(...(save || choice ? [] : [option("", "Choose a game…")]),
      ...offered.map((id) => option(id, label(id))));
    game.value = save?.game ?? choice ?? "";
    const hint = part("edition");
    hint.textContent = modified && !choice ? chooseEdition : save?.warnings?.join(" ") ||
      (save && (save.game === "platinum" || platinumHacks.includes(save.game)) ? editionNote : "");
    hint.hidden = !hint.textContent;
    all.value = "";
    list.replaceChildren(
      ...(save ? sourceBoxes(save) : []).map(({ number, members }) => {
        const row = element("li", "save-box-row");
        const select = document.createElement("select");
        select.setAttribute("aria-label", "Box " + number + " goes to");
        select.append(...(Object.keys(labels) as Place[]).map((place) => option(place, labels[place])));
        select.value = edits[number] ?? saved[number];
        select.onchange = () => {
          edits[number] = select.value as Place;
          all.value = "";
          show();
        };
        row.append(boxContents("Box " + number, members), select);
        return row;
      }),
    );
    show();
  }
  fresh.onchange = onto.onchange = () => {
    chosen = true;
    show();
  };
  game.onchange = async () => {
    await open(game.value as Game);
    if (backupId && save && found) {
      try {
        await archive.label(backupId, save, found.change);
      } catch {
        backup.textContent = "Couldn’t update the game label. Check Backups → Game saves.";
      }
    }
  };
  remember.onchange = actions;
  stats.input.onchange = () => {
    actions();
    if (plan?.excluded && run) notes.replaceChildren(...changePreview(run, plan, stats.input.checked));
  };
  all.onchange = () => {
    for (const { number } of save?.boxes ?? []) edits[number] = all.value as Place;
    for (const select of list.querySelectorAll("select")) select.value = all.value;
    show();
  };
  // Save the original even if the player cancels, the run already matches, or the
  // editor needs help recognizing a game. Only a new file selection adds a copy.
  try {
    await open();
  } finally {
    // A preview failure must not cost a recovery point. A storage failure
    // still lets the player import the save.
    backupId = await archive.add(bytes, fileName, save, found?.change).then(point => point.id, () => undefined);
  }
  backup.classList.toggle("failed", !backupId);
  backup.textContent = backupId ? backupSuccess : backupFailure;
  host.folder.select(folder);
  cancel.onclick = dialog.querySelector<HTMLButtonElement>(".close")!.onclick = () => dialog.close();
  function finish() {
    showHiddenStats(stats.input.checked);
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
  if (!save) game.focus();
  dialog.scrollTop = 0;
  reviewLabel();
}
