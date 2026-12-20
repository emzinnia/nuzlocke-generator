import { ApiError } from "./api.ts";
import type { LocalEdit } from "./edit-history.ts";
import { validTitle } from "./library.ts";
import { isUUID } from "./run.ts";

export type Folder = { id: string; name: string; runs: string[] };
const key = "nuzlocke-folders-v1";
const normalize = (name: string) => name.normalize().toLowerCase();

function read(): Folder[] {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? "[]");
    const names = new Set<string>();
    const ids = new Set<string>();
    const runs = new Set<string>();
    if (!Array.isArray(data)) return [];
    for (const folder of data) {
      const { id, name, runs: members } = folder;
      if (!isUUID(id) || ids.has(id) || !validTitle(name) || names.has(normalize(name))) return [];
      ids.add(id);
      names.add(normalize(name));
      if (!Array.isArray(members)) return [];
      for (const member of members) {
        if ((member !== "red" && !isUUID(member)) || runs.has(member)) return [];
        runs.add(member);
      }
    }
    return data;
  } catch {
    return [];
  }
}

// Folders organize this profile's library. A folder can only contain run IDs.
export function runFolders(
  active: () => string,
  hasRun: (id: string) => boolean,
  record: LocalEdit,
  refresh: () => void,
) {
  let folders = read();
  function reload() {
    folders = read();
    refresh();
  }
  window.addEventListener("storage", (event) => {
    if (event.key === key || event.key === null) reload();
  });

  function write(before: Folder[], after: Folder[]) {
    // A storage event from another tab may still be queued.
    if (JSON.stringify(read()) !== JSON.stringify(before)) {
      reload();
      throw new ApiError("Folders changed in another tab. Try again.", 409);
    }
    try {
      localStorage.setItem(key, JSON.stringify(after));
    } catch {
      throw new ApiError("Could not save folders in this browser.", 507);
    }
    folders = after;
    refresh();
  }
  function commit(next: Folder[], label: string) {
    const previous = folders;
    write(previous, next);
    if (!label) return;
    record(active(), label, {
      available: (dir) => folders === (dir === "undo" ? next : previous),
      undo: () => write(next, previous),
      redo: () => write(previous, next),
    });
  }
  function find(id: string) {
    const folder = folders.find((f) => f.id === id);
    if (!folder) throw new ApiError("Unknown folder.", 404);
    return folder;
  }
  function checkedName(input: string, except?: string) {
    const name = typeof input === "string" ? input.trim() : "";
    if (!validTitle(name)) throw new ApiError("Enter a folder name of 1–64 characters.", 422);
    if (folders.some((f) => f.id !== except && normalize(f.name) === normalize(name)))
      throw new ApiError("A folder with this name already exists.", 409);
    return name;
  }
  function checkRun(id: string) {
    if (!hasRun(id)) throw new ApiError("Choose an existing Nuzlocke outside Trash.", 404);
  }
  const containing = (id: string) => folders.find((f) => f.runs.includes(id));
  const without = (id: string) =>
    folders.map((f) => f.runs.includes(id) ? { ...f, runs: f.runs.filter((r) => r !== id) } : f);

  function create(input: string, runId?: string) {
    const name = checkedName(input);
    if (runId !== undefined) checkRun(runId);
    const folder = { id: crypto.randomUUID(), name, runs: runId ? [runId] : [] };
    commit([...(runId ? without(runId) : folders), folder], "create folder");
    return folder.id;
  }
  function rename(id: string, input: string) {
    const current = find(id);
    const name = checkedName(input, id);
    if (current.name !== name)
      commit(folders.map((f) => f === current ? { ...f, name } : f), "rename folder");
  }
  function remove(id: string) {
    const current = find(id);
    commit(folders.filter((f) => f !== current), "delete folder");
  }
  function move(runId: string, destination: string | null, creating = false) {
    checkRun(runId);
    if (destination !== null) find(destination);
    if ((containing(runId)?.id ?? null) === destination) return;
    const next = without(runId).map((f) =>
      f.id === destination ? { ...f, runs: [...f.runs, runId] } : f,
    );
    // Undoing run creation moves it to Trash, preserving its folder for restore.
    commit(next, creating ? "" : "move Nuzlocke");
  }

  return {
    get all() {
      return folders;
    },
    containing,
    create,
    rename,
    remove,
    move,
  };
}
