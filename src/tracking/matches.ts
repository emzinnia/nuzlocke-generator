import { ApiError } from "../api-input.ts";
import { evolutionLine } from "../evolutions.ts";
import { isCarriedDeath } from "../journey.ts";
import type { Create } from "../library.ts";
import type { Run } from "../run.ts";
import { searchKey } from "../utils/pokemon.ts";
import type { Links, Signal } from "./review.ts";

export type Choices = Record<number, string>;
type Rows = NonNullable<Create["copy"]>["members"];

export function matchChoices(input: unknown): Choices {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new ApiError("Supply a map of reading rows to Pokémon.", 422);
  const pairs = Object.entries(input);
  if (pairs.length > 64 || pairs.some(([row, value]) => !/^[1-9]\d{0,3}$/.test(row) || typeof value !== "string" || !value))
    throw new ApiError("Choose up to 64 matches by row number. Use a Pokémon ID or new.", 422);
  return Object.fromEntries(pairs);
}

// A row number is meaningful only inside this reading. Only a unique game
// key can carry the decision into another reading, and only after approval.
export function matchPlan(run: Run, rows: Rows, signals: Signal[], links: Links, choices: Choices) {
  const counts = new Map<string, number>();
  for (const { key } of signals) if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  const keys = new Map<string, string>();
  for (const { id, key } of signals) if (key && counts.get(key) === 1) keys.set(id, key);

  const past = new Set(run.journal?.filter(isCarriedDeath).map((e) => e.id));
  const bySpecies = new Map<string, string[]>();
  for (const m of run.members) {
    if (past.has(m.id)) continue;
    const tag = searchKey(m.species) || m.species;
    const ids = bySpecies.get(tag) ?? [];
    ids.push(m.id);
    bySpecies.set(tag, ids);
  }
  const options = new Map<string, string[]>();
  function allowed(species: string) {
    let ids = options.get(species);
    if (!ids) {
      const line = new Set([...evolutionLine(species, run)].map((s) => searchKey(s) || s));
      ids = [...line].flatMap((s) => bySpecies.get(s) ?? []);
      options.set(species, ids);
    }
    return ids;
  }

  const known = new Map<string, string>();
  const separate = new Set<string>();
  const picked = new Set<string>();
  const next = new Map(links);
  for (const [number, id] of Object.entries(choices)) {
    const row = rows[Number(number) - 1];
    if (!row) throw new ApiError("Choose a row in the current reading.", 422);
    const key = keys.get(row.id!);
    if (key) next.delete(key);
    if (id === "new") { separate.add(row.id!); continue; }
    if (picked.has(id)) throw new ApiError("Two rows can’t update the same Pokémon.", 422);
    if (!allowed(row.species!).includes(id))
      throw new ApiError("Choose the same species or an earlier stage of this evolution.", 422);
    picked.add(id);
    known.set(row.id!, id);
  }
  // Reassigning a key must release both the old target and the old key.
  // Otherwise a later frame could restore the discarded match or claim it twice.
  for (const [key, id] of next) if (picked.has(id)) next.delete(key);
  const reserved = new Set(next.values());
  const current = new Set(run.members.map((m) => m.id));
  for (const [id, key] of keys) {
    const member = next.get(key);
    if (member && current.has(member)) known.set(id, member);
  }
  const mayMatch = (saved: string, member: string) =>
    !separate.has(saved) && (!keys.has(saved) || !reserved.has(member));

  function describe(matches: Map<string, string>, ambiguous: Set<string>, warnings: Set<string>) {
    const used = new Set(matches.values());
    const byId = new Map(signals.map((s) => [s.id, s]));
    const identities = rows.flatMap((row, i) => {
      const { id, level, slot, name } = row;
      const species = row.species!;
      const signal = byId.get(id!)!;
      const member = matches.get(id!);
      const choice = choices[i + 1];
      const ids = allowed(species);
      if (!ids.length && !member && !choice) return [];
      const possible = !choice && !member && ids.some((m) => !used.has(m) && mayMatch(id!, m));
      const unusual = !!member && !ids.includes(member);
      if (possible) warnings.add("A new Pokémon might already be in this run. Check the matches before adding it.");
      if (unusual) warnings.add("A species changed outside its evolution line. Check the match or add a new Pokémon.");
      return [{
        row: i + 1, name, species, level, slot, ...(signal.box && { box: signal.box }),
        ...(signal.reason && { reason: signal.reason }), ...(row.details?.met && { area: row.details.met }),
        ...(member && { member }), ...(choice && { choice }),
        check: possible || unusual || !!member && ambiguous.has(member),
      }];
    });
    return { identities, matchOptions: Object.fromEntries([...options].filter(([, ids]) => ids.length)) };
  }
  return { known, next, mayMatch, keys, describe };
}
