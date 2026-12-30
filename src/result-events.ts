import { caughtArea } from "./areas.ts";
import { evolutionLine } from "./evolutions.ts";
import { isChamps, isDead } from "./box.ts";
import { awardAt, badgeNotes, guideLog, isCarriedDeath, isGuided, journeyFor, splitForm, type Entry, type Journey } from "./journey.ts";
import type { Member, Run } from "./run.ts";

export type ResultEvent = {
  kind: Exclude<Entry["kind"], "skip"> | "met";
  step: string;
  member?: string;
  species?: string;
  name?: string;
  level?: number;
  method?: string;
  opponent?: string;
  badge?: string;
  team?: Entry["team"];
  wipe?: true;
  battleId?: string;
  note?: string;
  cause?: string;
  unplaced?: boolean;
};

// Manual records can outlive an evolution. Only use an encounter table when
// it identifies one possible stage at this location, level and method.
function metSpecies(run: Run, m: Member, guide: Journey | undefined, step: string, level?: number) {
  const line = evolutionLine(m.species, run);
  if (line.size === 1) return m.species;
  if (!guide || !Object.hasOwn(guide.encounters, step)) return;
  const candidates = new Set<string>();
  for (const [method, table] of Object.entries(guide.encounters[step])) {
    if (m.details?.method && method !== m.details.method) continue;
    for (const [name, levels] of Object.entries(table))
      if (line.has(splitForm(name).species) && (!level || levels.includes(level))) candidates.add(name);
  }
  if (candidates.size === 1) return [...candidates][0];
}

function majorFight(guide: Journey, step: string) {
  // Alternate leaders such as Chili and Cress share Cilan's place in the guide.
  if (awardAt(guide, step) || guide.groupOf.get(step)?.some((s) => guide.bosses.includes(s))) return true;
  if (!Object.hasOwn(guide.fights, step) || !/ rematch( \d+)?$/.test(step)) return false;
  const trainer = step.replace(/ rematch( \d+)?$/, "").split(" · ")[0];
  return guide.bosses.some((boss) => boss.split(" · ")[0] === trainer);
}

// The journal is chronological. Roster order is editable, so never use it to date encounters.
export function resultEvents(run: Run) {
  const journal = run.journal ?? [];
  const guide = isGuided(run) ? journeyFor(run) : undefined;
  const entries = guide ? guideLog(guide, journal) : journal;
  const members = new Map(run.members.map((m) => [m.id, m]));
  const caught = new Set(entries.filter((e) => e.kind === "catch").map((e) => e.id));
  const deaths = new Set(entries.flatMap((e) => e.deaths ?? []));
  const carried = new Set(entries.filter(isCarriedDeath).map((e) => e.id));
  const champs = new Set(run.boxes.filter(isChamps).map((b) => b.id));
  const dead = new Set(run.boxes.filter(isDead).map((b) => b.id));
  const visible = (m: Member) => !m.details?.hidden && !carried.has(m.id);
  const subject = (m: Member) => ({ member: m.id, name: m.name, species: m.species });
  const met = new Map<string, ResultEvent[]>();
  const undated: ResultEvent[] = [];
  for (const m of run.members) {
    if (!visible(m) || (!m.slot && champs.has(m.box ?? "0"))) continue;
    const d = m.details;
    if (!caught.has(m.id) && d?.met) {
      const step = caughtArea(run, m) ?? d.met;
      const level = Number(d.metLevel) || undefined;
      const group = met.get(step) ?? [];
      group.push({ kind: "met", member: m.id, name: m.name, step, level, method: d.method,
        species: metSpecies(run, m, guide, step, level) });
      met.set(step, group);
    }
    if (!m.slot && dead.has(m.box ?? "0") && !deaths.has(m.id))
      undated.push({ ...subject(m), kind: "death", step: "Dead", level: m.level, unplaced: true });
  }
  const events: ResultEvent[] = [];
  for (const e of entries) {
    if (isCarriedDeath(e)) continue;
    const { kind, step, note } = e;
    if (kind === "catch") {
      const m = members.get(e.id);
      if (!m || visible(m))
        events.push({ kind, step, note, member: e.id, name: m?.name, species: e.species, level: e.level, method: e.method });
    } else if (kind === "skip") {
      // Keep the encounter or commentary at this point without drawing a skip.
      events.push(...met.get(step) ?? []);
      met.delete(step);
      if (note) events.push({ kind: "note", step, note });
    } else if (kind === "win" || kind === "loss") {
      const casualty = e.deaths?.some((id) => {
        const member = members.get(id);
        return !member || visible(member);
      });
      const trackedTeam = e.team && (e.opponent || kind === "loss");
      if (!e.wipe && !trackedTeam && !casualty && !(guide && majorFight(guide, e.opponent ?? step))) {
        if (note) events.push({ kind: "note", step, note, opponent: e.opponent });
        continue;
      }
      const badge = guide && kind === "win" && !e.opponent ? awardAt(guide, step) : undefined;
      const team = e.team?.filter(({ member }) => {
        const m = members.get(member);
        return m && visible(m);
      });
      const imported = badge && (note === badgeNotes.game || note === badgeNotes.v1);
      events.push({ kind, step, note: imported ? undefined : note, opponent: e.opponent, badge, battleId: e.id,
        ...(e.wipe && { wipe: true }), ...(team?.length && { team }) });
    } else if (kind !== "death") {
      events.push({ kind, step, note });
    }
    for (const id of e.deaths ?? []) {
      const m = members.get(id);
      if (m && !visible(m)) continue;
      events.push({
        kind: "death", step, member: id, name: m?.name, species: m?.species, level: m?.level,
        cause: e.causes?.[id], opponent: e.opponent,
        battleId: kind === "death" ? undefined : e.id,
      });
    }
  }
  for (const group of met.values())
    for (const event of group) events.push({ ...event, unplaced: true });
  return events.concat(undated);
}

// Keep the public event stream flat. Only the exact fight that recorded a
// death can own it, even when two attempts have the same location and foe.
export function timelineGroups(events: ResultEvent[]) {
  const groups: { event: ResultEvent; casualties: ResultEvent[] }[] = [];
  for (const event of events) {
    const previous = groups.at(-1);
    if (event.kind === "death" && event.battleId && previous?.event.battleId === event.battleId)
      previous.casualties.push(event);
    else groups.push({ event, casualties: [] });
  }
  return groups;
}
