import { isChamps, isDead, type Box } from "./box.ts";
import { gameName, starterTown, type Game } from "./games.ts";
import { isCarriedDeath, isGuided, journeyFor, maxEntries, progress, type Entry } from "./journey.ts";
import { limit, type Details } from "./profile.ts";
import { deathFor, isUUID, type Member, type Run } from "./run.ts";
import { partyMembers } from "./utils/pokemon.ts";

// Everyone who can go on to the next game of a Generationlocke. Champs from earlier games
// come first, then the team that won this one, the rest of the living and the fallen, who are
// remembered in the order they were lost.
export function travelers(run: Run) {
  const dead = new Set(run.boxes.filter(isDead).map((b) => b.id));
  const hall = new Set(run.boxes.filter(isChamps).map((b) => b.id));
  const stored = run.members.filter((m) => !m.slot);
  const inHall = (m: Member) => hall.has(m.box ?? "0") && !dead.has(m.box ?? "0");
  const isLost = (m: Member) => dead.has(m.box ?? "0") || (!inHall(m) && !!deathFor(run, m.id));
  const log = run.journal ?? [];
  const lostAt = new Map(log.flatMap((e, i) => (e.deaths ?? []).map((id) => [id, i] as const)));
  const at = (m: Member) => lostAt.get(m.id) ?? log.length;
  const champs = stored.filter(inHall);
  const team = partyMembers(run.members);
  const boxed = stored.filter((m) => !inHall(m) && !isLost(m));
  const fallen = stored.filter(isLost).sort((a, b) => at(a) - at(b));
  // Once a run has brought its fallen along, the next one does too unless told otherwise.
  const remembers = log.some(isCarriedDeath);
  // The same Pokémon under the names of the boxes they're in, for choosing.
  const byBox = (list: Member[], on: boolean, lost = false) =>
    [...new Set(list.map((m) => boxOf(run, m, lost)))].map((box) => ({
      name: box?.name ?? "Dead",
      members: list.filter((m) => boxOf(run, m, lost) === box),
      on,
      lost,
    }));
  const groups = [
    ...byBox(champs, true),
    ...(team.length ? [{ name: "Party", members: team, on: true, lost: false }] : []),
    ...byBox(boxed, false),
    ...byBox(fallen, remembers, true),
  ];
  return { champs, team, boxed, fallen, remembers, groups };
}
// The fallen belong in a dead box, even if they were never moved to one.
function boxOf(run: Run, member: Member, lost: boolean) {
  const box = run.boxes.find((b) => b.id === (member.box ?? "0"));
  return !lost || (box && isDead(box)) ? box : run.boxes.find(isDead);
}

// Boxes for the next game. Champs and dead boxes keep the player's names and styles, and are
// there even when empty so later losses land in the right one.
export function nextBoxes(run: Run) {
  const copies = new Map<string, Box>();
  for (const box of run.boxes)
    if (isDead(box) || isChamps(box))
      copies.set(box.id, { id: crypto.randomUUID(), name: box.name, ...(box.style && { style: { ...box.style } }) });
  const copyOf = (box?: Box) => box && copies.get(box.id);
  const hall = copyOf(run.boxes.find((b) => isChamps(b) && !isDead(b))) ?? {
    id: crypto.randomUUID(),
    name: "Champs",
    style: { background: "stars", inheritFrom: "Champs" as const },
  };
  const grave: Box = copyOf(run.boxes.find(isDead)) ?? { id: crypto.randomUUID(), name: "Dead" };
  return {
    boxes: (lost: boolean): Box[] => [
      { id: "0", name: "Box 1" },
      ...new Set([hall, ...copies.values(), ...(lost ? [grave] : [])]),
    ],
    champ: (m: Member) => (m.slot ? hall : (copyOf(boxOf(run, m, false)) ?? hall)).id,
    lost: (m: Member) => (copyOf(boxOf(run, m, true)) ?? grave).id,
  };
}

// The new run has its own game and log, so write down what this one would have filled in.
export function carried(run: Run, member: Member, box: string) {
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

// A fallen Pokémon also keeps where it fell, as a custom field, and its cause of death. Fights
// belong to the old game, so the new log only gets a death of its own kind.
export function asFallen(run: Run, member: Member, box: string) {
  const copy = carried(run, member, box);
  const entry = deathFor(run, member.id);
  if (entry && entry.kind !== "death") {
    const extra = [copy.details.extra, `Died at: ${entry.opponent || entry.step}, ${gameName(run)}`]
      .filter(Boolean)
      .join("\n");
    if (extra.length <= limit("extra")) copy.details.extra = extra;
  }
  return copy;
}
export function deathsOf(run: Run, members: Member[], room = maxEntries): Entry[] {
  return members.slice(0, room).map(({ id }) => {
    const cause = deathFor(run, id)?.causes?.[id];
    return {
      // Sharing the Pokémon's ID marks a death from an earlier game. See isCarriedDeath.
      id: isUUID(id) ? id : crypto.randomUUID(),
      step: "Dead",
      kind: "death",
      deaths: [id],
      ...(cause && { causes: { [id]: cause } }),
    };
  });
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
  const journey = journeyFor(run);
  const { done } = progress(journey, run.journal ?? []);
  const last = (run.customGame?.definition ? undefined : champion[run.game]) ?? journey.bosses.at(-1);
  return !!last && journey.groupOf.get(last)!.some((step) => done.has(step));
}
