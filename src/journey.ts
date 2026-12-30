import data from "../data/generated/journeys.json" with { type: "json" };
import { familyRoot } from "./evolutions.ts";
import { baseGame, definitionOf, type Game, type GameChoice, type GameInput } from "./games.ts";
import type { GameDefinition } from "./game-definition.ts";
import type { Member } from "./run.ts";
import { tradesFor } from "./trades.ts";
import { maxPartySize, partyMembers, validName, isLevel, searchKey } from "./utils/pokemon.ts";

type Party = [species: string, level: number][];
// Branches in the route. "any" paths can be done in any order, "either" paths both lead on, and
// "tracks" are stories that run side by side. Paths hold positions in the list of steps.
export type Fork = { kind: "any" | "either" | "tracks"; names?: string[]; paths: number[][] };
type Source = {
  localTrainers?: Record<string, (string | [name: string, party: Party, starter?: string])[]>;
  rates?: Record<string, Record<string, Record<string, number>>>;
  caps?: Record<string, number | null>;
  forks: Fork[];
  optional: number[];
  steps: (string | string[])[];
  badges: [string, string][];
  bosses: string[];
  areas: Record<string, Record<string, Record<string, string | number>>>;
  fights: Record<string, Party | Record<string, Party>>;
};
// Every game's table is JSON text until it's needed.
const texts: Record<Game, string> = data;
const sources = new Map<Game, Source>();
function sourceFor(game: Game) {
  let source = sources.get(game);
  if (!source) sources.set(game, (source = JSON.parse(texts[game]) as Source));
  return source;
}

function levels(text: string | number) {
  return String(text)
    .split(",")
    .flatMap((part) => {
      const [low, high = low] = part.split("-").map(Number);
      return Array.from({ length: high - low + 1 }, (_, i) => low + i);
    });
}
function load(game: Game, source = sourceFor(game), trades = tradesFor(game)) {
  const encounters: Record<string, Record<string, Record<string, number[]>>> = {};
  for (const [area, methods] of Object.entries(source.areas)) {
    encounters[area] = {};
    for (const [method, found] of Object.entries(methods))
      encounters[area][method] = Object.fromEntries(
        Object.entries(found).map(([species, text]) => [species, levels(text)]),
      );
  }
  // Steps in a group replace each other, such as May and Brendan. Finishing one passes the rest.
  const groups = source.steps.map((step) => (typeof step === "string" ? [step] : step));
  const groupOf = new Map(groups.flatMap((group) => group.map((step) => [step, group])));
  const steps = groups.flat();
  return {
    encounters,
    localTrainers: source.localTrainers,
    rates: source.rates,
    game,
    trades,
    fights: source.fights,
    caps: source.caps ?? {},
    groups,
    groupOf,
    steps,
    known: new Set(steps),
    // The badge, crystal or other award for each fight, in the order it's usually earned.
    badges: Object.fromEntries(source.badges) as Record<string, string>,
    bosses: source.bosses,
    forks: source.forks,
    // Places the story never requires.
    optional: new Set(source.optional),
    starters: Object.keys(encounters.Starter.Starter),
  };
}
export type Journey = ReturnType<typeof load>;
const loaded = new Map<Game, Journey>();
const custom = new WeakMap<GameDefinition, Journey>();
function fromDefinition(def: GameDefinition) {
  const trades: ReturnType<typeof tradesFor> = {};
  const rates: NonNullable<Source["rates"]> = {};
  const caps: NonNullable<Source["caps"]> = {};
  const localTrainers: NonNullable<Source["localTrainers"]> = {};
  const source: Source = {
    steps: ["Starter"], areas: { Starter: { Starter: Object.fromEntries(def.starters.map((s) => [s.species, s.level])) } },
    bosses: [], fights: {}, badges: [], forks: [], optional: [], rates, caps, localTrainers,
  };
  for (const entry of def.steps) {
    if (entry.optional) source.optional.push(source.steps.length);
    if ("trainer" in entry) {
      const { trainer, area, team, cap, badge } = entry;
      source.steps.push(trainer);
      source.fights[trainer] = team.map(({ species, level }) => [species, level]);
      if (area) (localTrainers[area] ??= []).push(trainer);
      if (badge) source.badges.push([trainer, badge]);
      if (cap !== undefined) caps[trainer] = cap;
      if (badge || cap !== undefined || !entry.optional) source.bosses.push(trainer);
    } else {
      const { area } = entry;
      source.steps.push(area);
      const methods: Source["areas"][string] = {};
      for (const { method, species, levels, rate, give } of entry.encounters) {
        (methods[method] ??= {})[species] = levels.join(",");
        if (rate !== undefined) ((rates[area] ??= {})[method] ??= {})[species] = rate;
        if (method === "Trade") (trades[area] ??= {})[species] = give ? { give } : { kind: "any" };
      }
      source.areas[area] = methods;
    }
  }
  return load(def.base, source, trades);
}

