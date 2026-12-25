import { openGameSave, saveGames, type GameSave, type Place } from "./game-save.ts";
import { games, type Game } from "./games.ts";
import type { Converted } from "./v1-save.ts";
import type { Host } from "./v1-import.ts";

const labels: Record<Place, string> = { Boxed: "Boxed", Dead: "Dead", Champs: "Champs", own: "Its own box", skip: "Leave out" };
const option = (value: string, text: string) => new Option(text, value);

// Shows what a save from the games holds, and where each PC box should go, before adding a run.
export async function importGame(bytes: Uint8Array, fileName: string, host: Host) {
  const dialog = document.querySelector<HTMLDialogElement>("#game-save")!;
  const part = <T extends HTMLElement>(id: string) => dialog.querySelector<T>("#game-save-" + id)!;
  const [game, title, folder] = [part<HTMLSelectElement>("game"), part<HTMLInputElement>("name"), part<HTMLSelectElement>("folder")];
  const [summary, error, list, notes, all] = [part("summary"), part("error"), part("boxes"), part("notes"), part<HTMLSelectElement>("all")];
  const [cancel, submit] = dialog.querySelectorAll<HTMLButtonElement>(".form-actions button");
  let save: GameSave | undefined;
  let found: Converted | undefined;
  let to: Record<number, Place> = {};
  let reading = 0;
  title.value = "";

  function show() {
    found = save?.read(to);
    submit.disabled = !found;
    dialog.querySelector<HTMLElement>("#game-save-places")!.hidden = !save?.boxes.length;
    notes.parentElement!.hidden = !found?.notes.length;
    if (!found) return;
    const { trainer } = found.change;
    title.placeholder = found.title;
    summary.textContent = [trainer?.name, `${found.party} in party`, `${found.boxed} in boxes`, trainer?.time && trainer.time + " played"].filter(Boolean).join(" · ");
    notes.replaceChildren(...found.notes.map((note) => Object.assign(document.createElement("li"), { textContent: note })));
  }
  async function open(choice?: Game) {
    const turn = ++reading;
    error.textContent = summary.textContent = title.placeholder = "";
    let next: GameSave | undefined;
    try {
      next = await openGameSave(bytes, { game: choice, fileName });
    } catch (problem) {
      if (turn === reading) error.textContent = (problem as Error).message;
    }
    if (turn !== reading) return;
    // Another version of the same game has the same boxes, so choices made for them stay.
    if (JSON.stringify(next?.boxes) !== JSON.stringify(save?.boxes)) to = {};
    save = next;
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
        select.value = to[number] ?? "Boxed";
        select.onchange = () => {
          to[number] = select.value as Place;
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
  game.onchange = () => open(game.value as Game);
  all.onchange = () => {
    for (const { number } of save?.boxes ?? []) to[number] = all.value as Place;
    for (const select of list.querySelectorAll("select")) select.value = all.value;
    show();
  };
  await open();
  folder.parentElement!.hidden = !host.folder.any();
  host.folder.select(folder);
  cancel.onclick = dialog.querySelector<HTMLButtonElement>(".close")!.onclick = () => dialog.close();
  dialog.querySelector("form")!.onsubmit = (event) => {
    event.preventDefault();
    if (!found) return;
    const change = { ...found.change, title: title.value.trim() || found.title };
    if (!host.add(change)) return;
    if (folder.value) host.folder.move(change.id, folder.value);
    dialog.close();
    host.open(change.id);
  };
  dialog.showModal();
  (save ? submit : game).focus();
}
