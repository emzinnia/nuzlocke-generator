import { isChamps, isDead } from "./box.ts";
import { awardAt, guideLog, isCarriedDeath, isGuided, journeyFor, type Entry } from "./journey.ts";
import type { Member, Run } from "./run.ts";

export type ResultEvent = {
  kind: Entry["kind"] | "met";
  step: string;
  member?: string;
  species?: string;
  name?: string;
  level?: number;
  method?: string;
  opponent?: string;
  badge?: string;
  note?: string;
  cause?: string;
  unplaced?: boolean;
};

// The journal is chronological. Roster order is editable, so never use it to date encounters.
export function resultEvents(run: Run) {
  const journal = run.journal ?? [];
  const guide = isGuided(run) ? journeyFor(run.game) : undefined;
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
      const group = met.get(d.met) ?? [];
      group.push({ ...subject(m), kind: "met", step: d.met, level: Number(d.metLevel) || undefined, method: d.method });
      met.set(d.met, group);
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
    } else if (kind === "skip" && met.has(step)) {
      // Older runs sometimes record the encounter on the Pokémon and skip the guide step.
      events.push(...met.get(step)!);
      met.delete(step);
      if (note) events.push({ kind: "note", step, note });
    } else if (kind !== "death") {
      const badge = guide && kind === "win" && !e.opponent ? awardAt(guide, step) : undefined;
      events.push({ kind, step, note, opponent: e.opponent, badge });
    }
    for (const id of e.deaths ?? []) {
      const m = members.get(id);
      if (m && !visible(m)) continue;
      events.push({
        kind: "death", step, member: id, name: m?.name, species: m?.species, level: m?.level,
        cause: e.causes?.[id], opponent: e.opponent,
      });
    }
  }
  for (const group of met.values())
    for (const event of group) events.push({ ...event, unplaced: true });
  return events.concat(undated);
}
