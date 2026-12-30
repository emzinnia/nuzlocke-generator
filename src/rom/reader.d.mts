import type { GameDefinition } from "../game-definition.ts";
import type { Game } from "../games.ts";

export type Layout = { code: string; revision: number; game: Game; name: string; levels: number; evolutions: number };
export const layouts: readonly Layout[];
export type RomOptions = { levels?: number | false; evolutions?: number | false };
export type Dictionary = { species: string[]; abilities: string[]; moves: string[] };
export type ReadRom = {
  base: Game;
  code: string;
  revision: number;
  fingerprint: string;
  addresses: Record<string, number>;
  warnings: string[];
  definition: GameDefinition;
};
export function readGameRom(bytes: Uint8Array, dictionary: Dictionary, options?: RomOptions): Promise<ReadRom>;
export const gameBuilds: readonly { fingerprint: string; games: readonly Game[] }[];
export const maxBuildBytes: number;
export function gamesForFingerprint(fingerprint: string): Game[];
export function matchGameBuild(bytes: Uint8Array): Promise<{ fingerprint: string; games: Game[] }>;
