import tables from "../data/generated/area-trainers.json" with { type: "json" };
import locations from "../data/generated/fight-areas.json" with { type: "json" };
import { baseGame, definitionOf, type Game, type GameInput } from "./games.ts";
import { choose, defaultVariant, journeyFor, teamAt, variants } from "./journey.ts";

// A string points at a guided fight. Ordinary trainers have their own teams.
type Row = string | [name: string, party: [string, number][], starter?: string];
type Tables = Record<string, Row[]>;
export type AreaTrainer = { name: string; team: { species: string; level: number }[]; fight?: string };
const shared = Object.entries(tables as unknown as Record<string, Tables>).map(([names, areas]) => ({
  games: names.split(" "), areas,
}));
const loaded = new Map<Game, Tables>();

// Campaign battles stay separate from the area's catch and from a manually logged side fight.
function forGame(game: Game) {
  const local = journeyFor(game).localTrainers;
  if (local) return local;
  const result: Tables = {};
  for (const group of shared)
    if (group.games.includes(game))
      for (const [area, rows] of Object.entries(group.areas)) result[area] = rows;
  for (const [area, steps] of Object.entries((locations as Record<string, Record<string, string[]>>)[game] ?? {})) {
    const ordinary = result[area] ?? [];
    // Orre lists some of the same opponents in both sources. Keep their guide
    // variants and rematches together, using the team's existing step key.
    const names = steps.map((step: string) => step.split(" · ")[0]);
    result[area] = [
      ...ordinary.filter((row) => !names.some((who) => row[0] === who || row[0].endsWith(" " + who))),
      ...steps,
    ];
  }
  return result;
}

export function trainersAt(input: GameInput, area: string, starter?: string): AreaTrainer[] {
  const game = baseGame(input);
  const journey = journeyFor(input);
  let table = journey.localTrainers ?? loaded.get(game);
  if (!table) loaded.set(game, (table = forGame(game)));
  if (!Object.hasOwn(table, area)) return [];
  starter ??= journey.starters[0];
  const trainers: AreaTrainer[] = [];
  for (const row of table[area]) {
    if (typeof row === "string") {
      // In Black and White the player's starter determines which brother leads the Gym.
      if (definitionOf(input)) {
        trainers.push({ name: row, team: teamAt(journey, row), fight: row });
        continue;
      }
      const group = journey.groupOf.get(row);
      if (group?.includes("Cilan") && group.includes("Chili") && row !== choose(group, [], starter)) continue;
      const [who, place, ...modes] = row.split(" · ");
      const visit = place?.match(/(?:^| )(rematch(?: \d+)?)$/i)?.[1];
      const qualifier = /^(challenge mode|postgame|after |first |second |third |fourth )/i.test(place) ? place : visit;
      // Multi-stage battles can already say "First rematch" in their final qualifier.
      const stage = modes.some((mode) => /rematch/i.test(mode)) ? undefined : qualifier;
      const name = [who, stage, ...modes].filter(Boolean).join(" · ").replace("Mochi Mayhen", "Mochi Mayhem");
      const choice = variants(journey, row).includes(starter) ? starter : defaultVariant(journey, row);
      trainers.push({ name, team: teamAt(journey, row, choice), fight: row });
    } else {
      const [name, party, required] = row;
      if (required && required !== starter) continue;
      trainers.push({ name, team: party.map(([species, level]) => ({ species, level })) });
    }
  }
  // Early games identify opponents only by class. Keep even identical teams
  // distinguishable in the menu and the saved log.
  const counts = new Map<string, number>();
  for (const { name } of trainers) counts.set(name, (counts.get(name) ?? 0) + 1);
  const seen = new Map<string, number>();
  for (const t of trainers) {
    if (counts.get(t.name) === 1) continue;
    const index = (seen.get(t.name) ?? 0) + 1;
    seen.set(t.name, index);
    t.name += " " + index;
  }
  return trainers;
}
