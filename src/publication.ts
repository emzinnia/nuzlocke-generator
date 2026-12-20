import { changedRun, conflicts, maxRoster, target, validChange, type Change } from "./library.ts";
import { memberById } from "./positions.ts";
import type { Run } from "./run.ts";

export const editProtocol = "nuzlocke.edits.v1";
export type Delta = { previous: number; revision: number; edit: Change };

// The database assigns revisions globally, but previous refers to this run
// alone. Never apply a delta to an optimistic preview or bridge a gap.
export function advance(current: Run, delta: Delta): Run | undefined {
  const { previous, revision, edit } = delta;
  if (
    !Number.isSafeInteger(revision) ||
    !Number.isSafeInteger(previous) ||
    previous < 0 ||
    revision <= previous ||
    !validChange(edit) ||
    target(edit) !== current.id ||
    ("action" in edit && edit.action === "create")
  )
    return;
  // A second tab may already have committed this publication to IndexedDB.
  if (revision <= current.revision) return current;
  if (previous !== current.revision || conflicts(current, edit)) return;
  if (
    "action" in edit &&
    edit.action === "add" &&
    (current.members.length >= maxRoster || memberById(current, edit.id))
  )
    return;
  const next = changedRun(current, edit);
  next.revision = revision;
  return next;
}
