import { isDead } from "./box.ts";
import { deathFor, type Member, type Run } from "./run.ts";

// Pokémon outside the party, for the strip under the team in the image.
// A Pokémon is fallen when it sits in a dead box or has a recorded death.
export function bench(run: Run) {
  const dead = new Set(run.boxes.filter(isDead).map((box) => box.id));
  const boxed: Member[] = [];
  const fallen: Member[] = [];
  for (const member of run.members) {
    if (member.slot || member.details?.hidden) continue;
    if (dead.has(member.box ?? "0") || deathFor(run, member.id)) fallen.push(member);
    else boxed.push(member);
  }
  return { boxed, fallen };
}

// Up to `limit` of each, and how many more there are.
export const benchLimit = 10;
export function shown(members: Member[]) {
  return { members: members.slice(0, benchLimit), more: Math.max(0, members.length - benchLimit) };
}
