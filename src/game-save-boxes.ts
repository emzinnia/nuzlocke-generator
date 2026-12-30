import { ApiError } from "./api-input.ts";
import { places, type GameSave, type Place } from "./game-save.ts";
import { searchKey } from "./utils/pokemon.ts";

// A new dump can have a different filename and different occupied boxes.
// Keep only exceptions to Boxed, including ones for temporarily empty boxes.
export function gameSaveBoxes(save: GameSave, changes: Record<number, Place> = {}) {
  const key = "nuzlocke-game-boxes-v1:" + [save.game, save.trainerId, searchKey(save.trainer)].join(":");
  const kept: Record<number, Place> = {};
  if (save.trainerId) {
    try {
      const stored = JSON.parse(localStorage.getItem(key) ?? "{}");
      if (stored && typeof stored === "object" && !Array.isArray(stored))
        for (let i = 1; i <= 32; i++)
          if (places.includes(stored[i]) && stored[i] !== "Boxed") kept[i] = stored[i];
    } catch {
      // A malformed preference or unavailable storage must never prevent an import.
    }
  }
  if (Array.isArray(changes)) throw new ApiError("Send boxes as an object.", 422);
  if (Object.keys(changes).length) {
    if (!save.trainerId) throw new ApiError("This save has no trainer ID.", 422);
    for (const [box, place] of Object.entries(changes)) {
      if (!save.boxes.some(({ number }) => number === Number(box)) || !places.includes(place))
        throw new ApiError("Choose a destination for a box in this save.", 422);
      if (place === "Boxed") delete kept[Number(box)];
      else kept[Number(box)] = place;
    }
    try {
      if (Object.keys(kept).length) localStorage.setItem(key, JSON.stringify(kept));
      else localStorage.removeItem(key);
    } catch {
      throw new ApiError("Could not remember box choices in this browser.", 507);
    }
  }
  const result: Record<number, Place> = {};
  for (const { number } of save.boxes) result[number] = kept[number] ?? "Boxed";
  return result;
}
