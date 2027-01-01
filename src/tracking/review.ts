import { ApiError } from "../api-input.ts";
import { isDead } from "../box.ts";
import type { SaveSignal } from "../game-save.ts";
import { awardAt, journeyFor, type Entry } from "../journey.ts";
import type { Create } from "../library.ts";
import { deathFor, locationOf, type Run } from "../run.ts";
import { planUpdate } from "../save-update.ts";
import { searchKey } from "../utils/pokemon.ts";
import { trackCommand } from "./command.ts";
import { matchPlan, type Choices } from "./matches.ts";

export type Signal = SaveSignal & { reason?: string; cause?: string; confirmed?: boolean; hatched?: boolean };
export type Candidate = {
  member: string; species: string; name: string; level: number; reason: string; cause?: string; confirmed: boolean;
};
export type Links = Map<string, string>;
export type Observation = { change: Create; signals: Signal[]; partyOnly?: boolean; badgesUnknown?: boolean; boxesUnknown?: boolean };

export function seconds(value = "") {
  if (!/^\d+:\d\d(:\d\d)?$/.test(value)) return NaN;
  const [h, m, s = 0] = value.split(":").map(Number);
  return h * 3600 + m * 60 + s;
}

// Only unique source IDs may bind a Pokémon across observations. Earlier games
// don't have a PID and use the existing DV, nickname and met-location matcher.
export function review(run: Run, { change, signals, partyOnly, badgesUnknown, boxesUnknown }: Observation, links: Links = new Map(), choices: Choices = {}) {
  const rows = change.copy!.members;
  const warnings = new Set<string>();
  const { known, next, mayMatch, keys, describe } = matchPlan(run, rows, signals, links, choices);
  const members = new Map(run.members.map((m) => [m.id, m]));
  const matches = new Map<string, string>();
  const ambiguous = new Set<string>();
  const plan = planUpdate(run, change, {
    known, partyOnly, mayMatch,
    hatched: new Set(signals.filter(s => s.hatched).map(s => s.id)),
    matched(saved, member, tied) {
      matches.set(saved, member);
      // The last Pokémon in a tie can look unique only because another
      // was already chosen. Protect every possible target of that choice.
      if (tied) for (const m of tied) ambiguous.add(m.id);
    },
  });
  const { parts, ...summary } = plan;
  if (plan.excluded) warnings.add("Strict mode excluded details for " + plan.excluded.length + " Pokémon. Check the list before applying.");
  const candidates: Candidate[] = [];
  // Keep the current signal even for a death already in the journal. Undo
  // should dismiss that same observation until we see the Pokémon recover.
  const evidence = new Set<string>();
  const party = [];
  const source = new Map(signals.map((s) => [s.id, s]));
  const fallen = new Set(run.boxes.filter(isDead).map((b) => b.id));
  for (const row of rows) {
    const signal = source.get(row.id!)!;
    const member = matches.get(row.id!) ?? row.id!;
    const old = members.get(member);
    const key = keys.get(row.id!);
    if (key) next.set(key, member);
    const name = old && searchKey(old.name) !== searchKey(old.species) ? old.name : row.name;
    const species = row.species!;
    const level = row.level;
    const buried = old && (fallen.has(locationOf(old)) || !!deathFor(run, member));
    const egg = row.details?.egg || (old?.details?.egg && !signal.hatched);
    if (signal.reason && !egg) evidence.add(member);
    if (row.slot) {
      party.push({ member, name, species, level, slot: row.slot, hp: egg ? undefined : signal.hp, maxHp: egg ? undefined : signal.maxHp, fallen: !!buried });
      if (buried && !signal.reason) warnings.add(name + " is already recorded as dead. The game can’t revive them here.");
    }
    if (buried || egg) continue;
    if (old && old.level > level) warnings.add("Some levels went down. This may be an older save.");
    if (signal.reason) candidates.push({
      member, name, species, level, reason: signal.reason, confirmed: !!signal.confirmed, ...(signal.cause && { cause: signal.cause }),
    });
  }
  // Only a stable key can carry a guess over to a later faint. Unchanged
  // unkeyed PC duplicates shouldn't interrupt every play-time update.
  const affected = new Set([...plan.changed.map((c) => c.id), ...candidates.map((c) => c.member)]);
  for (const [id, member] of matches) if (keys.has(id)) affected.add(member);
  for (const id of ambiguous) if (!affected.has(id)) ambiguous.delete(id);
  const uncertain = [...new Set([...ambiguous].map((id) => members.get(id)!.name))];
  if (uncertain.length) warnings.add("Several Pokémon could match " + uncertain.slice(0, 3).join(", ") + ". Check their details before applying.");
  if (!partyOnly) {
    if (seconds(change.trainer?.time) < seconds(run.trainer?.time)) warnings.add("Play time went backwards. Check that this is your latest save.");
    const journey = journeyFor(run);
    const badge = (e: Entry) => e.kind === "win" && !e.opponent ? awardAt(journey, e.step) : undefined;
    const found = new Set(change.copy!.journal?.map(badge));
    if (!badgesUnknown && run.journal?.map(badge).some((name) => name && !found.has(name)))
      warnings.add("The save shows fewer badges. Your recorded wins will stay.");
    if (plan.missing.length) warnings.add("Some Pokémon are missing or excluded. They’ll stay in your run.");
  }
  const battles = (parts?.entries ?? []).filter((e) => e.kind === "win" || e.kind === "loss").map((e) => e.step);
  const preview = {
    ...describe(matches, ambiguous, warnings),
    ...summary, party, candidates, warnings: [...warnings], battles,
    ...(badgesUnknown && { badgesRead: false as const }),
    ...(boxesUnknown && { boxesRead: false as const }),
    hasChanges: !!parts,
    command: trackCommand(run, parts),
  };
  return { preview, plan, links: next, evidence };
}
export type Review = ReturnType<typeof review>;
export type Preview = Review["preview"];

export function requireTrainer(run: Run, trainer: string, id: string) {
  if (!trainer || !id) throw new ApiError("This save has no trainer name or ID. Save again after choosing a starter.", 422);
  if (run.trainer?.id && run.trainer.id !== id)
    throw new ApiError("This trainer ID belongs to another run. Open that run or import the save separately.", 409);
}
