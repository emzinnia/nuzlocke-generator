import { ApiError, object } from "../api-input.ts";
import { areasFor } from "../areas.ts";
import { familyRoot } from "../evolutions.ts";
import { gameName, type Game } from "../games.ts";
import { encounterStep, isGuided, journeyFor, progress, splitForm, validCause, withBattleTeam, type Entry } from "../journey.ts";
import type { Create } from "../library.ts";
import { columns, stats, validDetail, validDetails, type Details } from "../profile.ts";
import type { Run } from "../run.ts";
import { isLevel, partyLimit, searchKey, validName } from "../utils/pokemon.ts";
import { review, seconds, type Links, type Signal } from "./review.ts";
import { matchChoices, type Choices } from "./matches.ts";

// Only data that the game exposes. Keys identify individual Pokémon, not party positions.
// Current HP, battle observations and source keys never go in a shared run.
export type LiveMon = {
  key: string; species: string; form?: string; name?: string; level: number;
  hp?: number; maxHp?: number; shiny?: boolean; item?: string; moves?: string[];
  area?: string; metLevel?: number; dead?: boolean; cause?: string; summary?: Details; egg?: boolean;
};
export type Frame = {
  game?: Game; party: LiveMon[]; bench?: LiveMon[]; badges?: number | number[];
  location?: string; opponent?: string; missed?: string[]; wipe?: boolean; time?: string;
};
const clean = (s: unknown, max = 80): s is string =>
  typeof s === "string" && s.length > 0 && s.length <= max && s === s.trim() && !/[\u0000-\u001f]/.test(s);
const small = (n: unknown) => Number.isSafeInteger(n) && Number(n) >= 0 && Number(n) < 10000;
const invalid = (message: string): never => { throw new ApiError(message, 422); };

// Only the permanent summary fields a game can report. Keep user notes,
// images, links and transient battle conditions outside this channel.
const summaryKeys = new Set(["ability", "nature", "gender", "ball", "origin", "friendship",
  ...stats.flatMap(s => columns.map(c => s + " " + c))]);
export function liveSummary(details: Details): Details {
  return Object.fromEntries(Object.entries(details).filter(([key]) => summaryKeys.has(key)));
}
function validSummary(details: unknown, maxHp?: number) {
  if (!validDetails(details)) return false;
  return Object.entries(details).every(([key, value]) => {
    if (!summaryKeys.has(key)) return false;
    const stat = key.endsWith(" Stat");
    if (!stat && !key.endsWith(" IV") && !key.endsWith(" EV") && key !== "friendship") return true;
    const n = Number(value);
    return /^(0|[1-9]\d{0,2})$/.test(value) && n >= (stat ? 1 : 0) &&
      n <= (stat ? 999 : key.endsWith(" IV") ? 31 : 255) &&
      (key !== "HP Stat" || maxHp === undefined || maxHp === n);
  });
}

export function validateFrame(run: Run, data: unknown): Frame {
  object(data, ["game", "party", "bench", "location", "opponent", "badges", "missed", "wipe", "time"]);
  if (data.game !== undefined && data.game !== run.game) invalid("This game doesn’t match " + gameName(run) + ".");
  const { party, bench, location, opponent, badges, missed, wipe, time } = data;
  if (!Array.isArray(party) || !party.length || party.length > partyLimit(run)) invalid("Waiting for a complete party that fits this run.");
  if (bench !== undefined && (!Array.isArray(bench) || bench.length > 1024)) invalid("Invalid box list.");
  if ((location !== undefined && !clean(location)) || (opponent !== undefined && !clean(opponent)) ||
    (time !== undefined && (typeof time !== "string" || !/^\d{1,5}:[0-5]\d(:[0-5]\d)?$/.test(time))) ||
    (wipe !== undefined && typeof wipe !== "boolean") ||
    (missed !== undefined && (!Array.isArray(missed) || missed.length > 1024 || missed.some((v) => !clean(v)))))
    invalid("Invalid live game details.");
  if (badges !== undefined && (Array.isArray(badges)
    ? badges.length > 32 || badges.some((b) => !small(b) || b < 1 || b > 32) || new Set(badges).size !== badges.length
    : !small(badges) || Number(badges) > 32)) invalid("Invalid badge count or positions.");
  const frame = data as Frame;
  const keys = new Set<string>();
  for (const m of [...frame.party, ...(frame.bench ?? [])]) {
    object(m, ["key", "species", "form", "name", "level", "hp", "maxHp", "shiny", "item", "moves", "area", "metLevel", "dead", "cause", "summary", "egg"]);
    if (!clean(m.key, 128) || keys.has(m.key) || !validName(m.species) || !isLevel(m.level) ||
      (m.name !== undefined && !validName(m.name)) || (m.form !== undefined && !validDetail("form", m.form)) ||
      (m.hp !== undefined && (!small(m.hp) || !small(m.maxHp) || !m.maxHp || m.hp > m.maxHp)) ||
      (m.maxHp !== undefined && m.hp === undefined) || (m.shiny !== undefined && typeof m.shiny !== "boolean") ||
      (m.summary !== undefined && !validSummary(m.summary, m.maxHp)) ||
      (m.egg !== undefined && typeof m.egg !== "boolean") || (m.egg && (m.hp !== undefined || m.dead || m.cause)) ||
      (m.dead !== undefined && typeof m.dead !== "boolean") || (m.cause !== undefined && !validCause(m.cause)) ||
      (m.item !== undefined && !validDetail("item", m.item)) || (m.area !== undefined && !validDetail("met", m.area)) ||
      (m.metLevel !== undefined && !isLevel(m.metLevel)) ||
      (m.moves !== undefined && (!Array.isArray(m.moves) || m.moves.length > 4 || m.moves.some((v) => !validDetail("move1", v)))))
      invalid("Invalid or duplicate live Pokémon. Check identity, HP, level and details.");
    keys.add(m.key);
  }
  return structuredClone(frame);
}

