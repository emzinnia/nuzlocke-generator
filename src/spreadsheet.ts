import type { Run } from "./run.ts";
import { boxedMembers, partyMembers } from "./utils/pokemon.ts";

export const sheetFields = ["name", "species", "level"] as const;
export type SheetSort = { by: (typeof sheetFields)[number]; direction: "asc" | "desc" };

const names = new Intl.Collator("en", { sensitivity: "base", numeric: true });

// Always start from fresh groups in slot/save order. A stable sort keeps ties
// in that order, even when reversing direction or switching columns.
export function rosterGroups(run: Run) {
  const boxed = boxedMembers(run.members);
  return [
    { id: "party", name: "Party", members: partyMembers(run.members), style: undefined },
    ...run.boxes.map(({ id, name, style }) => ({ id, name, style, members: boxed.get(id) ?? [] })),
  ];
}

export function sheetGroups(run: Run, sort: SheetSort | null, visible?: (member: Run["members"][number]) => boolean) {
  const groups = rosterGroups(run);
  if (visible) {
    for (const group of groups) group.members = group.members.filter(visible);
  }
  if (sort) {
    const { by, direction } = sort;
    const sign = direction === "asc" ? 1 : -1;
    for (const { members } of groups)
      members.sort((a, b) =>
        sign * (by === "level" ? a.level - b.level : names.compare(a[by], b[by])),
      );
  }
  return groups;
}
