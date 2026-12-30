import { ApiError } from "../api-input.ts";
import { isDead } from "../box.ts";
import type { SaveSignal } from "../game-save.ts";
import { awardAt, journeyFor, type Entry } from "../journey.ts";
import type { Create } from "../library.ts";
import { deathFor, locationOf, type Run } from "../run.ts";
import { planUpdate } from "../save-update.ts";
import { searchKey } from "../utils/pokemon.ts";
import { trackCommand } from "./command.ts";

export type Signal = SaveSignal & { reason?: string; cause?: string; confirmed?: boolean };
export type Candidate = {
  member: string; species: string; name: string; level: number; reason: string; cause?: string; confirmed: boolean;
};
export type Links = Map<string, string>;
export type Observation = { change: Create; signals: Signal[]; partyOnly?: boolean; badgesUnknown?: boolean };

function seconds(value = "") {
  if (!/^\d+:\d\d(:\d\d)?$/.test(value)) return NaN;
  const [h, m, s = 0] = value.split(":").map(Number);
  return h * 3600 + m * 60 + s;
}

// Only unique source IDs may bind a Pokémon across observations. Earlier games
// don't have a PID and use the existing DV, nickname and met-location matcher.
export function review(run: Run, { change, signals, partyOnly, badgesUnknown }: Observation, links: Links = new Map()) {
  const rows = change.copy!.members;
  const warnings = new Set<string>();
  const known = new Map<string, string>();
  const next = new Map(links);
  const counts = new Map<string, number>();
  const members = new Map(run.members.map((m) => [m.id, m]));
  for (const { key } of signals) if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  for (const { id, key } of signals) {
    if (!key || counts.get(key) !== 1) continue;
    const member = links.get(key);
    if (member && members.has(member)) known.set(id, member);
  }
  const reserved = new Set(links.values());
  const distinct = new Set(signals.filter((s) => s.key && counts.get(s.key) === 1).map((s) => s.id));
  const matches = new Map<string, string>();
  const ambiguous = new Set<string>();
  const plan = planUpdate(run, change, {
    known, partyOnly,
    mayMatch: (saved, member) => !distinct.has(saved) || !reserved.has(member),
    matched(saved, member, uncertain) {
      matches.set(saved, member);
      if (uncertain) ambiguous.add(member);
    },
  });
  const { parts, ...summary } = plan;
  const candidates: Candidate[] = [];
  const party = [];
  const source = new Map(signals.map((s) => [s.id, s]));
  const fallen = new Set(run.boxes.filter(isDead).map((b) => b.id));
  for (const row of rows) {
    const signal = source.get(row.id!)!;
    const member = matches.get(row.id!) ?? row.id!;
    const old = members.get(member);
    if (signal.key && counts.get(signal.key) === 1) next.set(signal.key, member);
    const name = old && searchKey(old.name) !== searchKey(old.species) ? old.name : row.name;
    const species = row.species!;
    const level = row.level;
    const buried = old && (fallen.has(locationOf(old)) || !!deathFor(run, member));
    if (row.slot) {
      party.push({ member, name, species, level, slot: row.slot, hp: signal.hp, maxHp: signal.maxHp, fallen: !!buried });
      if (buried && !signal.reason) warnings.add(name + " is already recorded as dead. The game can’t revive them here.");
    }
    if (buried) continue;
    if (old && old.level > level) warnings.add("Some levels went down. This may be an older save.");
    if (signal.reason) candidates.push({
      member, name, species, level, reason: signal.reason, confirmed: !!signal.confirmed, ...(signal.cause && { cause: signal.cause }),
    });
  }
  const uncertain = [...new Set([...plan.changed.map((c) => c.id), ...candidates.map((c) => c.member)])]
    .filter((id) => ambiguous.has(id)).map((id) => members.get(id)!.name);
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
    ...summary, party, candidates, warnings: [...warnings], battles,
    ...(badgesUnknown && { badgesRead: false as const }),
    hasChanges: !!parts,
    command: trackCommand(run, parts),
  };
  return { preview, plan, links: next };
}
export type Review = ReturnType<typeof review>;
export type Preview = Review["preview"];

export function requireTrainer(run: Run, trainer: string, id: string) {
  if (!trainer || !id) throw new ApiError("This save has no trainer name or ID. Save again after choosing a starter.", 422);
  if (run.trainer?.id && run.trainer.id !== id)
    throw new ApiError("This trainer ID belongs to another run. Open that run or import the save separately.", 409);
}
