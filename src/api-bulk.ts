import { ApiError, object } from "./api-input.ts";
import { fixedGender, schemaFor } from "./game-schema.ts";
import { memberById } from "./positions.ts";
import { isDetail, labels, validDetail, type DetailKey } from "./profile.ts";
import { fieldValue, locationOf, type Member, type Run } from "./run.ts";
import { removalBase, type RemoveMany } from "./roster-actions.ts";
import { bulkBase, valuesBase, type Update, type Values } from "./update.ts";
import { isLevel, maxLevel, maxName, maxRoster, partyLimit, validName } from "./utils/pokemon.ts";

// Derived values, linked partners and structured fields have their own editors.
export const bulkFields = [
  "name", "species", "level",
  ...(Object.keys(labels) as DetailKey[]).filter((key) =>
    !["number", "linkedTo", "linkedId", "deathDate", "extra"].includes(key)),
] as const;
export type BulkField = (typeof bulkFields)[number];
export type BulkRow = { id: string; values?: Partial<Record<BulkField, string | number>>; destination?: string };

function collection(value: unknown): unknown[] {
  if (!Array.isArray(value) || !value.length || value.length > maxRoster)
    throw new ApiError("Select at least one Pokémon and at most " + maxRoster + ".", 422);
  return value;
}

function selected(run: Run, seen: Set<string>, id: unknown) {
  const member = typeof id === "string" ? memberById(run, id) : undefined;
  if (!member) throw new ApiError("Unknown Pokémon.", 404);
  if (seen.has(member.id)) throw new ApiError("Select each Pokémon only once.", 422);
  seen.add(member.id);
  return member;
}

export function bulkLevel(run: Run, m: Member, value: unknown, current = m.level) {
  const max = run.strict ? 100 : maxLevel;
  const level = typeof value === "string" && /^[+-]\d+$/.test(value) ? current + Number(value) : value;
  if (!isLevel(level) || level > max)
    throw new ApiError(m.name + " · Enter a whole level from 1 to " + max + ".", 422);
  return level;
}

// Use the same default in the draft and the edit that goes up for review.
export function bulkGender(run: Run, member: Member, species = member.species) {
  const saved = member.details?.gender ?? "";
  if (saved && species === member.species) return saved;
  return fixedGender(schemaFor(run), species) ?? saved;
}

function changedValues(run: Run, member: Member, input: unknown): Values {
  if (input === undefined) return {};
  object(input, bulkFields);
  const values: Values = {};
  // Species goes first because an unnicknamed Pokémon follows its species.
  if (Object.hasOwn(input, "species")) {
    if (!validName(input.species)) throw new ApiError(member.name + " · Enter a species of 1–" + maxName + " characters.", 422);
    if (input.species !== member.species) {
      values.species = input.species;
      if (member.species === member.name) values.name = input.species;
      const gender = bulkGender(run, member, input.species);
      if (gender && gender !== member.details?.gender && !Object.hasOwn(input, "gender")) values.gender = gender;
    }
  }
  if (Object.hasOwn(input, "name")) {
    if (!validName(input.name)) throw new ApiError(member.name + " · Enter a nickname of 1–" + maxName + " characters.", 422);
    if (input.name !== member.name || values.name !== undefined) values.name = input.name;
  }
  if (Object.hasOwn(input, "level")) {
    const level = bulkLevel(run, member, input.level);
    if (level !== member.level) values.level = level;
  }
  for (const [key, value] of Object.entries(input)) {
    if (!isDetail(key)) continue;
    if (!validDetail(key, value) || key === "gender" && !["", "Male", "Female", "Genderless"].includes(value as string))
      throw new ApiError(member.name + " · Check " + labels[key] + ".", 422);
    if (value !== fieldValue(run, member, key)) values[key] = value as string;
  }
  return values;
}

// Both a single fill and different edits per spreadsheet row use the existing
// atomic update, field versions, store receipts, conflict checks and undo.
export function bulkEdit(run: Run, input: Record<string, unknown>, id: string): Update {
  const seen = new Set<string>();
  const boxes = new Set(run.boxes.map((b) => b.id));
  if (input.rows !== undefined && (input.members !== undefined || input.values !== undefined || input.destination !== undefined))
    throw new ApiError("Supply rows or one change for the whole selection.");
  const rows = input.rows !== undefined ? collection(input.rows) :
    collection(input.members).map((id) => ({ id, values: input.values, destination: input.destination }));
  const occupied = new Set(run.members.map((m) => m.slot).filter(Boolean));
  const edits = rows.map((row) => {
    object(row, ["id", "values", "destination"]);
    const member = selected(run, seen, row.id);
    const values = changedValues(run, member, row.values);
    const destination = row.destination;
    if (destination !== undefined && destination !== "party" &&
        (typeof destination !== "string" || !boxes.has(destination)))
      throw new ApiError("Unknown box.", 404);
    const moving = destination !== undefined && locationOf(member) !== destination;
    if (moving && member.slot) occupied.delete(member.slot);
    if (moving && destination !== "party") values.slot = destination;
    return { id: member.id, values, joining: moving && destination === "party" };
  });
  const free = Array.from({ length: partyLimit(run) }, (_, i) => i + 1).filter((slot) => !occupied.has(slot));
  const joining = edits.filter((e) => e.joining).length;
  if (joining > free.length)
    throw new ApiError("The party has room for " + free.length + " more. Move fewer Pokémon or increase the party size.", 409);
  const members: NonNullable<Update["members"]> = [];
  for (const { id, values, joining } of edits) {
    if (joining) values.slot = free.shift()!;
    if (Object.keys(values).length) members.push({ id, values, base: valuesBase(run, id, values) });
  }
  if (!members.length) throw new ApiError("No changes to save.", 409);
  return { action: "update", id, runId: run.id, members, bulk: bulkBase(run, members) };
}

export function bulkRemoval(run: Run, input: Record<string, unknown>, id: string): RemoveMany {
  if ((input.members === undefined) === (input.boxId === undefined))
    throw new ApiError("Supply a selection or a boxId.");
  const box = run.boxes.find((b) => b.id === input.boxId);
  if (input.boxId !== undefined && !box) throw new ApiError("Unknown box.", 404);
  const seen = new Set<string>();
  const members = box ? run.members.filter((m) => locationOf(m) === box.id).map((m) => m.id) :
    collection(input.members).map((key) => selected(run, seen, key).id);
  if (!members.length) throw new ApiError("This box is already empty.", 409);
  return {
    action: "removeMany", id, runId: run.id, members, ...(box && { boxId: box.id }),
    base: removalBase(run, members, box?.id),
  };
}
