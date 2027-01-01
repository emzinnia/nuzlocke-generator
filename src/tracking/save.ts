import { ApiError, object } from "../api-input.ts";
import { openGameSave, places, saveGames, type GameSave, type Place } from "../game-save.ts";
import { gbaEditions } from "../rom/cfru.ts";
import { platinumHacks } from "../hack-save.ts";
import { games } from "../games.ts";
import type { Run } from "../run.ts";
import { requireTrainer, review, type Links } from "./review.ts";
import { matchChoices, type Choices } from "./matches.ts";

export function boxChoices(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
    Object.entries(value).some(([key, place]) => !/^([1-9]|[12]\d|3[0-2])$/.test(key) || !places.includes(place)))
    throw new ApiError("Choose a destination for each PC box, 1 to 32.", 422);
  return value as Record<number, Place>;
}

export async function trackedSave(run: Run, bytes: Uint8Array) {
  if (run.customGame || !saveGames.includes(run.game)) throw new ApiError("Save tracking supports Red through White 2, Renegade Platinum, Radical Red 4.1 and Odyssey 4.1.1.", 422);
  if (!(bytes instanceof Uint8Array) || ![0x8000, 0x20000, 0x80000].some((n) => bytes.length >= n && bytes.length < n + 4096))
    throw new ApiError("Choose a complete in-game save (.sav, .srm or .dsv).", 422);
  // Detect the layout from the bytes first. Share the selected edition with
  // the importer for formats that cannot distinguish a patch or version.
  let save: GameSave;
  try {
    save = await openGameSave(bytes, platinumHacks.includes(run.game) || gbaEditions.includes(run.game) ? { game: run.game } : { fileName: games[run.game].name });
  } catch (error) {
    if (gbaEditions.includes(run.game) && error instanceof Error) throw new ApiError(error.message, 422);
    throw new ApiError("Couldn’t read a complete save. Finish saving in the game and try again.", 422);
  }
  if (save.importOnly) throw new ApiError(save.importOnly, 422);
  if (save.game !== run.game) throw new ApiError("Choose a save from " + games[run.game].name + ".", 422);
  requireTrainer(run, save.trainer, save.trainerId);
  return save;
}

export function reviewSave(run: Run, save: GameSave, boxes: Record<number, Place>, links?: Links, choices?: Choices) {
  requireTrainer(run, save.trainer, save.trainerId);
  // A mapped graveyard is evidence for review. Keep the ordinary storage destination
  // in the underlying plan so an unchecked suggestion cannot kill a Pokémon.
  const safe = Object.fromEntries(Object.entries(boxes).map(([n, p]) => [n, p === "Dead" ? "Boxed" : p]));
  const { change, signals } = save.observe(safe);
  if (!change.copy?.members.some((m) => m.slot)) throw new ApiError("No party found. Try again after saving with a Pokémon in your party.", 422);
  const result = review(run, { change, badgesUnknown: save.badgesRead === false, signals: signals.map((s) => ({
    ...s, hatched: s.egg === false,
    reason: s.egg ? undefined : s.box && boxes[s.box] === "Dead" ? "In PC Box " + s.box + " · mapped to Dead" : s.hp === 0 ? "Saved at 0 HP" : undefined,
  })) }, links, choices);
  if (save.warnings) result.preview.warnings.push(...save.warnings);
  return { ...result, change };
}

export async function readTrackedSave(run: Run, bytes: Uint8Array, options: unknown = {}) {
  object(options, ["boxes", "matches"]);
  const boxes = boxChoices(options.boxes ?? {});
  const choices = options.matches === undefined ? undefined : matchChoices(options.matches);
  const save = await trackedSave(run, bytes);
  const { preview } = reviewSave(run, save, boxes, undefined, choices);
  return { ...preview, boxes: save.boxes, trainer: save.trainer, trainerId: save.trainerId };
}
