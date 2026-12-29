import type { Change } from "./library.ts";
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
  run.members = run.members.filter((m) => m !== member);
  // The log can't mention a Pokémon that isn't there. Its catch goes, which opens the area again,
  // and it leaves any fight it fell in.
  run.journal = run.journal?.flatMap((entry) => {
    if (entry.kind === "catch" && entry.id === member.id) return [];
    if (!entry.deaths?.includes(member.id)) return [entry];
    const { deaths, causes, ...rest } = entry;
    const others = deaths.filter((id) => id !== member.id);
    if (!others.length) return entry.kind === "death" ? [] : [{ ...rest, deaths: [] }];
    const left = Object.entries(causes ?? {}).filter(([id]) => id !== member.id);
    return [{ ...rest, deaths: others, ...(left.length && { causes: Object.fromEntries(left) }) }];
  });
  if (!run.journal) delete run.journal;
  record(run, change.id, "Deleted " + member.name);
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
  if ("boxId" in change) run.boxes = moved(run.boxes, change.boxId, change.before);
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
