import { areaCounts, areasFor, caughtArea } from "../areas.ts";
import { isDead } from "../box.ts";
import { checkpointsFor } from "../checkpoints.ts";
import { gameName } from "../games.ts";
import { isCarriedDeath, isGuided, journeyFor, levelCap, progress, type Entry } from "../journey.ts";
import type { Member, Run } from "../run.ts";
import { partyMembers, searchKey } from "../utils/pokemon.ts";

const who = (m: Member) => ({ member: m.id, name: m.name, species: m.species, level: m.level });
const counted = (n: number, unit: string) => n + " " + unit + (n === 1 ? "" : "s");
type Opponent = { name: string; step: string; extra: boolean; attempts: number; wins: number; losses: number; wipes: number; deaths: number };
type Attempt = {
  id: string; step: string; name: string; extra: boolean; attempt: number; result: "win" | "loss" | "wipe";
  team?: { member: string; name: string; species: string; fallen: boolean }[];
  deaths: { member: string; name: string; species: string; cause?: string }[];
  note?: string;
};

// All counts are projections of the current run. Edits, corrections and Undo
// never have to update an independent counter. Preserve guide and journal order.
export function runReport(run: Run) {
  const log = run.journal ?? [];
  // Earlier losses still occupy a Dead box. As on the timeline, they belong
  // to the game in which they were recorded, even when they have no cause.
  const carried = new Set(log.filter(isCarriedDeath).map((e) => e.id));
  const visible = new Map(run.members.filter((m) => !m.details?.hidden && !carried.has(m.id)).map((m) => [m.id, m]));
  const guide = journeyFor(run);
  const points = checkpointsFor(run);
  const badges = points.filter((c) => c.badge);
  const checkpoints = points.filter((c) => c.custom).map(({ name, earned }) => ({ name, earned }));
  const boss = isGuided(run) ? progress(guide, log).nextBoss : undefined;
  const suggested = boss && Object.hasOwn(guide.fights, boss) ? levelCap(guide, boss) : null;
  const manual = Number(run.trainer?.levelCap) || null;
  const cap = manual ?? suggested;
  const party = partyMembers(run.members).filter((m) => visible.has(m.id));
  const areas = areasFor(run).filter((a) => !a.hidden);
  const counts = areaCounts(areas);
  const resolved = counts.caught + counts.missed;
  const caught = new Map<string, Entry>();
  const dates = new Map<string, { entry: Entry; index: number }>();
  const opponents = new Map<string, Opponent>();
  const battles: Attempt[] = [];
  const events: { id: string; kind: Entry["kind"] | "wipe"; step: string; title: string; detail: string }[] = [];
  let wins = 0, losses = 0, wipes = 0, streak = 0, best = 0, clean = 0;
  for (const [index, e] of log.entries()) {
    if (e.kind === "catch") caught.set(e.id, e);
    if (isCarriedDeath(e)) continue;
    const deaths = (e.deaths ?? []).flatMap((member) => {
      const m = visible.get(member);
      if (!m) return [];
      dates.set(member, { entry: e, index });
      const cause = e.causes?.[member];
      return [{ member, name: m.name, species: m.species, ...(cause && { cause }) }];
    });
    const member = e.kind === "catch" && visible.get(e.id);
    if ((e.kind !== "catch" || member) && (e.kind !== "death" || deaths.length)) {
      const title = member ? member.name : e.kind === "death" ? deaths[0].name :
        e.kind === "note" && e.step === "Run" ? "Run note" : e.opponent || e.step;
      const fallen = deaths.map((m) => [e.kind !== "death" && m.name, m.cause].filter(Boolean).join(" — ")).filter(Boolean);
      const detail = [
        e.step !== title && e.step !== "Run" && e.kind !== "death" && e.step,
        member && member.name !== e.species && e.species,
        member && e.level && "Lv. " + e.level, member && e.method,
        fallen.join(", "), e.note,
      ].filter(Boolean).join(" · ");
      events.push({ id: e.id, kind: e.wipe ? "wipe" : e.kind, step: e.step, title, detail });
    }
    if (deaths.length) streak = 0;
    if (e.kind !== "win" && e.kind !== "loss") continue;
    const key = JSON.stringify([e.step, e.opponent ? searchKey(e.opponent) : null]);
    const opponent = opponents.get(key) ?? {
      name: e.opponent ?? e.step, step: e.step, extra: !!e.opponent, attempts: 0, wins: 0, losses: 0, wipes: 0, deaths: 0,
    };
    opponents.set(key, opponent);
    opponent.attempts++;
    opponent.deaths += deaths.length;
    if (e.kind === "win") {
      wins++;
      opponent.wins++;
      if (!deaths.length) {
        clean++;
        best = Math.max(best, ++streak);
      }
    } else {
      losses++;
      opponent.losses++;
      streak = 0;
      if (e.wipe) { opponent.wipes++; wipes++; }
    }
    const team = e.team?.flatMap(({ member, species }) => {
      const m = visible.get(member);
      return m ? [{ member, species, name: m.name, fallen: !!e.deaths?.includes(member) }] : [];
    });
    battles.push({
      id: e.id, step: e.step, name: opponent.name, extra: !!e.opponent, attempt: opponent.attempts,
      result: e.wipe ? "wipe" : e.kind, deaths, ...(team?.length && { team }), ...(e.note && { note: e.note }),
    });
  }

  const dead = new Set(run.boxes.filter(isDead).map((b) => b.id));
  const memorial = [...visible.values()].filter((m) => dates.has(m.id) || (!m.slot && dead.has(m.box ?? "0")))
    .sort((a, b) => (dates.get(b.id)?.index ?? -1) - (dates.get(a.id)?.index ?? -1))
    .map((m) => {
      const e = dates.get(m.id)?.entry;
      const at = e && e.kind !== "death" ? e.opponent ?? e.step : undefined;
      const cause = e?.causes?.[m.id];
      const met = caughtArea(run, m, caught.get(m.id));
      return { ...who(m), recorded: !!e, ...(at && { at }), ...(cause && { cause }), ...(met && { met }) };
    });
  const marks = { earned: badges.filter((b) => b.earned).length, total: badges.length };
  const ranked = [...opponents.values()].sort((a, b) => b.deaths - a.deaths || b.wipes - a.wipes || b.attempts - a.attempts);
  const summary = [
    run.title || "Nuzlocke", !run.title.endsWith(gameName(run)) && gameName(run),
    marks.total && marks.earned + "/" + marks.total + " badges",
    checkpoints.length && checkpoints.filter((c) => c.earned).length + "/" + checkpoints.length + " checkpoints",
    counted(wins, "win"), losses + (losses === 1 ? " loss" : " losses"), counted(wipes, "wipe"),
    counted(memorial.length, "death"), resolved && (counts.caught + " caught, " + counts.missed + " missed"),
    boss && "Next up · " + boss, cap && "Level cap " + cap,
  ].filter((value) => !!value).join(" · ");
  return {
    summary, badges: marks, checkpoints, events: events.reverse(), party: party.map(who),
    next: { boss: boss ?? null, cap, suggested, manual, over: party.filter((m) => cap !== null && m.level > cap).map(who) },
    encounters: {
      ...counts, percent: resolved ? Math.round(100 * counts.caught / resolved) : null,
      areas: areas.map(({ name, state, members }) => ({
        name, state, members: members.flatMap((id) => visible.has(id) ? [who(visible.get(id)!)] : []),
      })),
    },
    fights: { wins, losses, wipes, clean, streak, best, opponents: ranked, battles: battles.reverse() },
    deaths: memorial.length, memorial,
  };
}
export type RunReport = ReturnType<typeof runReport>;
