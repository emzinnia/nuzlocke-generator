import { ApiError } from "./api-input.ts";
import { backupDatabase, request } from "./backup-database.ts";
import { openGameSave, type GameSave } from "./game-save.ts";
import { isGame, type Game } from "./games.ts";
import { createRun } from "./library.ts";
import { layoutFormat } from "./rom/layout.mjs";
import { saveParty } from "./save-summary.ts";
import type { Converted } from "./v1-save.ts";

export const gameSaveName = /\.(sav|dsv|srm|sa1)$/i;
export const gameSaveLimit = 0x100000;
// Custom layouts accept larger files than the automatic game reader.
export const archiveLimit = layoutFormat.maxSample;
export const backupSuccess = "Original saved in this browser under Backups → Game saves.";
export const backupFailure = "Couldn’t back up this game save in this browser. Keep the original file.";

type Summary = {
  game: Game;
  trainer: string;
  trainerId: string;
  time?: string;
  badges?: number;
  party?: ReturnType<typeof saveParty>;
};
export type GameSaveBackup = {
  id: string;
  at: number;
  fileName: string;
  size: number;
} & Partial<Summary>;
type StoredPoint = GameSaveBackup & { sequence: number };

function partyFrom(change: Converted["change"]) {
  return change.copy ? saveParty(createRun(change)) : [];
}

function summary(save: GameSave, change: Converted["change"]): Summary {
  const { game, trainer, trainerId } = save;
  const time = change.trainer?.time;
  const wins = change.copy?.journal?.filter((entry) => entry.kind === "win");
  const details: Summary = { game, trainer, trainerId, ...(time && { time }),
    ...(wins && save.badgesRead !== false && { badges: wins.length }) };
  try {
    details.party = partyFrom(change);
  } catch {
    // A failed preview must never prevent saving the original file.
  }
  return details;
}

// Each selection is a separate recovery point, including a re-upload of the same
// name. These files never enter a run, the sync queue, or .nuz backup rotation.
export function gameSaveArchive(guest: boolean) {
  const database = backupDatabase("nuzlocke-game-saves", points =>
    points.createIndex("sequence", "sequence", { unique: true }));
  const changes = new EventTarget();
  function owner() {
    if (guest) throw new ApiError("Only the owner can use game save backups.", 403);
  }
  function validate(bytes: Uint8Array, fileName: string) {
    owner();
    if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > archiveLimit)
      throw new ApiError("Pass a nonempty game save up to 16 MiB.", 422);
    if (typeof fileName !== "string" || !gameSaveName.test(fileName) || /[\/\\\0]/.test(fileName))
      throw new ApiError("Use a .sav, .dsv, .srm or .sa1 file name without a path.", 422);
  }
  async function access<T>(mode: IDBTransactionMode, job: (points: IDBObjectStore, files: IDBObjectStore) => Promise<T>) {
    owner();
    try {
      const result = await database(mode, job);
      if (mode === "readwrite") changes.dispatchEvent(new Event("change"));
      return result;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError("Game save storage is unavailable or full in this browser.", 507);
    }
  }
  async function lookup(points: IDBObjectStore, id: string) {
    const point: StoredPoint | undefined = typeof id === "string" ? await request(points.get(id)) : undefined;
    if (!point) throw new ApiError("Unknown game save backup.", 404);
    return point;
  }
  async function add(bytes: Uint8Array, fileName: string, save?: GameSave, change?: Converted["change"]) {
    validate(bytes, fileName);
    const copy = new Uint8Array(bytes);
    const point: GameSaveBackup = {
      id: crypto.randomUUID(), at: Date.now(), fileName, size: copy.byteLength,
      ...(save && change && summary(save, change)),
    };
    return access("readwrite", async (points, files) => {
      // Clocks can go backwards or give many uploads the same timestamp.
      // The write transaction serializes this ordering across browser tabs.
      const last = await request(points.index("sequence").openKeyCursor(null, "prev"));
      points.add({ ...point, sequence: Number(last?.key ?? 0) + 1 });
      files.add(copy, point.id);
      return point;
    });
  }
  function read(id: string) {
    return access("readonly", async (points, files) => {
      const point = await lookup(points, id);
      const bytes: Uint8Array | undefined = await request(files.get(id));
      if (!(bytes instanceof Uint8Array) || bytes.length !== point.size)
        throw new ApiError("This game save backup is damaged.", 422);
      return bytes;
    });
  }
  async function fillParty(point: GameSaveBackup) {
    // Recognized files from the first release only have a trainer and game.
    // Decode those once, outside the transaction, using the saved game choice.
    try {
      const save = await openGameSave(await read(point.id), { game: point.game, fileName: point.fileName });
      point.party = partyFrom(save.read().change);
      // Cache only the party. Never rewrite the original, recreate a deleted
      // file, or undo a game choice made while the file was being read.
      await database("readwrite", async (points) => {
        const current = await lookup(points, point.id);
        if (current.game === point.game && !current.party) points.put({ ...current, party: point.party });
      });
    } catch {
      // One unreadable file or a full browser must not hide the rest of the list.
    }
  }
  return {
    changes, add, read,
    // A paired version or a ROM hack may only be known after the first preview.
    // Only change the label, never the bytes or a deleted entry.
    async label(id: string, save: GameSave, change: Converted["change"]) {
      const details = summary(save, change);
      await access("readwrite", async (points) => {
        const { at, fileName, size, sequence } = await lookup(points, id);
        points.put({ id, at, fileName, size, sequence, ...details });
      });
    },
    async backup(bytes: Uint8Array, fileName: string, game?: Game) {
      validate(bytes, fileName);
      if (game !== undefined && !isGame(game)) throw new ApiError("Unknown game.", 422);
      if (bytes.length > gameSaveLimit) return add(bytes, fileName);
      const copy = new Uint8Array(bytes);
      let save: GameSave | undefined;
      let change: Converted["change"] | undefined;
      try {
        save = await openGameSave(copy, { fileName, game });
        change = save.read().change;
      } catch {
        // A file that the editor can't interpret may still be recoverable.
      }
      return add(copy, fileName, save, change);
    },
    async list() {
      const entries = await access("readonly", async (points) => {
        const all: StoredPoint[] = await request(points.index("sequence").getAll());
        return all.reverse().map(({ sequence, ...point }) => point);
      });
      for (const entry of entries) {
        if (entry.game && !entry.party && entry.size <= gameSaveLimit) await fillParty(entry);
      }
      return entries;
    },
    remove(id: string) {
      return access("readwrite", async (points, files) => {
        await lookup(points, id);
        points.delete(id);
        files.delete(id);
      });
    },
  };
}
export type GameSaveArchive = ReturnType<typeof gameSaveArchive>;
