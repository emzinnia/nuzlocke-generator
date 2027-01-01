import { isChamps, isDead } from "./box.ts";
import { familyRoot } from "./evolutions.ts";
import { detailIssues } from "./game-schema.ts";
import { completes, guideLog, isCarriedDeath, isGuided, journeyFor, type Entry } from "./journey.ts";
import type { Create } from "./library.ts";
import { moveID } from "./move-catalog.ts";
import { moveKeys, moveList, movePatch } from "./moves.ts";
import { stats, type DetailKey, type Details } from "./profile.ts";
import { locationOf, type Member, type Run } from "./run.ts";
import { trainerFields, type TrainerKey } from "./trainer.ts";
import { valuesBase, type Added, type Update, type UpdateParts } from "./update.ts";
import { partyLimit, partyMembers, searchKey } from "./utils/pokemon.ts";

// Works out what a newer save changes in a run that's already here. Pokémon are matched by what
// stays the same as they grow, so a run made by hand or from an older save works too.
type MoveChanges = { learned: string[]; forgotten: string[] };
export type SaveUpdate = {
  changed: { id: string; name: string; changes: string[]; moves?: MoveChanges }[];
  added: string[];
  missing: string[];
  excluded?: { member: string; name: string; fields: Details }[];
  parts?: UpdateParts;
};
type Saved = NonNullable<Create["copy"]>["members"][number] & { id: string; species: string };

// Match by move, not slot. A cartridge can reorder moves and use older spellings.
function compareMoves(before: Details, after: Details): MoveChanges {
  const key = (move: string) => moveID(move) || move;
  const old = moveList(before);
  const current = moveList(after);
  const had = new Set(old.map(key));
  const has = new Set(current.map(key));
  return { learned: current.filter((m) => !had.has(key(m))), forgotten: old.filter((m) => !has.has(key(m))) };
}

// These follow the game. Anything else is only filled in where it's empty.
const growing: DetailKey[] = ["item", "ability", "friendship", ...stats.flatMap((s): DetailKey[] => [`${s} Stat`, `${s} EV`])];
const kept = new Set<string>(["linkedTo", "linkedId", "move1", "move2", "move3", "move4", "extraMoves", ...growing]);

const ivs = (d: Details = {}) => {
  const all = stats.map((s) => d[`${s} IV`]);
  return all.every(Boolean) && all.some((iv) => iv !== "0") ? all.join() : "";
};
const nickname = (m: { name: string; species: string }) => (searchKey(m.name) === searchKey(m.species) ? "" : searchKey(m.name));
const metAt = (d: Details = {}) => (d.met ? searchKey(d.met) + "|" + (d.metLevel ?? "") : "");

export type Matching = {
  // Verified source IDs take precedence over nicknames and family guesses.
  known?: Map<string, string>;
  mayMatch?: (saved: string, member: string) => boolean;
  matched?: (saved: string, member: string, tied?: Member[]) => void;
  partyOnly?: boolean;
  hatched?: Set<string>;
};
function match(members: Member[], saved: Saved[], game: Run, options?: Matching) {
  const pairs = new Map<string, Member>();
  const free = new Set(members);
  const family = (species: string) => searchKey(familyRoot(species, game));
  const differs = (a: string, b: string) => !!a && !!b && a !== b;
  if (options?.known) for (const s of saved) {
    const id = options.known.get(s.id);
    const m = id && members.find((x) => x.id === id);
    if (!m || !free.has(m)) continue;
    pairs.set(s.id, m);
    free.delete(m);
    options.matched?.(s.id, m.id);
  }
  function pass(same: (m: Member, s: Saved) => boolean) {
    for (const s of saved) {
      if (pairs.has(s.id)) continue;
      const candidates = [...free].filter((m) => family(m.species) === family(s.species) && same(m, s) && (options?.mayMatch?.(s.id, m.id) ?? true));
      const m = candidates.find((o) => o.species === s.species) ?? candidates[0];
      if (!m) continue;
      options?.matched?.(s.id, m.id, candidates.length > 1 ? candidates : undefined);
      pairs.set(s.id, m);
      free.delete(m);
    }
  }
  const possible = (m: Member, s: Saved) => !differs(ivs(m.details), ivs(s.details)) && !differs(nickname(m), nickname(s));
  // Several catches can have the same IVs, especially in games with
  // perfect stats. Pair exact nicknames before using the remaining IVs.
  const sameIVs = (m: Member, s: Saved) => !!ivs(m.details) && ivs(m.details) === ivs(s.details);
  pass((m, s) => !!nickname(m) && nickname(m) === nickname(s) && sameIVs(m, s));
  pass(sameIVs);
  pass((m, s) => !!nickname(m) && nickname(m) === nickname(s) && !differs(ivs(m.details), ivs(s.details)));
  pass((m, s) => !!metAt(m.details) && metAt(m.details) === metAt(s.details) && possible(m, s));
  pass((m, s) => m.species === s.species && m.level === s.level && possible(m, s));
  // Last, the only one left of its family on both sides.
  const alone = (list: Iterable<{ species: string }>, species: string) => [...list].filter((x) => family(x.species) === family(species)).length === 1;
  const left = saved.filter((s) => !pairs.has(s.id));
  pass((m, s) => alone(free, m.species) && alone(left, s.species) && possible(m, s) && !differs(metAt(m.details), metAt(s.details)));
  return { pairs, missing: [...free] };
}

