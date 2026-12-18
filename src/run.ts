import type { Entry } from "./red/journey.ts";
import names from "../reference/pokemon.json" with { type: "json" };
import { isLevel, isSlot, slotTaken, openPartySlot } from "./utils/pokemon.ts";
import type { Game } from "./games.ts";

export const team = [
  { id: "pidgey", species: "Pidgey", name: "Pip", level: 3, slot: 1 },
  { id: "bulbasaur", species: "Bulbasaur", name: "Fern", level: 8, slot: 2 },
  { id: "rattata", species: "Rattata", name: "Biscuit", level: 5, slot: 3 },
  { id: "pikachu", species: "Pikachu", name: "Watt", level: 6, slot: 4 },
  { id: "butterfree", species: "Butterfree", name: "Mabel", level: 10, slot: 5 },
  { id: "geodude", species: "Geodude", name: "Rocky", level: 9, slot: 6 },
];
export type Field = "name" | "level" | "slot" | "species";
export type Edit = {
  runId?: string;
  id: string;
  member: string;
  field: Field;
  value: string | number;
  base: string;
};
export type Member = (typeof team)[number] & { box?: string; versions: Record<Field, string> };
export type Run = {
  journal?: Entry[];
  id: string;
  title: string;
  titleVersion: string;
  game: Game;
  gameVersion: string;
  deleted: boolean;
  revision: number;
  boxes: { id: string; name: string; version: string }[];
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
    boxes: [{ id: "0", name: "Box 1", version: "" }],
    members: team.map((m) => ({ ...m, versions: { name: "", level: "", slot: "", species: "" } })),
    activity: [],
  };
}
export function valid(edit: Edit) {
  if (
    !edit ||
    (!team.some((m) => m.id === edit.member) && !isUUID(edit.member)) ||
    typeof edit.id !== "string" ||
    !/^[0-9a-f-]{36}$/.test(edit.id) ||
    typeof edit.base !== "string" ||
    edit.base.length > 36
  )
    return false;
  const v = edit.value;
  if (edit.field === "species") return !!edit.runId && typeof v === "string" && names.includes(v);
  if (edit.field === "name")
    return (
      typeof v === "string" && !!v && v === v.trim() && v.length <= 16 && !/[\x00-\x1f]/.test(v)
    );
  if (edit.field === "level") return isLevel(v);
  return edit.field === "slot" && (isSlot(v) || v === "party" || isUUID(v));
}

export function isUUID(id: unknown): id is string {
  return (
    typeof id === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)
  );
}
export function occupied(run: Run, edit: Edit) {
  if (edit.field !== "slot") return false;
  if (edit.value === "party")
    return !run.members.find((m) => m.id === edit.member)?.slot && !openPartySlot(run.members);
  if (typeof edit.value === "string") return !run.boxes.some((box) => box.id === edit.value);
  return slotTaken(run.members, edit.value, edit.member);
}

export function locationOf(member: Member) {
  return member.slot ? "party" : (member.box ?? "0");
}

export function place(run: Run, value: number | string) {
  if (value === "party" || (typeof value === "number" && value > 0)) return "Party";
  return run.boxes.find((box) => box.id === String(value))?.name ?? "Unavailable box";
}
// Apply a validated edit to a private copy. The server assigns the revision.
export function apply(run: Run, edit: Edit) {
  const m = run.members.find((m) => m.id === edit.member)!;
  const before = m.name;
  let text: string;
  if (edit.field === "species") {
    const from = m.species;
    m.species = String(edit.value);
    if (m.name === from) m.name = m.species;
    text = from + " → " + m.species;
  } else if (edit.field === "name") {
    m.name = String(edit.value);
    text = before + " → " + m.name;
  } else if (edit.field === "level") {
    m.level = Number(edit.value);
    text = before + " · Lv. " + m.level;
  } else {
    // Numeric positions still replay historical edits. New moves target the party as a whole.
    delete m.box;
    if (edit.value === "party") {
      if (!m.slot) m.slot = openPartySlot(run.members);
    } else if (typeof edit.value === "string") {
      m.slot = 0;
      m.box = edit.value;
    } else m.slot = edit.value;
    text = before + " → " + place(run, locationOf(m));
  }
  m.versions[edit.field] = edit.id;
  record(run, edit.id, text);
}

export function record(run: Run, id: string, text: string) {
  run.activity.unshift({ id, text });
  run.activity.length = Math.min(12, run.activity.length);
}
