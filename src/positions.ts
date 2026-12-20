import type { Member, Run } from "./run.ts";

// Roster IDs are unique. Index only the prefix a lookup has visited. Edits
// that keep IDs in order can share positions without retaining old members.
const positions = new WeakMap<Member[], Map<string, number>>();

export function memberPosition(members: Member[], id: string) {
  if (members.length < 128) return members.findIndex((m) => m.id === id);
  let index = positions.get(members);
  if (!index) {
    index = new Map();
    positions.set(members, index);
  }
  const known = index.get(id);
  if (known !== undefined) return known;
  for (let i = index.size; i < members.length; i++) {
    index.set(members[i].id, i);
    if (members[i].id === id) return i;
  }
  return -1;
}

export function memberById(run: Run, id: string): Member | undefined {
  return run.members[memberPosition(run.members, id)];
}

// Use an ordinary slice for insertions and removals. A new order must build
// its own index, even when an undo restores the original number of members.
export function copyInOrder(members: Member[]) {
  const copy = members.slice();
  const index = positions.get(members);
  if (index) positions.set(copy, index);
  return copy;
}
