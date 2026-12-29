import type { Change } from "./library.ts";
import { isCarriedDeath } from "./journey.ts";
import { memberById } from "./positions.ts";
import { locationOf, record, type Run } from "./run.ts";
import { maxRoster, openPartySlot } from "./utils/pokemon.ts";

// Edits to a private copy of the run. Lists and changed rows are replaced, never edited in place,
// because the confirmed run still holds the old ones.
type Remove = Extract<Change, { action: "remove" }>;
type Order = Extract<Change, { action: "order" }>;

export function remove(run: Run, change: Remove) {
  if ("boxId" in change) {
    const box = run.boxes.find((b) => b.id === change.boxId);
    if (!box || box.id === "0") return;
    run.boxes = run.boxes.filter((b) => b !== box);
    run.members = run.members.map((m) => {
      if (m.box !== box.id) return m;
      const { box: _, ...rest } = m;
      return { ...rest, versions: { ...m.versions, slot: change.id } };
    });
    return record(run, change.id, "Deleted " + box.name);
  }
  const member = memberById(run, change.member);
  if (!member) return;
  removeMembers(run, new Set([member.id]));
  record(run, change.id, "Deleted " + member.name);
}

export type RemoveMany = {
  action: "removeMany";
  id: string;
  runId: string;
  members: string[];
  boxId?: string;
  base: string;
};

// Deleting a row also deletes edits to every one of its fields. Compare all
// their versions, plus any catches and losses that would be removed with it.
export function removalBase(run: Run, members: string[], boxId?: string) {
  const ids = new Set(members);
  const box = run.boxes.find((b) => b.id === boxId);
  const versions = members.map((id) => {
    const member = memberById(run, id);
    return member && Object.entries(member.versions).filter(([, v]) => v).sort();
  });
  const entries = run.journal?.filter((entry) =>
    entry.kind === "catch" && ids.has(entry.id) || entry.deaths?.some((id) => ids.has(id)));
  return JSON.stringify([box?.version, versions, entries ?? []]);
}

export function canRemoveMany(run: Run, { members, boxId, base }: RemoveMany) {
  if (run.deleted || members.some((id) => !memberById(run, id))) return false;
  if (boxId !== undefined) {
    if (!run.boxes.some((b) => b.id === boxId)) return false;
    const ids = new Set(members);
    if (run.members.some((m) => (locationOf(m) === boxId) !== ids.has(m.id))) return false;
  }
  return removalBase(run, members, boxId) === base;
}

export function removeMany(current: Run, change: RemoveMany) {
  const run = { ...current, activity: current.activity.slice() };
  removeMembers(run, new Set(change.members));
  const box = run.boxes.find((b) => b.id === change.boxId);
  const count = change.members.length + " Pokémon";
  record(run, change.id, box ? "Cleared " + box.name + " · " + count : "Deleted " + count);
  return run;
}

function removeMembers(run: Run, ids: Set<string>) {
  run.members = run.members.filter((m) => !ids.has(m.id));
  // The log can't mention a Pokémon that isn't there. Its catch goes, which opens the area again,
  // and it leaves any fight it fell in.
  run.journal = run.journal?.flatMap((entry) => {
    if (entry.kind === "catch" && ids.has(entry.id)) return [];
    if (!entry.deaths?.some((id) => ids.has(id))) return [entry];
    const { deaths, causes, ...rest } = entry;
    const others = deaths.filter((id) => !ids.has(id));
    if (!others.length) return entry.kind === "death" ? [] : [{ ...rest, deaths: [] }];
    const left = Object.entries(causes ?? {}).filter(([id]) => !ids.has(id));
    return [{ ...rest, deaths: others, ...(left.length && { causes: Object.fromEntries(left) }) }];
  });
  if (!run.journal) delete run.journal;
}

export function duplicate(run: Run, source: string, id: string) {
  const at = run.members.findIndex((m) => m.id === source);
  if (at < 0 || run.members.length >= maxRoster || memberById(run, id)) return;
  const { species, name, level, slot, box, details } = run.members[at];
  // A Soul Link belongs to one Pokémon, so the copy starts without it.
  const { linkedTo, linkedId, ...copied } = details ?? {};
  run.members.splice(at + 1, 0, {
    id,
    species,
    name,
    level,
    slot: slot ? openPartySlot(run.members, run.partySize) : 0,
    ...(box && { box }),
    ...(Object.keys(copied).length && { details: copied }),
    versions: { name: "", level: "", slot: "", species: "" },
  });
  record(run, id, "Copied " + name);
}

export function canOrder(run: Run, change: Order) {
  if ("deathId" in change) {
    const log = run.journal ?? [];
    const at = log.findIndex((e) => e.id === change.deathId);
    const death = log[at];
    if (death?.kind !== "death" || isCarriedDeath(death)) return false;
    // Reject a concurrent move, a disappearing destination or moving before the Pokémon's catch.
    if ((log[at + 1]?.id ?? "") !== change.base) return false;
    const to = change.before === null ? log.length : log.findIndex((e) => e.id === change.before);
    if (to < 0 || to === at || to === at + 1 || (to < log.length && isCarriedDeath(log[to]))) return false;
    return to > log.findIndex((e) => e.kind === "catch" && e.id === death.deaths![0]);
  }
  if ("boxId" in change) {
    const known = (id: string) => id !== "0" && run.boxes.some((b) => b.id === id);
    return known(change.boxId) && change.before !== change.boxId && (change.before === null || known(change.before));
  }
  const member = memberById(run, change.member);
  if (!member || change.before === change.member) return false;
  if (change.before === null) return true;
  const next = memberById(run, change.before);
  return !!next && locationOf(next) === locationOf(member);
}

function moved<T extends { id: string }>(list: T[], id: string, before: string | null) {
  const rest = list.filter((x) => x.id !== id);
  const at = before === null ? rest.length : rest.findIndex((x) => x.id === before);
  rest.splice(at, 0, list.find((x) => x.id === id)!);
  return rest;
}
export function order(run: Run, change: Order) {
  if (!canOrder(run, change)) return;
  if ("deathId" in change) run.journal = moved(run.journal!, change.deathId, change.before);
  else if ("boxId" in change) run.boxes = moved(run.boxes, change.boxId, change.before);
  else if (memberById(run, change.member)!.slot) {
    // The party keeps the slots it fills, and its members trade places in them.
    const party = run.members.filter((m) => m.slot).sort((a, b) => a.slot - b.slot);
    const slots = party.map((m) => m.slot);
    const places = new Map(moved(party, change.member, change.before).map((m, i) => [m.id, slots[i]]));
    run.members = run.members.map((m) => {
      const slot = places.get(m.id) ?? 0;
      return slot === m.slot ? m : { ...m, slot };
    });
  } else run.members = moved(run.members, change.member, change.before);
}