// Key by the pinned data itself. Different runs may use different files with the same title and ID.
export function journeyFor(input: GameInput) {
  const definition = definitionOf(input);
  if (definition) {
    let plan = custom.get(definition);
    if (!plan) custom.set(definition, (plan = fromDefinition(definition)));
    return plan;
  }
  const game = baseGame(input);
  let journey = loaded.get(game);
  if (!journey) loaded.set(game, (journey = load(game)));
  return journey;
}
// A name and roster alone give no information about a hack's route.
export const isGuided = (run: Pick<GameChoice, "customGame">) => !run.customGame || !!run.customGame.definition?.steps.length;
export const awardName = (badge: string) => (/ (Z|Stratum)$/.test(badge) ? badge : badge + " Badge");
// Older saves already contain these exact journal notes.
export const badgeNotes = { game: "Badge from your game save", v1: "Badge from your v1 save" };

// Some fights change with the player's starter or another choice. These are its options.
export function variants({ fights }: Journey, step: string) {
  const fight = Object.hasOwn(fights, step) ? fights[step] : undefined;
  return fight && !Array.isArray(fight) ? Object.keys(fight) : [];
}
// These two rematches use the starter from the linked Black or White save.
// The current run can supply an initial preview but cannot lock that choice.
export const usesLinkedStarter = (input: GameInput, step: string) =>
  !definitionOf(input) && (baseGame(input) === "black-2" || baseGame(input) === "white-2") &&
  (step.startsWith("Bianca · Route 1 rematch") || step.startsWith("Cheren · Route 5 rematch"));

// Before a choice is known, show the party that answers the first starter.
export function defaultVariant(journey: Journey, step: string): string | undefined {
  const options = variants(journey, step);
  return options.find((name) => name === journey.starters[0]) ?? options[0];
}
export function teamAt({ fights }: Journey, step: string, choice?: string) {
  if (!Object.hasOwn(fights, step)) return [];
  const fight = fights[step];
  const party = Array.isArray(fight)
    ? fight
    : choice && Object.hasOwn(fight, choice)
      ? fight[choice]
      : Object.values(fight)[0];
  return party.map(([species, level]) => ({ species, level }));
}
// The cap before a fight, which some hacks set apart from its highest level.
export const levelCap = (journey: Journey, step: string) =>
  Object.hasOwn(journey.caps, step) ? journey.caps[step] : topLevel(journey, step);
export function topLevel({ fights }: Journey, step: string) {
  const fight = fights[step];
  const parties = Array.isArray(fight) ? [fight] : Object.values(fight);
  return Math.max(...parties.flat().map(([, level]) => level));
}

// Encounter tables name forms as "Vulpix (Alolan)". The roster keeps the form apart.
export function splitForm(name: string) {
  const [, species, form] = name.match(/^(.+) \(([^()]+)\)$/) ?? [];
  return species ? { species, form } : { species: name };
}

export type Winner = { member: string; species: string; form?: string; gender?: string; shiny?: string };

// Snapshot the lineup when submitting a victory, before applying any deaths.
// Replaying an older edit must not change the journal or its stored inverse.
export function withWinningTeam(run: { members: Pick<Member, "id" | "slot" | "species" | "details">[] }, entry: Entry): Entry {
  if (entry.kind !== "win" || entry.opponent) return entry;
  return withBattleTeam(run, entry);
}

export function withBattleTeam(run: { members: Pick<Member, "id" | "slot" | "species" | "details">[] }, entry: Entry): Entry {
  const team = partyMembers(run.members).map(({ id, species, details: d }) => ({
    member: id, species,
    ...(d?.form && { form: d.form }),
    ...(d?.gender && { gender: d.gender }),
    ...(d?.shiny && { shiny: d.shiny }),
  }));
  return team.length ? { ...entry, team } : entry;
}

export type Entry = {
  id: string;
  step: string;
  kind: "catch" | "miss" | "skip" | "win" | "loss" | "note" | "death";
  species?: string;
  method?: string;
  level?: number;
  opponent?: string;
  wipe?: true;
  team?: Winner[];
  deaths?: string[];
  causes?: Record<string, string>;
  note?: string;
};

