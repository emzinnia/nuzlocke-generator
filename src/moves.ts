import { validDetail, type Details } from "./profile.ts";
import type { Member } from "./run.ts";

export const moveKeys = ["move1", "move2", "move3", "move4", "extraMoves"] as const;
export type MoveValues = Partial<Record<(typeof moveKeys)[number], string>>;

export function splitMoves(text: string) {
  return text
    .split(/,(?!\d)|[;\n\r]/)
    .map((s) => s.trim())
    .filter(Boolean);
}
export function moveList(d: Details = {}) {
  return [d.move1, d.move2, d.move3, d.move4, ...splitMoves(d.extraMoves ?? "")].filter(
    (s): s is string => !!s,
  );
}

// One change per gesture. Keep the original per-slot versions so edits to
// different moves still merge. A reorder succeeds or conflicts as a whole.
export function movePatch(d: Details | undefined, list: string[]) {
  const values: MoveValues = {};
  moveKeys.forEach((key, i) => {
    const value = i === 4 ? list.slice(4).join(", ") : (list[i] ?? "");
    if (value !== (d?.[key] ?? "")) values[key] = value;
  });
  return values;
}
export function moveBase(member: Member, values: MoveValues) {
  return moveKeys
    .filter((k) => Object.hasOwn(values, k))
    .map((k) => member.versions[k] ?? "")
    .join(",");
}
export function validMoves(values: MoveValues) {
  if (!values || typeof values !== "object" || Array.isArray(values)) return false;
  const keys = Object.keys(values);
  return (
    keys.length > 0 &&
    keys.every((key) => moveKeys.some((k) => key === k && validDetail(k, values[k])))
  );
}
