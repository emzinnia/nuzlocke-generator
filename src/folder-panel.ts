import type { Folder, runFolders } from "./folders.ts";
import { games } from "./games.ts";
import { mascots } from "./mascots.ts";
import type { Run } from "./run.ts";

export function folderPanel(folders: ReturnType<typeof runFolders>, paint: () => void) {
  const get = <T extends HTMLElement = HTMLButtonElement>(id: string) =>
    document.getElementById(id) as T;
  const list = get<HTMLElement>("folders");
  const heading = get<HTMLElement>("library-heading");
  const create = get("new-folder");
  const back = get("folder-back");
  const dialog = get<HTMLDialogElement>("folder-form");
  const name = get<HTMLInputElement>("folder-name");
  const destination = get<HTMLSelectElement>("move-destination");
  const message = get<HTMLElement>("folder-message");
  const error = get<HTMLElement>("folder-error");
  const submit = get("confirm-folder");
  let selected: string | undefined;
  const current = () => folders.all.find((f) => f.id === selected);
  function open(id?: string) {
    selected = id;
    paint();
    get<HTMLElement>("library-content").scrollTop = 0;
    (id ? back : create).focus();
  }
  function choices(select: HTMLSelectElement, id?: string) {
    select.replaceChildren(new Option("No folder", ""));
    for (const f of folders.all) select.add(new Option(f.name, f.id));
    select.value = id ?? "";
  }
  function edit(mode: "create" | "rename" | "delete" | "move", run?: Run) {
    const folder = current();
    const moving = mode === "move";
    const deleting = mode === "delete";
    const verb = { create: "Create", rename: "Save", delete: "Delete", move: "Move" }[mode];
    get<HTMLElement>("folder-action").textContent = {
      create: "New folder", rename: "Rename folder", delete: "Delete folder?", move: "Move Nuzlocke",
    }[mode];
    submit.textContent = verb;
    submit.classList.toggle("danger", deleting);
    message.hidden = !moving && !deleting;
    message.textContent = deleting
      ? "Remove “" + folder!.name + "”? All its Nuzlockes will return to the main list."
      : run?.title ?? "";
    error.hidden = true;
    destination.parentElement!.hidden = !moving;
    name.value = mode === "rename" ? folder!.name : "";
    choices(destination, folder?.id);
    destination.add(new Option("New folder…", "new"));
    const showName = () => {
      name.disabled = name.parentElement!.hidden = deleting || (moving && destination.value !== "new");
    };
    showName();
    destination.onchange = () => {
      showName();
      error.hidden = true;
      if (!name.disabled) name.focus();
    };
    name.oninput = () => (error.hidden = true);
    dialog.querySelector("form")!.onsubmit = (event) => {
      event.preventDefault();
      try {
        if (mode === "create") folders.create(name.value);
        else if (mode === "rename") folders.rename(folder!.id, name.value);
        else if (mode === "delete") folders.remove(folder!.id);
        else if (destination.value === "new") folders.create(name.value, run!.id);
        else folders.move(run!.id, destination.value || null);
        dialog.close();
        if (deleting) open();
      } catch (e) {
        error.textContent = (e as Error).message;
        error.hidden = false;
        if (!name.disabled) name.focus();
      }
    };
    dialog.showModal();
    if (deleting) get("cancel-folder").focus();
    else if (moving) destination.focus();
    else name.select();
  }
  create.onclick = () => edit("create");
  back.onclick = () => open();
  get("rename-folder").onclick = () => edit("rename");
  get("delete-folder").onclick = () => edit("delete");
  get("cancel-folder").onclick = () => dialog.close();

  function render(folder: Folder | undefined, deleted: boolean, visible: Map<string, Run>) {
    if (!folder) selected = undefined;
    const inside = !!folder && !deleted;
    back.hidden = get<HTMLElement>("folder-actions").hidden = !inside;
    create.hidden = inside || deleted;
    get("create-run").hidden = deleted;
    heading.textContent = deleted ? "Trash" : folder?.name ?? "Nuzlockes";
    list.hidden = deleted || inside || !folders.all.length;
    list.replaceChildren();
    if (list.hidden) return;
    for (const f of folders.all) {
      const button = get<HTMLTemplateElement>("folder-card").content.firstElementChild!.cloneNode(
        true,
      ) as HTMLButtonElement;
      button.querySelector("span")!.textContent = f.name;
      const inFolder = f.runs.flatMap((id) => visible.get(id) ?? []);
      button.querySelector("small")!.textContent = String(inFolder.length);
      for (const game of [...new Set(inFolder.map((run) => run.game))].slice(0, 3)) {
        const image = new Image();
        image.src = mascots[games[game].sprite];
        image.alt = "";
        button.querySelector(".folder-games")!.append(image);
      }
      button.ariaLabel = "Open folder " + f.name;
      button.dataset.tooltip = f.name;
      button.onclick = () => open(f.id);
      list.append(button);
    }
  }
  return {
    current, render, choices,
    browse(id: string) { selected = folders.containing(id)?.id; },
    move: (run: Run) => edit("move", run),
  };
}
