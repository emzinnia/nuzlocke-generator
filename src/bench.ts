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

// The groups in the order they're drawn, each capped so one line fits.
export function benchGroups(run: Run) {
  const { champs, boxed, fallen } = bench(run);
  const groups = (
    [
      ["Champs", champs, false],
      ["Boxed", boxed, false],
      ["Fallen", fallen, true],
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
