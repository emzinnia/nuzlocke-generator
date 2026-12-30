import abilities from "../../data/core/abilities.json" with { type: "json" };
import species from "../../data/core/pokemon.json" with { type: "json" };
import { moveChoices } from "../move-catalog.ts";
import { checkDefinition } from "../game-definition.ts";
import { ApiError } from "../api-input.ts";
import { scanRandomizerLog, readRandomizerLog, type LogOptions } from "./randomizer.mjs";
import { gameBuilds, maxBuildBytes, layouts, readGameRom, type RomOptions } from "./reader.mjs";

const dictionary = { species, abilities, moves: moveChoices(3).map(m => m.value) };
export const romReader = { layouts, dictionary, gameBuilds, maxBuildBytes, minBytes: 16 * 1024 * 1024, maxBytes: 32 * 1024 * 1024 };

// Neither the bytes nor the source file metadata enter the run. The author
// chooses whether to use the reviewed data in a regular game definition.
export async function inspectGameRom(bytes: Uint8Array, options?: RomOptions) {
  try {
    const result = await readGameRom(bytes, dictionary, options);
    checkDefinition(result.definition);
    return result;
  } catch (e) {
    throw new ApiError(e instanceof Error ? e.message : "Unable to read this game.", 422);
  }
}

export function scanLog(text: string) {
  try { return scanRandomizerLog(text); }
  catch (e) { throw new ApiError(e instanceof Error ? e.message : "Check the randomizer log.", 422); }
}

export function inspectRandomizer(text: string, options?: LogOptions) {
  try {
    const report = readRandomizerLog(text, dictionary, options);
    checkDefinition(report.definition);
    return report;
  } catch (e) {
    throw new ApiError(e instanceof Error ? e.message : "Check the randomizer log.", 422);
  }
}
