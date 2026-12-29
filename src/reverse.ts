import { copyInOrder, memberById, memberPosition } from "./positions.ts";
import type { Change } from "./library.ts";
import type { Run } from "./run.ts";
import { validJournal } from "./journey.ts";
import { maxRoster, partyLimit } from "./utils/pokemon.ts";
import { maxBoxes } from "./save.ts";

// A reversal carries only touched fields, never a replacement run. Missing
// properties use null on the wire. Versions travel with their field so a
// chain of reversals can safely reach the previous local edit.
type Table = "members" | "boxes" | "journal";
type Part = {
  table?: Table;
  id?: string;
  key?: string;
  section?: "details" | "versions" | "trainer" | "trainerVersions";
  from: unknown;
  to: unknown;
  // Where a restored row goes back.
  at?: number;
};
export type Patch = { parts: Part[]; activity?: Run["activity"][number]; remove?: boolean };
export type Reverse = { action: "reverse"; id: string; runId: string; ref: string; patch: Patch };
const equal = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
export function flip(patch: Patch): Patch {
  return {
    parts: patch.parts.map((p) => ({ ...p, from: p.to, to: p.from })),
    ...(patch.activity && { activity: patch.activity, remove: !patch.remove }),
  };
}

export function inverse(before: Run | undefined, after: Run, edit: Change): Patch {
  if ("action" in edit && edit.action === "reverse") return flip(edit.patch);
  const parts: Part[] = [];
  if (!before) return { parts: [{ key: "deleted", from: false, to: true }] };
  function properties(from: object, to: object, keys: string[], path: Partial<Part> = {}) {
    for (const key of keys) {
      const a = Reflect.get(from, key) ?? null,
        b = Reflect.get(to, key) ?? null;
      if (!equal(a, b)) parts.push({ ...path, key, from: a, to: b });
    }
  }
  function row(table: Table, id: string, keep = false) {
    const from = after[table]?.find((x) => x.id === id) ?? null;
    const to = before![table]?.find((x) => x.id === id) ?? null;
    const list = (to ? before : after)![table];
    const at = keep && !(from && to) ? { at: list!.findIndex((x) => x.id === id) } : {};
    if (!equal(from, to)) parts.push({ table, id, from, to, ...at });
  }
  // A position is the row that follows. Rows elsewhere in the list can change freely.
  function position(table: Table, id: string) {
    const next = (run: Run) => {
      const rows = run[table] ?? [];
      return rows[rows.findIndex((x) => x.id === id) + 1]?.id ?? null;
    };
    const from = next(after),
      to = next(before!);
    if (from !== to) parts.push({ table, id, key: "next", from, to });
  }
  function member(id: string) {
    const a = memberById(after, id),
      b = memberById(before!, id);
    if (!a || !b) return row("members", id);
    const path = { table: "members" as const, id };
    properties(a, b, ["slot", "box", "level", "species", "name"], path);
    for (const section of ["details", "versions"] as const) {
      const from = a[section] ?? {},
        to = b[section] ?? {};
      properties(from, to, [...new Set([...Object.keys(from), ...Object.keys(to)])], {
        ...path,
        section,
      });
    }
  }
  if ("action" in edit && edit.action === "duplicate") row("members", edit.id, true);
  else if ("action" in edit && edit.action === "removeMany") {
    // Keep only the affected rows, in their original order, for one-step restoration.
    const removed = new Set(edit.members);
    before.members.forEach((m, at) => {
      if (removed.has(m.id)) parts.push({ table: "members", id: m.id, from: null, to: m, at });
    });
    const kept = new Map(after.journal?.map((e) => [e.id, e]));
    before.journal?.forEach((e, at) => {
      const from = kept.get(e.id) ?? null;
      if (from !== e) parts.push({ table: "journal", id: e.id, from, to: e, at });
    });
  } else if ("action" in edit && edit.action === "remove") {
    if ("member" in edit) {
      row("members", edit.member, true);
      const kept = new Map(after.journal?.map((e) => [e.id, e]));
      for (const e of before.journal ?? []) if (kept.get(e.id) !== e) row("journal", e.id, true);
    } else {
      row("boxes", edit.boxId, true);
      for (const m of before.members) if (m.box === edit.boxId) member(m.id);
    }
  } else if ("action" in edit && edit.action === "order") {
    if ("deathId" in edit) position("journal", edit.deathId);
    else if ("boxId" in edit) position("boxes", edit.boxId);
    else if (memberById(before, edit.member)?.slot) {
      for (const m of before.members) if (m.slot) member(m.id);
    } else position("members", edit.member);
  } else if ("action" in edit && edit.action === "partySize") {
    properties(after, before, ["partySize", "partyVersion"]);
    for (const m of before.members) if (m.slot) member(m.id);
  } else if ("action" in edit && edit.action === "update") {
    // Boxes come back before the Pokémon in them, and entries after theirs.
    for (const b of edit.boxes ?? []) row("boxes", b.id);
    for (const m of [...(edit.members ?? []), ...(edit.added ?? [])]) member(m.id);
    for (const { win } of edit.teams ?? []) row("journal", win);
    for (const { skip, member } of edit.catches ?? []) {
      row("journal", skip, true);
      row("journal", member, true);
    }
    for (const e of edit.entries ?? []) row("journal", e.id);
    for (const section of ["trainer", "trainerVersions"] as const)
      properties(after[section] ?? {}, before[section] ?? {}, (edit.trainer ?? []).map((t) => t.key), { section });
  } else if ("member" in edit) {
    member(edit.member);
    if ("field" in edit && edit.field === "cause") {
      const entry = after.journal?.findLast((e) => e.deaths?.includes(edit.member));
      if (entry) row("journal", entry.id);
    }
  } else if (edit.action === "trainer") {
    for (const section of ["trainer", "trainerVersions"] as const)
      properties(after[section] ?? {}, before[section] ?? {}, [edit.key], { section });
  } else if (edit.action === "log") {
    row("journal", edit.id);
    if (edit.entry.kind === "catch") member(edit.id);
    for (const id of edit.entry.deaths ?? []) member(id);
    if (before.boxes.length !== after.boxes.length) row("boxes", edit.id);
  } else if (edit.action === "add") member(edit.id);
  else if (edit.action === "box") {
    row("boxes", edit.boxId ?? edit.id);
    if (edit.assign) member(edit.assign.member);
  } else
    properties(after, before, [
      "title",
      "titleVersion",
      "game",
      "customGame",
      "gameVersion",
      "strict",
      "rules",
      "rulesVersion",
      "style",
      "styleVersion",
      "deleted",
    ]);
  const activity = after.activity[0];
  return { parts, ...(activity?.id === edit.id && { activity, remove: true }) };
}

