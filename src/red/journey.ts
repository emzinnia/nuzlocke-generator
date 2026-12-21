import maps from "../../data/games/red/encounters.json" with { type: "json" };
import parties from "../../data/games/red/trainers.json" with { type: "json" };

export const encounters: Record<string, Record<string, Record<string, number[]>>> = maps;
export const trainers: Record<string, (string | number)[][][]> = parties;
export const badges = {
  Brock: "Boulder",
  Misty: "Cascade",
  "Lt. Surge": "Thunder",
  Erika: "Rainbow",
  Koga: "Soul",
  Sabrina: "Marsh",
  Blaine: "Volcano",
  Giovanni: "Earth",
};
// A suggested order. The player can jump ahead or return to optional areas.
export const steps = [
  "Starter",
  "Rival · Lab",
  "Route 1",
  "Route 22",
  "Rival · Route 22",
  "Route 2",
  "Viridian Forest",
  "Brock",
  "Route 3",
  "Mt. Moon",
  "Route 4",
  "Rival · Cerulean",
  "Route 24",
  "Route 25",
  "Misty",
  "Route 5",
  "Route 6",
  "Vermilion City",
  "Rival · S.S. Anne",
  "Diglett’s Cave",
  "Route 11",
  "Lt. Surge",
  "Route 9",
  "Route 10",
  "Rock Tunnel",
  "Route 8",
  "Route 7",
  "Celadon City",
  "Giovanni · Hideout",
  "Erika",
  "Rival · Tower",
  "Pokémon Tower",
  "Route 12",
  "Route 13",
  "Route 14",
  "Route 15",
  "Route 16",
  "Route 17",
  "Route 18",
  "Fuchsia City",
  "Safari Zone",
  "Koga",
  "Fighting Dojo",
  "Rival · Silph Co.",
  "Silph Co.",
  "Giovanni · Silph Co.",
  "Sabrina",
  "Power Plant",
  "Route 19",
  "Seafoam Islands",
  "Route 20",
  "Cinnabar Island",
  "Pokémon Mansion",
  "Blaine",
  "Route 21",
  "Giovanni",
  "Rival · Route 22 rematch",
  "Route 23",
  "Victory Road",
  "Lorelei",
  "Bruno",
  "Agatha",
  "Lance",
  "Champion",
  "Cerulean Cave",
  "Pallet Town",
  "Viridian City",
  "Cerulean City",
];
export const starters = ["Bulbasaur", "Charmander", "Squirtle"];
export function teamAt(step: string, starter?: string) {
  const teams = trainers[step];
  if (!teams) return [];
  // Party variants are ordered by the rival's Squirtle, Bulbasaur, Charmander.
  const index = ["Charmander", "Squirtle", "Bulbasaur"].indexOf(starter ?? "");
  return (
    teams[teams.length === 1 ? 0 : index]?.map(([species, level]) => ({
      species: String(species),
      level: Number(level),
    })) ?? []
  );
}
export type Entry = {
  id: string;
  step: string;
  kind: "catch" | "miss" | "skip" | "win" | "loss" | "note" | "death";
  species?: string;
  method?: string;
  level?: number;
  opponent?: string;
  deaths?: string[];
  causes?: Record<string, string>;
  note?: string;
};
export const maxEntries = 2048;
const uuid = (s: string) =>
  typeof s === "string" && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s);
const clean = (s: unknown, max: number) =>
  typeof s === "string" && !!s.trim() && s.length <= max && !/[\x00-\x1f]/.test(s);
export const maxCause = 120;
export const validCause = (value: unknown) =>
  typeof value === "string" && value === value.trim() && clean(value, maxCause);
export function validEntry(e: Entry) {
  if (
    !e ||
    !uuid(e.id) ||
    (e.kind === "death" ? e.step !== "Dead" : !steps.includes(e.step)) ||
    (e.note !== undefined && !clean(e.note, 240))
  )
    return false;
  if (
    Object.keys(e).some(
      (k) =>
        ![
          "id",
          "step",
          "kind",
          "species",
          "method",
          "level",
          "opponent",
          "deaths",
          "causes",
          "note",
        ].includes(k),
    )
  )
    return false;
  if (e.kind === "win" || e.kind === "loss" || e.kind === "death") {
    if (!Array.isArray(e.deaths)) return false;
    if (
      e.causes !== undefined &&
      (!e.causes ||
        typeof e.causes !== "object" ||
        Array.isArray(e.causes) ||
        !Object.entries(e.causes).every(
          ([id, value]) => e.deaths!.includes(id) && validCause(value),
        ))
    )
      return false;
    return (
      e.species === undefined &&
      e.method === undefined &&
      e.level === undefined &&
      (e.kind === "death"
        ? e.deaths.length === 1 && e.opponent === undefined && e.note === undefined
        : e.opponent === undefined
          ? !!trainers[e.step]
          : clean(e.opponent, 60)) &&
      e.deaths.length <= 6 &&
      new Set(e.deaths).size === e.deaths.length &&
      e.deaths.every((id) => clean(id, 64))
    );
  }
  if (e.deaths !== undefined || e.causes !== undefined || e.opponent !== undefined) return false;
  if (e.kind === "catch") {
    if (typeof e.species !== "string" || typeof e.method !== "string" || !Number.isInteger(e.level))
      return false;
    const methods = encounters[e.step];
    if (!methods || !Object.hasOwn(methods, e.method)) return false;
    const choices = methods[e.method];
    return Object.hasOwn(choices, e.species) && choices[e.species].includes(e.level!);
  }
  if (e.species !== undefined || e.method !== undefined || e.level !== undefined) return false;
  if (e.kind === "note") return !!e.note;
  return e.step !== "Starter" && (e.kind === "skip" || (e.kind === "miss" && !!encounters[e.step]));
}

export function completes(e: Entry) {
  return e.kind === "catch" || e.kind === "miss" || (e.kind === "win" && !e.opponent);
}
export function validJournal(entries: Entry[], members: Set<string>) {
  if (!Array.isArray(entries) || entries.length > maxEntries) return false;
  const ids = new Set<string>(),
    done = new Set<string>();
  for (const e of entries) {
    if (
      !validEntry(e) ||
      ids.has(e.id) ||
      (e.kind === "catch" && !members.has(e.id)) ||
      e.deaths?.some((id) => !members.has(id))
    )
      return false;
    if (completes(e)) {
      if (done.has(e.step)) return false;
      done.add(e.step);
    }
    ids.add(e.id);
  }
  return true;
}

export const levelCap = (name: string) =>
  Math.max(...teamAt(name, "Bulbasaur").map((m) => m.level));
export function progress(log: Entry[]) {
  const done = new Set(log.filter(completes).map((e) => e.step));
  const recent = log.findLast((e) => !e.opponent && e.kind !== "note" && e.kind !== "death");
  const next = !recent
    ? "Starter"
    : recent.kind === "loss"
      ? recent.step
      : nextStep(log, recent.step);
  const starter = log.find((e) => e.step === "Starter" && e.kind === "catch")?.species;
  const nextBoss = [...Object.keys(badges), "Lorelei", "Bruno", "Agatha", "Lance", "Champion"].find(
    (s) => !done.has(s),
  );
  return { done, recent, next, starter, nextBoss };
}

export function nextStep(log: Entry[], after: string) {
  const passed = new Set(log.filter((e) => completes(e) || e.kind === "skip").map((e) => e.step));
  return (
    steps.slice(steps.indexOf(after) + 1).find((s) => !passed.has(s)) ??
    steps.find((s) => !passed.has(s)) ??
    after
  );
}
