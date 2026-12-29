import { memberById } from "./positions.ts";
import type { Trainer, TrainerKey } from "./trainer.ts";
import { isDead, type Box } from "./box.ts";
import { maxEntries, validCause, type Entry } from "./journey.ts";
import { isDetail, validDetail, validLink, type DetailKey, type Details } from "./profile.ts";
import { validName, isLevel, isSlot, maxPartySize, partyLimit, slotTaken, openPartySlot } from "./utils/pokemon.ts";
import type { Game, CustomGame } from "./games.ts";
import type { Rules } from "./rulesets.ts";
import type { Theme } from "./themes/theme.ts";

export const team = [
  { id: "pidgey", species: "Pidgey", name: "Pip", level: 3, slot: 1 },
  { id: "bulbasaur", species: "Bulbasaur", name: "Fern", level: 8, slot: 2 },
  { id: "rattata", species: "Rattata", name: "Biscuit", level: 5, slot: 3 },
  { id: "pikachu", species: "Pikachu", name: "Watt", level: 6, slot: 4 },
  { id: "butterfree", species: "Butterfree", name: "Mabel", level: 10, slot: 5 },
  { id: "geodude", species: "Geodude", name: "Rocky", level: 9, slot: 6 },
];
type RosterField = "name" | "level" | "slot" | "species";
export type Field = RosterField | "cause" | DetailKey;
export type Edit = {
  runId?: string;
  id: string;
  member: string;
  field: Field;
  value: string | number;
  base: string;
  // With linkedTo: the partner that name belongs to. Omitted for a typed name.
  link?: string;
};
export type Member = (typeof team)[number] & {
  box?: string;
  details?: Details;
  versions: Record<RosterField, string> & Partial<Record<DetailKey | "cause", string>>;
};
export type Run = {
  partySize?: number;
  partyVersion?: string;
  journal?: Entry[];
  id: string;
  title: string;
  titleVersion: string;
  game: Game;
  gameVersion: string;
  strict?: boolean;
  customGame?: CustomGame;
  rules?: Rules;
  trainer?: Trainer;
  trainerVersions?: Partial<Record<TrainerKey, string>>;
  rulesVersion?: string;
  // The result image's style, shared with everyone on the run.
  style?: Theme;
  styleVersion?: string;
  deleted: boolean;
  revision: number;
  boxes: (Box & { version: string })[];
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
  if (edit.link !== undefined && (edit.field !== "linkedTo" || !v || !validLink(edit.link)))
    return false;
  if (isDetail(edit.field)) return !!edit.runId && validDetail(edit.field, v);
  if (edit.field === "cause") return !!edit.runId && (v === "" || validCause(v));
  if (edit.field === "species") return !!edit.runId && validName(v);
  if (edit.field === "name") return validName(v);
  if (edit.field === "level") return isLevel(v);
  return edit.field === "slot" && (isSlot(v, edit.runId ? maxPartySize : undefined) || v === "party" || isUUID(v));
}

export function isUUID(id: unknown): id is string {
  return (
    typeof id === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)
  );
}
export function deathFor(run: Run, id: string) {
  return run.journal?.findLast((e) => e.deaths?.includes(id));
}
export function canRecordCause(run: Run, member: Member) {
  return (
    !!deathFor(run, member.id) ||
    (!member.slot &&
      run.boxes.some((box) => box.id === locationOf(member) && isDead(box)) &&
      (run.journal?.length ?? 0) < maxEntries)
  );
}
export function fieldValue(run: Run, member: Member, field: Field) {
  if (isDetail(field)) return member.details?.[field] ?? "";
  return field === "cause" ? (deathFor(run, member.id)?.causes?.[member.id] ?? "") : member[field];
}
export function occupied(run: Run, edit: Edit) {
  if (edit.field === "cause") {
    const member = memberById(run, edit.member);
    return !member || !canRecordCause(run, member);
  }
  if (edit.field !== "slot") return false;
  if (edit.value === "party")
    return !memberById(run, edit.member)?.slot && !openPartySlot(run.members, run.partySize);
  if (typeof edit.value === "string") return !run.boxes.some((box) => box.id === edit.value);
  return edit.value > partyLimit(run) || slotTaken(run.members, edit.value, edit.member);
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
  const m = memberById(run, edit.member)!;
  if (edit.field === "cause") {
    // A manually boxed Pokémon may have no associated battle.
    let entry = deathFor(run, m.id);
    if (!entry) {
      if (!edit.value || !canRecordCause(run, m)) return;
      entry = { id: edit.id, step: "Dead", kind: "death", deaths: [m.id] };
      (run.journal ??= []).push(entry);
    }
    if (edit.value) (entry.causes ??= {})[m.id] = String(edit.value);
    else if (entry.causes) delete entry.causes[m.id];
    m.versions.cause = edit.id;
    return;
  }
  if (isDetail(edit.field)) {
    // A name and the partner it points at always change together.
    if (edit.field === "linkedTo") {
      if (edit.link) (m.details ??= {}).linkedId = edit.link;
      else delete m.details?.linkedId;
    }
    if (edit.value) (m.details ??= {})[edit.field] = String(edit.value);
    else if (m.details) {
      delete m.details[edit.field];
      if (!Object.keys(m.details).length) delete m.details;
    }
    m.versions[edit.field] = edit.id;
    return;
  }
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
      if (!m.slot) m.slot = openPartySlot(run.members, run.partySize);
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