// Copy each table once when restoring or redoing a multi-row deletion. An
// unrelated edit survives and any changed row invalidates the entire step.
function reverseRows(next: Run, parts: Part[]) {
  for (const table of ["members", "journal"] as const) {
    const edits = parts.filter((p) => p.table === table);
    if (!edits.length) continue;
    const list = next[table] ?? [];
    const index = new Map(list.map((row) => [row.id, row]));
    const restore: Part[] = [];
    for (const part of edits) {
      const id = part.id!;
      if (!equal(index.get(id), part.from)) return false;
      if (part.from === null) restore.push(part);
      else if (part.to === null) index.delete(id);
      else index.set(id, structuredClone(part.to) as (typeof list)[number]);
    }
    const rows = [];
    const kept = index.values();
    for (const part of restore) {
      while (rows.length < part.at!) {
        const item = kept.next();
        if (item.done) break;
        rows.push(item.value);
      }
      rows.push(structuredClone(part.to));
    }
    Object.assign(next, { [table]: rows.concat([...kept]) });
  }
  return true;
}

// Work on private copies of affected rows only. A change to a different field
// survives. Overlapping edits or newly occupied destinations block the whole step.
export function reversed(run: Run, patch: Patch): Run | undefined {
  if (!patch.parts.length || (run.deleted && !patch.parts.some((p) => p.key === "deleted"))) return;
  const next = { ...run };
  let structural = patch.parts.every((p) => (p.table === "members" || p.table === "journal") &&
    !p.key && p.at !== undefined && !!p.id);
  if (structural && !reverseRows(next, patch.parts)) return;
  const touched = new Set<string>();
  for (const part of structural ? [] : patch.parts) {
    const { table, id, key, section, from, to } = part;
    let target: object = next;
    if (table) {
      const list = next[table] ?? [];
      const index =
        table === "members" && id
          ? memberPosition(next.members, id)
          : list.findIndex((x) => x.id === id);
      if (!key) {
        if (!equal(list[index], from)) return;
        const copy = [...list];
        if (to === null) copy.splice(index, 1);
        else if (index < 0) copy.splice(part.at ?? copy.length, 0, structuredClone(to) as (typeof copy)[number]);
        else copy[index] = structuredClone(to) as (typeof copy)[number];
        Object.assign(next, { [table]: copy });
        structural = true;
        continue;
      }
      if (key === "next") {
        if (index < 0 || (list[index + 1]?.id ?? null) !== from) return;
        const copy = [...list];
        const [moved] = copy.splice(index, 1);
        const place = to === null ? copy.length : copy.findIndex((x) => x.id === to);
        if (place < 0) return;
        copy.splice(place, 0, moved);
        Object.assign(next, { [table]: copy });
        structural = true;
        continue;
      }
      if (!id || index < 0 || table !== "members") return;
      if (!touched.has(id)) {
        if (next.members === run.members) next.members = copyInOrder(run.members);
        next.members[index] = structuredClone(next.members[index]);
        touched.add(id);
      }
      const m = next.members[index];
      target = section === "details" ? (m.details ??= {}) : section === "versions" ? m.versions : m;
      if (key === "slot" || key === "box") structural = true;
    } else if (section === "trainer" || section === "trainerVersions") {
      if (next[section] === run[section]) next[section] = { ...run[section] };
      target = next[section]!;
    }
    if (key === "partySize") structural = true;
    if (!key || !equal(Reflect.get(target, key), from)) return;
    if (to === null) Reflect.deleteProperty(target, key);
    else Reflect.set(target, key, structuredClone(to));
  }
  for (const section of ["trainer", "trainerVersions"] as const)
    if (next[section] && !Object.keys(next[section]).length) delete next[section];
  for (const id of touched) {
    const m = memberById(next, id)!;
    if (m.details && !Object.keys(m.details).length) delete m.details;
  }
  if (structural) {
    const boxes = new Set(next.boxes.map((b) => b.id));
    const slots = new Set<number>();
    if (next.boxes.length > maxBoxes || next.members.length > maxRoster) return;
    for (const m of next.members) {
      if (m.box && !boxes.has(m.box)) return;
      if (m.slot > partyLimit(next) || m.slot && slots.has(m.slot)) return;
      if (m.slot) slots.add(m.slot);
    }
    if (next.journal && !validJournal(next.journal, new Set(next.members.map((m) => m.id)))) return;
  }
  if (patch.activity) {
    const rest = run.activity.filter((a) => a.id !== patch.activity!.id);
    next.activity = patch.remove ? rest : [patch.activity, ...rest].slice(0, 12);
  }
  return next;
}