export function planUpdate(run: Run, save: Create, options?: Matching): SaveUpdate {
  const { members = [], boxes: savedBoxes = [], journal = [] } = save.copy ?? {};
  const saved = members as Saved[];
  // The fallen from an earlier game were never in this save.
  const past = new Set(run.journal?.filter(isCarriedDeath).map((e) => e.id));
  const { pairs, missing } = match(run.members.filter((m) => !past.has(m.id)), saved, run, options);
  const boxes: NonNullable<UpdateParts["boxes"]> = [];
  const recorded = new Set(options ? run.journal?.flatMap((e) => e.deaths ?? []) : []);
  const buried = (m: Member) => recorded.has(m.id) || (!m.slot && run.boxes.some((b) => b.id === locationOf(m) && isDead(b)));
  const usual = run.boxes.find((b) => !isDead(b) && !isChamps(b))?.id ?? "0";
  // The box here with the same job or name, or a new one.
  function boxFor(id = "0") {
    const name = savedBoxes.find((b) => b.id === id)?.name ?? "Boxed";
    if (name === "Boxed") return usual;
    const fits = name === "Dead" ? isDead : name === "Champs" ? isChamps : (b: { name: string }) => b.name === name;
    const found = run.boxes.find(fits) ?? boxes.find((b) => b.name === name);
    if (found) return found.id;
    boxes.push({ id: crypto.randomUUID(), name });
    return boxes.at(-1)!.id;
  }

  const party = saved.filter((s) => s.slot).sort((a, b) => a.slot - b.slot).filter((s) => !pairs.has(s.id) || !buried(pairs.get(s.id)!)).slice(0, partyLimit(run));
  const slots = new Map(party.map((s, i) => [s.id, i + 1]));
  const current = partyMembers(run.members);
  // Live parties follow switches, but a confirmed death can leave a gap in
  // the editor. Compacting the same lineup would put a second edit over Undo.
  const samePlaces = party.length === current.length && party.every((s, i) => {
    const m = pairs.get(s.id);
    return options?.partyOnly ? m?.id === current[i].id : !!m?.slot;
  });
  const updates: NonNullable<UpdateParts["members"]> = [];
  const changed: SaveUpdate["changed"] = [];
  const excluded: NonNullable<SaveUpdate["excluded"]> = [];
  function allowedDetails(s: Saved, proposed: Details, member?: Member) {
    const { details, issues } = detailIssues(run, s.species, s.level, proposed);
    if (issues.length) {
      // Report only fields arriving in this observation. Older manual data
      // and values already identical to the run are not newly excluded.
      const fields: Details = {};
      for (const key of Object.keys(s.details ?? {}) as DetailKey[]) {
        const value = s.details![key];
        if (value && proposed[key] === value && !details[key] && member?.details?.[key] !== value) fields[key] = value;
      }
      if (Object.keys(fields).length) excluded.push({ member: member?.id ?? s.id, name: member?.name ?? s.name, fields });
    }
    return details;
  }
  const place = (id: string) => [...run.boxes, ...boxes].find((b) => b.id === id)!.name;

  function update(m: Member, s?: Saved) {
    const values: NonNullable<UpdateParts["members"]>[number]["values"] = {};
    const changes: string[] = [];
    let moves: MoveChanges | undefined;
    if (s && !(options && buried(m))) {
      const have = m.details ?? {};
      const got = s.details ?? {};
      if (s.species !== m.species) {
        values.species = s.species;
        changes.push("evolved into " + s.species);
      }
      if (s.level !== m.level) {
        values.level = s.level;
        changes.push(`Lv. ${m.level} → ${s.level}`);
      }
      // A nickname someone gave here stays.
      if (!nickname(m) && nickname(s)) values.name = s.name;
      let next: Details = { ...have };
      if (have.egg && options?.hatched?.has(s.id)) {
        next.egg = "";
        if (m.name === "EGG") values.name = s.name || s.species;
        if (got.met && (!have.met || have.met === "Mystery Zone")) next.met = got.met;
        changes.push("hatched");
      }
      if (moveList(got).length) Object.assign(next, movePatch(have, moveList(got)));
      for (const key of growing) if (got[key] !== undefined) next[key] = got[key];
      if (have.item && !got.item && (got.friendship || got.ability)) next.item = "";
      for (const [key, value] of Object.entries(got) as [DetailKey, string][]) if (!kept.has(key) && !next[key]) next[key] = value;
      const allowed = allowedDetails(s, Object.fromEntries(Object.entries(next).filter(([, v]) => v)), m);
      for (const key of Object.keys(next) as DetailKey[]) {
        const value = allowed[key] ?? "";
        if (value !== (have[key] ?? "") && (value || !next[key])) (values as Details)[key] = value;
      }
      if (moveKeys.some((key) => key in values)) {
        // Compare only edits allowed by the run, including cleared extra moves.
        moves = compareMoves(have, { ...have, ...values });
        if (moves.learned.length) changes.push("new moves");
        else if (moves.forgotten.length) changes.push("forgot moves");
      }
      if ("item" in values) changes.push((values as Details).item ? "holds " + (values as Details).item : "holds nothing");
    }
    const slot = s && slots.get(s.id);
    if (slot) {
      if (!samePlaces && m.slot !== slot) {
        values.slot = slot;
        if (m.slot && options?.partyOnly) changes.push("party slot " + slot);
      }
      if (!m.slot) changes.push("joined the party");
    } else if (!buried(m)) {
      const target = s ? boxFor(s.box) : usual;
      if (m.slot || (s && target !== usual && target !== locationOf(m))) {
        values.slot = target;
        changes.push("moved to " + place(target));
      }
    }
    if (!Object.keys(values).length) return;
    updates.push({ id: m.id, values, base: valuesBase(run, m.id, values) });
    changed.push({ id: m.id, name: values.name ?? m.name, changes: changes.length ? changes : ["details"], ...(moves && { moves }) });
  }
  for (const s of saved) if (pairs.has(s.id)) update(pairs.get(s.id)!, s);
  // The save's party is the party. Anyone else in it here waits in a box.
  for (const m of missing) if (m.slot) update(m);

  const added = saved.filter((s) => !pairs.has(s.id)).map((s): Added => {
    const slot = slots.get(s.id) ?? 0;
    const box = slot ? undefined : boxFor(s.box);
    const details = allowedDetails(s, s.details ?? {});
    return { id: s.id, species: s.species, name: s.name, level: s.level, slot, ...(box && box !== "0" && { box }), ...(Object.keys(details).length && { details }) };
  });

  const journey = journeyFor(run);
  // Alternatives such as Cilan, Chili and Cress award the same badge.
  const stop = (e: Entry) => e.kind === "win" ? journey.groupOf.get(e.step)?.[0] ?? e.step : e.step;
  const done = new Map(guideLog(journey, run.journal ?? []).filter(completes).map((e) => [stop(e), e]));
  const logged = new Set((run.journal ?? []).map((e) => e.id));
  const teams: NonNullable<UpdateParts["teams"]> = [];
  const memberId = (id: string) => pairs.get(id)?.id ?? id;
  const incoming = isGuided(run) ? guideLog(journey, journal) :
    options?.partyOnly ? journal.filter((e) => e.kind === "catch" || e.kind === "miss") : [];
  const entries = incoming.flatMap((e) => {
    if (e.kind === "death") return [];
    // Keep the save's battle order and appearance even if the editor's slots differ.
    const team = e.team?.map((m) => ({ ...m, member: memberId(m.member) }));
    const previous = done.get(stop(e));
    if (previous) {
      if (team && previous.kind === "win" && !previous.team) teams.push({ win: previous.id, team });
      return [];
    }
    const id = e.kind === "catch" ? memberId(e.id) : e.id;
    if (logged.has(id)) return [];
    done.set(stop(e), e);
    return [{ ...e, id, ...(team && { team }) }];
  });
  const trainer = (Object.keys(trainerFields) as TrainerKey[]).flatMap((key) => {
    const value = save.trainer?.[key];
    const now = run.trainer?.[key];
    if (!value || value === now || key === "notes" || (now && key !== "money" && key !== "time")) return [];
    return [{ key, value, base: run.trainerVersions?.[key] ?? "" }];
  });
  const parts: UpdateParts = {
    ...(boxes.length && { boxes }),
    ...(updates.length && { members: updates }),
    ...(added.length && { added }),
    ...(entries.length && { entries }),
    ...(teams.length && { teams }),
    ...(trainer.length && { trainer }),
  };
  return {
    changed,
    ...(excluded.length && { excluded }),
    added: added.map((m) => m.name),
    missing: missing.filter((m) => !options?.partyOnly || m.slot).map((m) => m.name),
    ...(Object.keys(parts).length && { parts }),
  };
}
// The same playthrough, going by the trainer the game made up.
export const sameTrainer = (run: Run, save: Create) =>
  !!run.trainer?.id && run.trainer.id === save.trainer?.id && searchKey(run.trainer.name ?? "") === searchKey(save.trainer.name ?? "");
export const updateChange = (run: Run, parts: UpdateParts): Update => ({ action: "update", id: crypto.randomUUID(), runId: run.id, ...parts });
