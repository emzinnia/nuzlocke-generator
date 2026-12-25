import { isChamps, isDead } from "./box.ts";
import { deathFor, type Member, type Run } from "./run.ts";

// Pokémon outside the party, for the strip under the team in the image.
// Champs sit in a Champs box. A Pokémon is fallen when it sits in a dead box
// or has a recorded death. The rest are boxed.
export function bench(run: Run) {
  const dead = new Set(run.boxes.filter(isDead).map((box) => box.id));
  const champs = new Set(run.boxes.filter(isChamps).map((box) => box.id));
  const groups = { champs: [] as Member[], boxed: [] as Member[], fallen: [] as Member[] };
  for (const member of run.members) {
    if (member.slot || member.details?.hidden) continue;
    const box = member.box ?? "0";
    if (champs.has(box)) groups.champs.push(member);
    else if (dead.has(box) || deathFor(run, member.id)) groups.fallen.push(member);
    else groups.boxed.push(member);
  }
  return groups;
}

// Every box with someone in it, in box order. The fallen have a list of their own.
export function storedBoxes(run: Run) {
  const { champs, boxed } = bench(run);
  const kept = new Set([...champs, ...boxed]);
  return run.boxes
    .map(({ id, name }) => ({ name, members: run.members.filter((m) => kept.has(m) && (m.box ?? "0") === id) }))
    .filter(({ members }) => members.length);
}
// The fallen in the order they were lost, with what the log says about each. Any it doesn't mention go last.
export function lostMembers(run: Run) {
  const log = run.journal ?? [];
  return bench(run)
    .fallen.map((member) => {
      const entry = deathFor(run, member.id);
      return { member, at: entry ? log.indexOf(entry) : Infinity, 
        // A loss recorded outside a fight has no place, only "Dead".
        step: entry?.kind === "death" ? undefined : entry?.step, cause: entry?.causes?.[member.id] };
    })
    .sort((a, b) => (a.at === b.at ? 0 : a.at - b.at))
    .map(({ member, step, cause }) => ({ member, step, cause }));
}

// The groups in the order they're drawn, each capped so one line fits.
// Leave out what the image already draws in full.
export function benchGroups(run: Run, { boxes = false, fallen: listed = false } = {}) {
  const { champs, boxed, fallen } = bench(run);
  const groups = (
    [
      ["Champs", boxes ? [] : champs, false],
      ["Boxed", boxes ? [] : boxed, false],
      ["Fallen", listed ? [] : fallen, true],
    ] as const
  ).filter(([, list]) => list.length);
  const limit = [18, 18, 10, 6][groups.length];
  return groups.map(([name, list, gray]) => ({
    name,
    gray,
    members: list.slice(0, limit),
    more: Math.max(0, list.length - limit),
  }));
}
