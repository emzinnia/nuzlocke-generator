import { ApiError, fromSave } from "./api.ts";
import "./backups.css";
import { artFor } from "./appearance.ts";
import { backups, keepStorage, storageState, type Backup } from "./backups.ts";
import { find } from "./editor-dom.ts";
import type { GameSaveArchive } from "./game-save-backups.ts";
import { gameSaveHistory } from "./game-save-history.ts";
import { downloadFile } from "./result.ts";
import { isGame } from "./games.ts";
import { validChange, validTitle, type Change } from "./library.ts";
import type { manager } from "./manager.ts";
import { cut } from "./utils/pokemon.ts";
import { decodeSave } from "./save.ts";
import type { Client, View } from "./sync.ts";

const day = (time: number) => new Date(time).toDateString();
function moment(at: number) {
  const time = new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const now = Date.now();
  if (day(at) === day(now)) return "Today, " + time;
  if (day(at) === day(now - 24 * 60 * 60 * 1000)) return "Yesterday, " + time;
  return shortDate(at) + ", " + time;
}
function shortDate(at: number) {
  const old = new Date(at).getFullYear() !== new Date().getFullYear();
  return new Date(at).toLocaleDateString([], {
    month: "short", day: "numeric", ...(old && { year: "numeric" }),
  });
}

