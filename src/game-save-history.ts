import { find } from "./editor-dom.ts";
import { archiveLimit, gameSaveName, type GameSaveArchive, type GameSaveBackup } from "./game-save-backups.ts";
import { games, hackOf } from "./games.ts";
import { mascots } from "./mascots.ts";
import { downloadFile } from "./result.ts";
import { element, partyPreview } from "./save-preview.ts";
import { typeColors } from "./utils/type-color.ts";

// File names can include punctuation or scripts outside the Latin alphabet.
const key = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

function size(bytes: number) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return Math.ceil(bytes / 1024) + " KiB";
  return (bytes / 1024 / 1024).toFixed(1) + " MiB";
}

export function gameSaveHistory(archive: GameSaveArchive, attempt: (job: () => Promise<unknown>) => () => Promise<void>) {
  const search = find<HTMLInputElement>("#game-backup-search");
  const list = find("#game-backup-list");
  const empty = find("#game-backup-none");
  const total = find("#game-backup-total");
  const add = find<HTMLButtonElement>("#game-backup-add");
  const picker = find<HTMLInputElement>("#game-backup-files");
  const feedback = find("#game-backup-feedback");
  let entries: GameSaveBackup[] = [];
  let generation = 0;

  function row(file: GameSaveBackup) {
    const item = element("li", "");
    const stamp = new Date(file.at).toLocaleString([], { dateStyle: "medium", timeStyle: "medium" });
    const identity = [file.game && games[file.game].name, file.trainer, file.trainerId && "ID " + file.trainerId,
      file.time && file.time + " played", file.badges !== undefined && file.badges + (file.badges === 1 ? " badge" : " badges")];
    const progress = identity.filter(Boolean).join(" · ");
    const info = element("div", "game-backup-info");
    const name = element("strong", "", file.fileName);
    name.dir = "auto";
    info.append(name, element("span", "", progress || "Game not identified"),
      element("small", "", stamp + " · " + size(file.size)));
    if (file.game) {
      const mascot = new Image();
      mascot.src = mascots[games[file.game].sprite];
      mascot.alt = "";
      item.append(mascot);
    }
    const actions = element("div", "game-backup-actions");
    const download = element("button", "download");
    download.dataset.tooltip = "Download";
    // Reused names can even have the same upload time to the second.
    const label = file.fileName + " from " + stamp + (progress ? " (" + progress + ")" : "");
    download.ariaLabel = "Download " + label;
    download.onclick = attempt(async () => {
      const bytes = await archive.read(file.id);
      downloadFile(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/octet-stream" }), file.fileName);
    });
    const remove = element("button", "delete");
    remove.dataset.tooltip = "Delete";
    remove.ariaLabel = "Delete " + label;
    remove.onclick = attempt(async () => {
      if (!confirm("Delete the backup of " + label + "? This removes only this copy from this browser.")) return;
      await archive.remove(file.id);
      search.focus();
    });
    actions.append(download, remove);
    item.append(info, actions);
    if (file.game && file.party?.length) {
      const team = element("div", "game-backup-party save-preview compact");
      team.style.setProperty("--slots", String(file.party.length));
      team.append(partyPreview(file.party, { ...typeColors, ...hackOf(file.game)?.typeColors }));
      item.append(team);
    }
    return item;
  }

  function render() {
    const query = key(search.value);
    const shown = query ? entries.filter((file) =>
      key([file.fileName, file.game && games[file.game].name, file.trainer, file.trainerId,
        ...(file.party?.flatMap(m => [m.name, m.species]) ?? [])].join(" ")).includes(query),
    ) : entries;
    const count = shown.length;
    total.textContent = count + (count === 1 ? " file" : " files") + " · " + size(shown.reduce((sum, f) => sum + f.size, 0));
    empty.hidden = count > 0;
    empty.textContent = entries.length ? "No game saves match your search."
      : "Uploads appear here automatically. Add older .sav, .dsv, .srm or .sa1 files without changing your run. Older Nuzlocke backups don’t contain game files.";
    list.replaceChildren(...shown.map(row));
  }
  search.oninput = () => {
    list.scrollTop = 0;
    render();
  };
  async function load() {
    const token = ++generation;
    const files = await archive.list();
    if (token !== generation) return;
    entries = files;
    render();
  }
  add.onclick = () => picker.click();
  picker.onchange = attempt(async () => {
    const files = Array.from(picker.files ?? []);
    picker.value = "";
    if (!files.length || add.disabled) return;
    add.disabled = true;
    feedback.hidden = false;
    feedback.classList.remove("failed");
    const failed: string[] = [];
    try {
      // Read one at a time so a large selection never has to fit in memory.
      for (const [i, file] of files.entries()) {
        feedback.textContent = "Saving " + (i + 1) + " of " + files.length + "…";
        if (!gameSaveName.test(file.name) || !file.size || file.size > archiveLimit) {
          failed.push(file.name + " (choose a nonempty game save up to 16 MiB)");
          continue;
        }
        try {
          await archive.backup(new Uint8Array(await file.arrayBuffer()), file.name);
        } catch {
          failed.push(file.name + " (check file access and browser space)");
        }
      }
    } finally {
      add.disabled = false;
    }
    search.value = "";
    list.scrollTop = 0;
    feedback.classList.toggle("failed", !!failed.length);
    feedback.textContent = "Saved " + (files.length - failed.length) + " of " + files.length + "."
      + (failed.length ? " Couldn’t save " + failed.join(", ") + ". Keep the originals." : " Your run is unchanged.");
    await load();
  });
  return {
    get adding() { return add.disabled; },
    reset() {
      generation++;
      search.value = "";
      entries = [];
      list.replaceChildren();
      total.textContent = "";
      empty.hidden = true;
      if (!add.disabled) feedback.hidden = true;
    },
    load,
  };
}
