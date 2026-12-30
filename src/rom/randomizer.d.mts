import type { GameDefinition } from "../game-definition.ts";
import type { Dictionary } from "./reader.mjs";

type Base = "emerald" | "ruby" | "sapphire" | "firered" | "leafgreen";
type Section = "traits" | "movesets" | "evolutions" | "encounters";
export type LogOptions = Partial<Record<Section, boolean>> & { trainers?: number[] };
export type ScannedLog = {
  base: Base; version: string;
  counts: Record<Section | "starters", number>;
  trainers: { id: number; name: string; size: number }[];
};
export type ReadLog = { base: Base; version: string; warnings: string[]; definition: GameDefinition };
export const randomizerFormat: { tool: string; version: string; maxBytes: number; games: readonly Base[] };
export function scanRandomizerLog(text: string): ScannedLog;
export function readRandomizerLog(text: string, dictionary: Dictionary, options?: LogOptions): ReadLog;