function catchAt(run: Run, m: LiveMon, id: string, places: Map<string, string>): Entry | undefined {
  if (m.egg || m.summary?.origin || !m.area || !m.metLevel) return;
  const custom = places.get(searchKey(m.area));
  if (custom) return { id, kind: "catch", step: custom, level: m.metLevel, species: m.species, method: "Other" };
  if (!isGuided(run)) return;
  const journey = journeyFor(run);
  const { species, metLevel: level } = m;
  const name = encounterStep(journey, { step: m.area, species, level });
  const step = Object.keys(journey.encounters).find((s) => searchKey(s) === searchKey(name));
  if (!step) return;
  const root = familyRoot(species);
  const found = Object.entries(journey.encounters[step]).flatMap(([method, list]) =>
    Object.entries(list).filter(([s, levels]) => levels.includes(level) && familyRoot(splitForm(s).species) === root)
      .map(([s]) => ({ method, species: s })));
  const exact = found.find((x) => x.species === species);
  const match = exact ?? (found.length === 1 ? found[0] : undefined);
  return { id, step, kind: "catch", level, species: match?.species ?? species, method: match?.method ?? "Other" };
}

export function rewound(previous: Frame | undefined, frame: Frame) {
  const before = previous?.time, after = frame.time;
  if (!before || !after) return false;
  const precision = before.split(":").length === 3 && after.split(":").length === 3 ? 1 : 60;
  return Math.floor(seconds(before) / precision) > Math.floor(seconds(after) / precision);
}

export function possibleWipe(frame: Frame) {
  const team = frame.party.filter(m => !m.egg);
  return !!frame.wipe || (team.length > 0 && team.every(m => m.hp === 0));
}