export function backupPanel(options: {
  gameFiles: GameSaveArchive;
  client: () => Client | undefined;
  library: () => ReturnType<typeof manager>;
  current: () => View | undefined;
  guest: boolean;
}) {
  const dialog = find<HTMLDialogElement>("#backups");
  const picker = find<HTMLSelectElement>("#backup-run");
  const list = find("#backup-list");
  const error = find("#backup-error");
  const now = find<HTMLButtonElement>("#backup-now");
  const keep = find<HTMLButtonElement>("#keep-storage");
  const warning = find("#storage-warning");
  const runs = find("#run-backups");
  const files = find("#game-backups");
  const showRuns = find("#show-run-backups");
  const showFiles = find("#show-game-backups");
  let dismissed = false;
  const store = backups(!options.guest, () => {
    if (dialog.open && !runs.hidden) void attempt(paint)();
    void check();
  });

  async function check() {
    const state = await storageState();
    warning.hidden = dismissed || (!state.low && !store.failed.size);
    find("#storage-warning p").textContent = state.low
      ? "This device is almost out of space. Download your Nuzlockes so you don’t lose changes."
      : "The last automatic backup didn’t save.";
    return state;
  }

  async function restore(id: string, title?: string) {
    const found = await store.read(id);
    if (!found) throw new ApiError("Unknown backup.", 404);
    const { point, bytes } = found;
    let change: Change & { action: "create" };
    try {
      const save = decodeSave(bytes);
      if (!isGame(save.game ?? "red")) throw Error();
      const suffix = " (" + moment(point.at) + ")";
      change = fromSave(save, title ?? cut(save.title, 64 - suffix.length) + suffix);
    } catch {
      throw new ApiError("This backup is damaged. Try an older one.", 422);
    }
    if (!validTitle(change.title)) throw new ApiError("Invalid title.", 422);
    const client = options.client();
    if (!validChange(change)) throw new ApiError("This backup is damaged. Try an older one.", 422);
    if (!client?.change(change)) throw new ApiError("Could not restore this backup.", 409);
    if (point.style)
      client.change({
        action: "style", id: crypto.randomUUID(), runId: change.id, style: point.style,
      });
    const library = options.library();
    library.choose(change.id);
    const folder = library.folders.containing(point.run);
    if (folder)
      try {
        library.folders.move(change.id, folder.id, true);
      } catch {
        /* It stays in the main list. */
      }
    return change.id;
  }

  async function download(id: string) {
    const found = await store.read(id);
    if (!found) throw new ApiError("Unknown backup.", 404);
    const stamp = new Date(found.point.at).toLocaleString("sv").slice(0, 16).replace(":", ".");
    const name = (found.point.title + " " + stamp).replace(/[\\/:*?"<>|]/g, "-") + ".nuz";
    downloadFile(new Blob([found.bytes as Uint8Array<ArrayBuffer>], { type: "application/octet-stream" }), name);
  }
  const attempt = (job: () => Promise<unknown>) => async () => {
    error.hidden = true;
    try {
      await job();
    } catch (reason) {
      error.textContent =
        reason instanceof ApiError ? reason.message : "Backups aren’t available in this browser.";
      error.hidden = false;
    }
  };

  function row(point: Backup) {
    const item = document.createElement("li");
    const text = document.createElement("div");
    const time = document.createElement("strong");
    time.textContent = moment(point.at);
    const detail = document.createElement("small");
    detail.textContent = point.party.length + " in party · " + point.total + " in total";
    text.append(time, detail);
    const lineup = document.createElement("div");
    lineup.className = "backup-team";
    for (const { species, details } of point.party) {
      const image = new Image();
      image.src = artFor(species, details).icon;
      image.alt = species;
      lineup.append(image);
    }
    const open = document.createElement("button");
    open.type = "button";
    open.textContent = "Restore";
    open.ariaLabel = "Restore " + moment(point.at);
    // Without its own storage the editor can't take the copy, but the file still downloads.
    open.disabled = !options.client();
    open.onclick = attempt(async () => {
      await restore(point.id);
      dialog.close();
    });
    const save = document.createElement("button");
    save.type = "button";
    save.className = "download";
    save.ariaLabel = "Download " + moment(point.at);
    save.dataset.tooltip = "Download";
    save.onclick = attempt(() => download(point.id));
    item.append(text, lineup, open, save);
    return item;
  }

  async function paintRuns() {
    const points = await store.list();
    const views = options.library().views;
    const names = new Map<string, string>();
    for (const { run } of views?.values() ?? []) if (!run.deleted) names.set(run.id, run.title);
    for (const p of points)
      if (!names.has(p.run)) names.set(p.run, p.title + (views?.has(p.run) ? " (in Trash)" : ""));
    const chosen = picker.value;
    picker.replaceChildren(...[...names].map(([id, title]) => new Option(title, id)));
    const active = options.current()?.run.id;
    picker.value = names.has(chosen) ? chosen : active && names.has(active) ? active : (points[0]?.run ?? "");
    picker.hidden = !names.size;
    const shown = points.filter((p) => p.run === picker.value);
    list.replaceChildren(...shown.map(row));
    find("#backup-none").hidden = !!shown.length;
    const run = views?.get(picker.value)?.run;
    now.disabled = !run || run.deleted;
  }
  const history = gameSaveHistory(options.gameFiles, attempt);
  async function paint() {
    if (files.hidden) await paintRuns();
    else await history.load();
    const { persisted } = await check();
    keep.hidden = persisted;
    find("#backup-storage").textContent = persisted
      ? "This browser keeps backups even when space runs low."
      : "This browser may clear backups when space runs low.";
  }
  function select(game: boolean) {
    runs.hidden = game;
    files.hidden = !game;
    showRuns.ariaPressed = String(!game);
    showFiles.ariaPressed = String(game);
    find("#backup-about").textContent = game
      ? "Originals stay in this browser, even if you cancel an import."
      : "Backups live in this browser. Restoring opens a copy.";
    return paint();
  }
  showRuns.onclick = attempt(() => select(false));
  showFiles.onclick = attempt(() => select(true));
  options.gameFiles.changes.addEventListener("change", () => {
    if (dialog.open && !files.hidden && !history.adding) void attempt(paint)();
  });
  const show = attempt(async () => {
    if (options.guest) return;
    picker.value = "";
    history.reset();
    // Open with the current run selected, even on a slow first database read.
    // If run backups fail, the other tab must still be reachable.
    try {
      await select(false);
    } finally {
      if (!dialog.open) dialog.showModal();
    }
  });
  find("#open-backups").onclick = () => {
    find("#menu").hidePopover();
    find("#menu-button").focus();
    void show();
  };
  picker.onchange = attempt(paint);
  now.onclick = attempt(async () => {
    const view = options.library().views.get(picker.value);
    if (view) await store.now(view);
  });
  keep.onclick = attempt(async () => {
    if (!(await keepStorage()))
      throw new ApiError("The browser said no. Download a backup to keep it somewhere safe.");
    await paint();
  });
  find("#storage-warning .open").onclick = () => void show();
  find("#storage-warning .close").onclick = () => {
    dismissed = true;
    warning.hidden = true;
  };

  let asked = false;
  return {
    store, restore, gameFiles: options.gameFiles,
    watch(views: Map<string, View>) {
      store.watch(views.values());
      if (asked || options.guest || !views.size) return;
      asked = true;
      void check();
      // Firefox asks the person, so leave that to the button.
      if (!("mozInnerScreenX" in window)) void keepStorage();
    },
  };
}
export type BackupPanel = ReturnType<typeof backupPanel>;