// An extra fight can share a guide stop with a story trainer. Only the
// location part of “Trainer · Place” belongs to the extra fight.
export function journalPlace(game: GameInput, { step, opponent }: Pick<Entry, "step" | "opponent">) {
  if (!opponent || !Object.hasOwn(journeyFor(game).fights, step)) return step;
  return step.split(" · ").slice(1).join(" · ") || undefined;
}

export const maxEntries = 2048;
const keys = new Set([
  "id",
  "step",
  "kind",
  "species",
  "method",
  "level",
  "opponent",
  "wipe",
  "team",
  "deaths",
  "causes",
  "note",
]);
const uuid = (s: string) =>
  typeof s === "string" && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s);
const clean = (s: unknown, max: number) =>
  typeof s === "string" && !!s.trim() && s.length <= max && !/[\x00-\x1f]/.test(s);
export const maxCause = 120;
export const validCause = (value: unknown) =>
  typeof value === "string" && value === value.trim() && clean(value, maxCause);

export function validTeam(team: Winner[]) {
  return Array.isArray(team) && team.length > 0 && team.length <= maxPartySize &&
    team.every((m) => m && typeof m === "object" && clean(m.member, 64) && validName(m.species) &&
      (m.form === undefined || clean(m.form, 120)) &&
      (m.gender === undefined || clean(m.gender, 120)) &&
      (m.shiny === undefined || m.shiny === "1") &&
      Object.keys(m).every((key) => ["member", "species", "form", "gender", "shiny"].includes(key))) &&
    new Set(team.map((m) => m.member)).size === team.length;
}

// The shape of an entry, whatever its game. Saved journals are only held to this,
// so correcting an encounter table never makes an existing run unreadable.
export function validShape(e: Entry) {
  if (
    !e ||
    !uuid(e.id) ||
    (e.wipe !== undefined && (e.kind !== "loss" || e.wipe !== true)) ||
    (e.team !== undefined && ((e.kind !== "win" && e.kind !== "loss") || !validTeam(e.team))) ||
    !clean(e.step, 100) ||
    (e.kind === "death" && e.step !== "Dead") ||
    (e.note !== undefined && !clean(e.note, 240)) ||
    Object.keys(e).some((k) => !keys.has(k))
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
        : e.opponent === undefined || clean(e.opponent, 60)) &&
      e.deaths.length <= maxPartySize &&
      new Set(e.deaths).size === e.deaths.length &&
      e.deaths.every((id) => clean(id, 64))
    );
  }
  if (e.deaths !== undefined || e.causes !== undefined || e.opponent !== undefined) return false;
  if (e.kind === "catch") return validName(e.species) && clean(e.method, 60) && isLevel(e.level);
  if (e.species !== undefined || e.method !== undefined || e.level !== undefined) return false;
  if (e.kind === "note") return !!e.note;
  return e.step !== "Starter" && (e.kind === "skip" || e.kind === "miss");
}
// Older journals and cartridge imports have just one met location. Use the
// original encounter when available. Overlapping rolls and misses count once,
// at the first stop, and the stored journal stays intact.
const outside = "Pinwheel Forest (Outside)";
const inside = "Pinwheel Forest (Inside)";
export function encounterStep(journey: Journey, { step, species, level, method }: Pick<Entry, "step" | "species" | "level" | "method">) {
  if (!journey.encounters[outside] || searchKey(step) !== "pinwheelforest") return step;
  if (!validName(species)) return outside;
  const matches = (area: string, name: string, exact: boolean) =>
    Object.entries(journey.encounters[area]).some(([way, table]) => {
      if (!Object.hasOwn(table, name)) return false;
      return !exact || ((!method || method === way) && (!level || table[name].includes(level)));
    });
  // A save import may already have evolved. Prefer the species recorded at capture.
  const names = new Set([species, familyRoot(species)]);
  for (const exact of [true, false]) {
    for (const name of names) {
      if (matches(outside, name, exact)) return outside;
      if (matches(inside, name, exact)) return inside;
    }
  }
  return outside;
}

export function guideLog(journey: Journey, log: Entry[]) {
  if (!journey.encounters[outside] || !log.some((e) => e.step === "Pinwheel Forest")) return log;
  return log.map((e) => {
    const step = encounterStep(journey, e);
    return step === e.step ? e : { ...e, step };
  });
}