export function liveReview(run: Run, frame: Frame, links: Links, previous?: Frame, choices?: Choices) {
  const signals: Signal[] = [];
  const journal: Entry[] = [];
  const back = rewound(previous, frame);
  const old = new Map((back ? undefined : previous)?.party.map((m) => [m.key, m]));
  const mons = [...frame.party, ...(frame.bench ?? [])];
  const places = new Map<string, string>();
  if (!isGuided(run) || run.trainer?.areas)
    for (const area of areasFor(run)) {
      if ((!isGuided(run) || area.custom) && !area.hidden && area.state === "open")
        places.set(searchKey(area.name), area.name);
    }
  const members = mons.map((m, i) => {
    const id = crypto.randomUUID();
    const { key, species, level, hp, maxHp } = m;
    const before = old.get(key);
    const dropped = hp === 0 && before?.hp !== undefined && before.hp > 0 && familyRoot(before.species, run) === familyRoot(species, run);
    const reason = m.dead ? "Death reported by the game tracker" : dropped ? "Fainted · " + before!.hp + " → 0 HP" :
      hp === 0 ? "Observed at 0 HP" : !m.egg && frame.wipe && i < frame.party.length ? "Wipe reported · check this Pokémon" : undefined;
    signals.push({ id, key, hp, maxHp, reason, confirmed: !!m.dead || dropped, cause: m.cause, hatched: m.egg === false });
    const details: Details = {
      ...m.summary,
      ...(m.egg && { egg: "1" }),
      ...(m.form && { form: m.form }),
      ...(m.area && { met: m.area }), ...(m.metLevel && { metLevel: String(m.metLevel) }),
      ...(m.item && { item: m.item }), ...(m.shiny && { shiny: "1" }),
      ...Object.fromEntries((m.moves ?? []).map((v, n) => ["move" + (n + 1), v])),
    };
    const caught = catchAt(run, m, id, places);
    if (caught) journal.push(caught);
    return { id, name: m.name || species, species, level, slot: i < frame.party.length ? i + 1 : 0, details };
  });
  const journey = journeyFor(run);
  const { awards } = progress(journey, run.journal ?? []);
  const { badges } = frame;
  for (const name of frame.missed ?? []) {
    const step = places.get(searchKey(name)) ?? (isGuided(run) &&
      Object.keys(journey.encounters).find((s) => s !== "Starter" && searchKey(s) === searchKey(name)));
    if (step) journal.push({ id: crypto.randomUUID(), kind: "miss", step });
  }
  if (isGuided(run)) {
    const before = previous?.badges;
    // A single new flag with the same party on both sides can identify a win.
    // Counts, first reads, reconnects and multiple awards can't tell us who fought.
    const observed = Array.isArray(before) && Array.isArray(badges) && badges.length === before.length + 1 &&
      before.every((n) => badges.includes(n)) && !previous?.wipe && !frame.wipe &&
      old.size === frame.party.length && frame.party.every((m) => old.get(m.key)?.species === m.species)
      ? badges.find((n) => !before.includes(n)) : undefined;
    if (badges !== undefined) awards.forEach(({ earned, step }, i) => {
      if (earned || !(Array.isArray(badges) ? badges.includes(i + 1) : i < badges)) return;
      const win: Entry = { id: crypto.randomUUID(), kind: "win", step, deaths: [] };
      journal.push(observed === i + 1 ? withBattleTeam({ members }, win) : win);
    });
  }
  const change: Create = {
    action: "create", id: crypto.randomUUID(), title: run.title, game: run.game,
    ...(run.customGame && { customGame: run.customGame }),
    copy: { members, boxes: [{ id: "0", name: "Boxed" }], journal, activity: [] },
  };
  const result = review(run, { change, signals, partyOnly: true, boxesUnknown: frame.bench === undefined }, links, choices);
  // Include already earned badges on the live party card without changing the edit.
  change.copy!.journal = [...(run.journal ?? []).filter((e) => e.kind === "win"), ...(result.plan.parts?.entries ?? [])];
  const { warnings, battles } = result.preview;
  if (back) warnings.push("Play time went backwards. Check for a reset or rewind.");
  if (battles.length && typeof badges === "number") warnings.push("Only a badge count was reported. Check the proposed wins in guide order.");
  if (isGuided(run) && badges !== undefined && (Array.isArray(badges) ? badges.length : badges) < awards.filter((a) => a.earned).length)
    warnings.push("Fewer badges than before. Check for a reset or rewind.");
  if (possibleWipe(frame)) warnings.push("Possible wipe. Confirm individual losses before continuing.");
  return { ...result, change };
}

// A stateless counterpart for agents. Carry returned keys forward after the edit
// is accepted. Never retain keys belonging to a different source, player or run.
export function readLive(run: Run, input: unknown) {
  object(input, ["frame", "previous", "bindings", "matches"]);
  const frame = validateFrame(run, input.frame);
  const previous = input.previous === undefined ? undefined : validateFrame(run, input.previous);
  const bindings = input.bindings ?? {};
  if (typeof bindings !== "object" || Array.isArray(bindings)) invalid("Supply a map of game keys to member IDs.");
  const links: Links = new Map();
  const ids = new Set(run.members.map((m) => m.id));
  for (const [key, id] of Object.entries(bindings)) {
    if (!clean(key, 128) || typeof id !== "string" || !ids.delete(id)) invalid("Invalid or duplicate live binding.");
    links.set(key, id);
  }
  const choices = input.matches === undefined ? undefined : matchChoices(input.matches);
  const { preview, links: next } = liveReview(run, frame, links, previous, choices);
  return { ...preview, bindings: Object.fromEntries(next) };
}
