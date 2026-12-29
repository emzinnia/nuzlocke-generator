import { isUUID, record, type Run } from "./run.ts";
import { isPartySize, partyLimit, partyMembers, partySize } from "./utils/pokemon.ts";

export type Resize = {
  action: "partySize";
  id: string;
  runId: string;
  size: number;
  boxId?: string;
  base: string;
};

// A shrink must move just the Pokémon the player reviewed, even after reconnecting.
// Increasing the limit can coexist with catches or moves into the existing slots.
export function resizeBase(run: Run, size: number, boxId?: string) {
  const party = size < partyLimit(run) ? partyMembers(run.members).map((m) => [m.slot, m.id]) : [];
  return JSON.stringify([run.partyVersion, party, run.boxes.find((b) => b.id === boxId)?.version]);
}

export function validResize(change: Resize) {
  return isPartySize(change.size) && typeof change.base === "string" && change.base.length <= 1600 &&
    (change.boxId === undefined || change.boxId === "0" || isUUID(change.boxId));
}

export function canResize(run: Run, change: Resize) {
  const { size, boxId, base } = change;
  if (run.deleted || size === partyLimit(run) || base !== resizeBase(run, size, boxId)) return false;
  const overflow = partyMembers(run.members).length > size;
  return overflow ? run.boxes.some((b) => b.id === boxId) : boxId === undefined;
}

export function resized(run: Run, change: Resize): Run {
  const { size, id, boxId } = change;
  const next = { ...run, partyVersion: id, activity: run.activity.slice() };
  if (size === partySize) delete next.partySize;
  else next.partySize = size;

  // Only compact when an occupied position would fall outside the new limit.
  if (run.members.some((m) => m.slot > size)) {
    const order = new Map(partyMembers(run.members).map((m, i) => [m.id, i + 1]));
    next.members = run.members.map((m) => {
      const place = order.get(m.id);
      if (!place || place === m.slot && place <= size) return m;
      const slot = place > size ? 0 : place;
      return {
        ...m, slot, ...(!slot && boxId !== "0" && { box: boxId }),
        versions: { ...m.versions, slot: id },
      };
    });
  }
  record(next, id, "Party size · " + partyLimit(run) + " → " + size);
  return next;
}
