import { isChamps, isDead } from "./box.ts";
import { gameName, starterTown, type Game } from "./games.ts";
import { isGuided, journeyFor, progress } from "./journey.ts";
import type { Details } from "./profile.ts";
import { deathFor, type Member, type Run } from "./run.ts";
import { partyMembers } from "./utils/pokemon.ts";

// Everyone who can go on to the next game of a Generationlocke. Champs from earlier games
// come first, then the team that won this one, then the rest of the living.
export function survivors(run: Run) {
  const dead = new Set(run.boxes.filter(isDead).map((b) => b.id));
  const hall = new Set(run.boxes.filter(isChamps).map((b) => b.id));
  const stored = run.members.filter((m) => !m.slot && !dead.has(m.box ?? "0"));
  const inHall = (m: Member) => hall.has(m.box ?? "0");
  return {
    champs: stored.filter(inHall),
    team: partyMembers(run.members),
    boxed: stored.filter((m) => !inHall(m) && !deathFor(run, m.id)),
  };
}

// The new run has its own game and log, so write down what this one would have filled in.
export function asChamp(run: Run, member: Member, box: string) {
  const { linkedId: _, ...details } = member.details ?? {};
  const caught = run.journal?.find((e) => e.kind === "catch" && e.id === member.id);
  const past: Details = { origin: gameName(run) };
  // An origin from another game means the log here isn't where it was met.
  if (caught && !details.origin) {
    past.met = caught.step === "Starter" ? starterTown(run) : caught.step;
    past.metLevel = caught.level?.toString();
    past.method = caught.method;
  }
  for (const key of Object.keys(past) as (keyof Details)[]) if (!past[key]) delete past[key];
  const { id, species, name, level } = member;
  return { id, species, name, level, slot: 0, box, details: { ...past, ...details } };
}

// Johto goes on to Kanto after the Champion. Every other guide ends with its last boss.
const champion: Partial<Record<Game, string>> = {
  gold: "Lance",
  silver: "Lance",
  crystal: "Lance",
  heartgold: "Lance",
  soulsilver: "Lance",
};
export function wonGame(run: Run) {
  if (!isGuided(run)) return false;
  const journey = journeyFor(run.game);
  const { done } = progress(journey, run.journal ?? []);
  const last = champion[run.game] ?? journey.bosses.at(-1);
  return !!last && journey.groupOf.get(last)!.some((step) => done.has(step));
}
