import type { Game } from "./games.ts";

export const team = [
  { id: "pidgey", species: "Pidgey", name: "Pip", level: 3, slot: 1 },
  { id: "bulbasaur", species: "Bulbasaur", name: "Fern", level: 8, slot: 2 },
  { id: "rattata", species: "Rattata", name: "Biscuit", level: 5, slot: 3 },
  { id: "pikachu", species: "Pikachu", name: "Watt", level: 6, slot: 4 },
  { id: "butterfree", species: "Butterfree", name: "Mabel", level: 10, slot: 5 },
  { id: "geodude", species: "Geodude", name: "Rocky", level: 9, slot: 6 },
];
export type Field = "name" | "level" | "slot";
export type Edit = {
  runId?: string;
  id: string;
  member: string;
  field: Field;
  value: string | number;
  base: string;
};
export type Member = (typeof team)[number] & { versions: Record<Field, string> };
export type Run = {
  id: string;
  title: string;
  titleVersion: string;
  game: Game;
  gameVersion: string;
  deleted: boolean;
  revision: number;
  members: Member[];
  activity: { id: string; text: string }[];
};
export function initial(): Run {
  return {
    id: "red",
    title: "Pokémon Red",
    titleVersion: "",
    game: "red",
    gameVersion: "",
    deleted: false,
    revision: 0,
    members: team.map((m) => ({ ...m, versions: { name: "", level: "", slot: "" } })),
    activity: [],
  };
}
export function valid(edit: Edit) {
  if (
    !edit ||
    !team.some((m) => m.id === edit.member) ||
    typeof edit.id !== "string" ||
    !/^[0-9a-f-]{36}$/.test(edit.id) ||
    typeof edit.base !== "string" ||
    edit.base.length > 36
  )
    return false;
  const v = edit.value;
  if (edit.field === "name")
    return (
      typeof v === "string" && !!v && v === v.trim() && v.length <= 16 && !/[\x00-\x1f]/.test(v)
    );
  if (typeof v !== "number" || !Number.isInteger(v)) return false;
  if (edit.field === "level") return v >= 1 && v <= 100;
  return edit.field === "slot" && v >= 0 && v <= 6;
}
export function occupied(run: Run, edit: Edit) {
  return (
    edit.field === "slot" &&
    edit.value !== 0 &&
    run.members.some((m) => m.id !== edit.member && m.slot === edit.value)
  );
}
export function place(slot: number) {
  return slot ? "Party " + slot : "Box 1";
}
// Apply a validated edit to a private copy. The server assigns the revision.
export function apply(run: Run, edit: Edit) {
  const m = run.members.find((m) => m.id === edit.member)!;
  const before = m.name;
  let text: string;
  if (edit.field === "name") {
    m.name = String(edit.value);
    text = before + " → " + m.name;
  } else if (edit.field === "level") {
    m.level = Number(edit.value);
    text = before + " · Lv. " + m.level;
  } else {
    m.slot = Number(edit.value);
    text = before + " → " + place(m.slot);
  }
  m.versions[edit.field] = edit.id;
  run.activity.unshift({ id: edit.id, text });
  run.activity.length = Math.min(12, run.activity.length);
}
