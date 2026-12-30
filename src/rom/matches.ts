import { ApiError, object } from "../api-input.ts";
import { describeGame, games, hackOf, isGame, validCustomGame, type GameChoice } from "../games.ts";
import { gamesForFingerprint, matchGameBuild as published } from "./reader.mjs";

const storeName = "matches";
const unavailable = () => new ApiError("Browser storage is unavailable. Check your storage settings.", 503);

// A private file match contains only the fingerprint and a reviewed game
// choice. No file, handle, path, save, player fields or run ID is needed.
function check(input: unknown): GameChoice {
  object(input, ["game", "customGame"]);
  const { game, customGame } = input as GameChoice;
  if (!isGame(game) || (customGame !== undefined && (hackOf(game) || !validCustomGame(customGame, game))))
    throw new ApiError("Choose a listed game or a valid custom game.", 422);
  return structuredClone({ game, ...(customGame && { customGame }) });
}
export function buildName(choice: GameChoice) {
  const hack = hackOf(choice.game);
  return hack ? [games[choice.game].name, "v" + hack.version,
    games[choice.game].name.endsWith(" " + hack.mode) ? "" : hack.mode].filter(Boolean).join(" · ") : describeGame(choice);
}

async function request<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    if (!globalThis.indexedDB) return reject(unavailable());
    let blocked = false;
    const query = indexedDB.open("nuzlocke-build-matches", 1);
    query.onupgradeneeded = () => query.result.createObjectStore(storeName, { keyPath: "fingerprint" });
    query.onerror = () => reject(unavailable());
    query.onblocked = () => { blocked = true; reject(unavailable()); };
    query.onsuccess = () => {
      const db = query.result;
      if (blocked) return db.close();
      try {
        const tx = db.transaction(storeName, mode);
        const result = run(tx.objectStore(storeName));
        tx.oncomplete = () => resolve(result.result);
        tx.onabort = () => reject(tx.error?.name === "ConstraintError"
          ? new ApiError("This file already has a match. Forget that match before replacing it.", 409) : unavailable());
      } catch {
        reject(unavailable());
      } finally {
        db.close();
      }
    };
  });
}

export async function rememberGameBuild(fingerprint: string, input: unknown) {
  if (gamesForFingerprint(fingerprint).length)
    throw new ApiError("This build is listed already. Choose a mode when you play.", 409);
  const choice = check(input);
  await request("readwrite", store => store.add({ fingerprint, choice }));
  return { fingerprint, choice };
}
export async function forgetGameBuild(fingerprint: string) {
  gamesForFingerprint(fingerprint);
  await request("readwrite", store => store.delete(fingerprint));
}
export async function rememberedGameBuilds() {
  const rows = await request("readonly", store => store.getAll());
  return rows.map(({ fingerprint, choice }) => {
    try {
      const saved = check(choice);
      return { fingerprint: String(fingerprint), name: buildName(saved), choice: saved };
    } catch {
      return { fingerprint: String(fingerprint), name: "Unavailable game" };
    }
  });
}
export async function matchGameBuild(bytes: Uint8Array): Promise<Awaited<ReturnType<typeof published>> & {
  remembered?: GameChoice; unavailable?: boolean;
}> {
  const result = await published(bytes);
  if (result.games.length) return result;
  try {
    const row = await request("readonly", store => store.get(result.fingerprint));
    return row ? { ...result, remembered: check(row.choice) } : result;
  } catch {
    // The public lookup still works in private or storage-limited contexts.
    return { ...result, unavailable: true };
  }
}
