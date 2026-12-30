import { definitionDex } from "./definition-dex.ts";
import { moveTypeIn } from "./hacks.ts";
import { moveID } from "./move-catalog.ts";
import { hackOf, rosterGen } from "./games.ts";
import type { Run } from "./run.ts";
import type { Trainer } from "./trainer.ts";
import { searchKey } from "./utils/pokemon.ts";
import { typeColors } from "./utils/type-color.ts";

// A run's own types as "Name #rrggbb" and move types as "Move | Type", one on each line.
// Naming a type or move from the games changes it for this run.
export type CustomType = { name: string; color: string };
export type CustomMove = { name: string; type: string };
export const maxType = 40;
export const maxMove = 60;
const usable = (name: string) => !!searchKey(name) && !/[\n|]/.test(name);

export function readTypes(trainer?: Trainer): CustomType[] {
  const seen = new Set<string>();
  return (trainer?.types ?? "").split("\n").flatMap((line) => {
    const [, name = "", color = ""] = line.match(/^\s*(.*\S)\s*(#[\da-f]{6})\s*$/i) ?? [];
    const key = searchKey(name);
    if (!key || name.length > maxType || seen.has(key)) return [];
    seen.add(key);
    return [{ name, color: color.toLowerCase() }];
  });
}
export const writeTypes = (list: CustomType[]) => list.map((t) => `${t.name} ${t.color}`).join("\n");

export function readMoveTypes(trainer?: Trainer): CustomMove[] {
  const seen = new Set<string>();
  return (trainer?.moveTypes ?? "").split("\n").flatMap((line) => {
    const at = line.lastIndexOf("|");
    const name = line.slice(0, Math.max(0, at)).trim();
    const type = line.slice(at + 1).trim();
    const key = moveID(name);
    if (!key || !searchKey(type) || name.length > maxMove || type.length > maxType || seen.has(key)) return [];
    seen.add(key);
    return [{ name, type }];
  });
}
export const writeMoveTypes = (list: CustomMove[]) => list.map((m) => `${m.name} | ${m.type}`).join("\n");

// Why a name can't join a list, or nothing.
export function nameIssue(name: string, taken: string[], id: (name: string) => string = searchKey) {
  if (!usable(name) || !id(name)) return "Use a name with letters or numbers.";
  const other = taken.find((t) => id(t) === id(name));
  return other ? other + " is already here." : "";
}

// Every type to choose from in this run, with its color.
export function typesFor(run: Run): Record<string, string> {
  const all: Record<string, string> = { ...typeColors, ...(!run.customGame && hackOf(run.game)?.typeColors), ...definitionDex(run)?.palette };
  for (const { name, color } of readTypes(run.trainer)) {
    const known = Object.keys(all).find((t) => searchKey(t) === searchKey(name));
    all[known ?? name] = color;
  }
  return all;
}
export const moveTypeFor = (run: Run, name: string) =>
  readMoveTypes(run.trainer).find((m) => moveID(m.name) === moveID(name))?.type ?? moveTypeIn(run, name, rosterGen(run));
export const customTypes = (run: Run) => ({ types: readTypes(run.trainer), moves: readMoveTypes(run.trainer) });