// Whether an entry can happen in this game.
export function validEntry(e: Entry, game: GameInput): boolean {
  if (!validShape(e)) return false;
  if (e.kind === "death") return true;
  const journey = journeyFor(game);
  const { known, fights, encounters } = journey;
  if (e.step === "Pinwheel Forest") e = { ...e, step: encounterStep(journey, e) };
  if (!known.has(e.step)) return false;
  if (e.kind === "win" || e.kind === "loss")
    return e.opponent !== undefined || Object.hasOwn(fights, e.step);
  if (e.kind === "miss") return Object.hasOwn(encounters, e.step);
  if (e.kind !== "catch") return true;
  if (!Object.hasOwn(encounters, e.step)) return false;
  const methods = encounters[e.step];
  return (
    Object.hasOwn(methods, e.method!) &&
    Object.hasOwn(methods[e.method!], e.species!) &&
    methods[e.method!][e.species!].includes(e.level!)
  );
}
// Before a change reaches its run, it only has to fit some game.
export const validSomewhere = (e: Entry) =>
  validShape(e) &&
  (Object.keys(texts) as Game[]).some((game) => {
    const { areas, fights } = sourceFor(game);
    const legacy = e.step === "Pinwheel Forest" && Object.hasOwn(areas, outside);
    return (legacy || Object.hasOwn(areas, e.step) || Object.hasOwn(fights, e.step)) && validEntry(e, game);
  });

// A death brought along from an earlier game of a Generationlocke. It keeps the cause, but isn't
// part of this game's timeline or its count of deaths.
export const isCarriedDeath = (e: Entry) => e.kind === "death" && e.id === e.deaths?.[0];
export function completes(e: Entry) {
  return e.kind === "catch" || e.kind === "miss" || (e.kind === "win" && !e.opponent);
}
export function validJournal(entries: Entry[], members: Set<string>) {
  if (!Array.isArray(entries) || entries.length > maxEntries) return false;
  const ids = new Set<string>(),
    done = new Set<string>();
  for (const e of entries) {
    if (
      !validShape(e) ||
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

// The Striaton leader fought in Black and White has the edge on the player's starter.
const striaton: Record<string, string> = { Snivy: "Chili", Tepig: "Cress", Oshawott: "Cilan" };
// Pick the alternative that fits this run so far, such as the rival already met.
export function choose(group: string[], log: Entry[], starter?: string) {
  if (group.length === 1) return group[0];
  const met = log.filter((e) => !e.opponent && (e.kind === "win" || e.kind === "loss"));
  const hard = met.some((e) => e.step.includes("Challenge Mode"));
  const options = group.filter((step) => step.includes("Challenge Mode") === hard);
  const names = new Set(met.map((e) => e.step.split(" · ")[0]));
  return (
    options.find((step) => step === striaton[starter ?? ""]) ??
    options.find((step) => names.has(step.split(" · ")[0])) ??
    options[0] ??
    group[0]
  );
}
const starterOf = (log: Entry[]) =>
  log.find((e) => e.step === "Starter" && e.kind === "catch")?.species;
export function progress(journey: Journey, log: Entry[]) {
  log = guideLog(journey, log);
  const done = new Set(log.filter(completes).map((e) => e.step));
  const skipped = new Set(log.filter((e) => e.kind === "skip" && !done.has(e.step)).map((e) => e.step));
  // Entries from a game the run used before stay in the log without setting its place.
  const recent = log.findLast(
    (e) => !e.opponent && e.kind !== "note" && e.kind !== "death" && journey.known.has(e.step),
  );
  const next = !recent
    ? "Starter"
    : recent.kind === "loss"
      ? recent.step
      : nextStep(journey, log, recent.step);
  const starter = starterOf(log);
  const beaten = (step: string) => journey.groupOf.get(step)!.some((s) => done.has(s));
  const boss = journey.bosses.find((step) => !beaten(step));
  const nextBoss = boss && choose(journey.groupOf.get(boss)!, log, starter);
  const awards = Object.entries(journey.badges).map(([step, badge]) => ({
    step: choose(journey.groupOf.get(step)!, log, starter),
    badge,
    earned: beaten(step),
  }));
  return { done, skipped, recent, next, starter, nextBoss, awards };
}
export function nextStep(journey: Journey, log: Entry[], after: string) {
  const passed = new Set(guideLog(journey, log).filter((e) => completes(e) || e.kind === "skip").map((e) => e.step));
  const open = (group: string[]) => !group.some((step) => passed.has(step));
  const at = journey.groups.indexOf(journey.groupOf.get(after)!);
  const group = journey.groups.slice(at + 1).find(open) ?? journey.groups.find(open);
  return group ? choose(group, log, starterOf(log)) : after;
}
// The award for winning any fight that replaces the listed one.
export function awardAt(journey: Journey, step: string): string | undefined {
  return journey.groupOf.get(step)?.map((s) => journey.badges[s]).find(Boolean);
}
