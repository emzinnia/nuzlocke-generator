// Soul Link compares two runs. Nothing here writes to either one, so a pair is
// always up to date: undo a death and its prompt goes away on both sides.
import { guideLog, journeyFor } from "./journey.ts";
import { partyLimit } from "./utils/pokemon.ts";
import { bench } from "./bench.ts";
import { carriedOver, caughtArea } from "./areas.ts";
import { isChamps, isDead } from "./box.ts";
import { deathFor, type Member, type Run } from "./run.ts";
import { memberById } from "./positions.ts";
import { maxBoxes } from "./save.ts";
import { rosterGen } from "./games.ts";
import { soulRules } from "./rulesets.ts";
import { typesIn } from "./hacks.ts";

// "<run>/<Pokémon>" in the linkedId detail points at one Pokémon in another run.
export const linkTo = (run: Run, member: Member) => run.id + "/" + member.id;

export function fallen(run: Run, member: Member) {
  return !member.slot && run.boxes.some((b) => b.id === (member.box ?? "0") && isDead(b));
}
export function areaOf(run: Run, member: Member) {
  return caughtArea(run, member, run.journal?.find((e) => e.kind === "catch" && e.id === member.id)) ?? "";
}

// Who is linked to whom, by ID, from one run's side. Either player can set a
// link and both see it. Your own choice wins if they differ. Beyond that, the
// first catch from an area links to the partner's first catch there by itself.
const cache = new WeakMap<Run, WeakMap<Run, Map<string, string>>>();
function pairing(run: Run, other: Run) {
  let known = cache.get(run);
  if (!known) cache.set(run, (known = new WeakMap()));
  let map = known.get(other);
  if (map) return map;
  known.set(other, (map = new Map()));
  const theirs = chosen(other, run);
  for (const [id, partner] of chosen(run, other)) map.set(id, partner);
  for (const [partner, id] of theirs) if (!map.has(id)) map.set(id, partner);
  const taken = new Set([...map.values(), ...theirs.keys()]);
  const areas = firstCatches(other);
  for (const [area, member] of firstCatches(run)) {
    const partner = areas.get(area);
    if (!partner || map.has(member.id) || taken.has(partner.id)) continue;
    if (untouched(member) && untouched(partner)) map.set(member.id, partner.id);
  }
  return map;
}
// Links a player set on their own Pokémon, to ones that still exist.
function chosen(run: Run, other: Run) {
  const links = new Map<string, string>();
  for (const m of run.members) {
    const [runId, id] = m.details?.linkedId?.split("/") ?? [];
    if (runId === other.id && memberById(other, id)) links.set(m.id, id);
  }
  return links;
}
// Setting or clearing "Linked to" even once leaves the choice to the players.
const untouched = (m: Member) =>
  !m.versions.linkedTo && !m.details?.linkedTo && !m.details?.linkedId;
function firstCatches(run: Run) {
  const steps = new Map(
    run.journal?.flatMap((e) => (e.kind === "catch" ? [[e.id, e] as const] : [])),
  );
  // Champs and the fallen brought along were caught in an earlier game.
  const carried = carriedOver(run);
  const areas = new Map<string, Member>();
  for (const m of run.members) {
    const area = caughtArea(run, m, steps.get(m.id));
    if (area && !areas.has(area) && !carried(m)) areas.set(area, m);
  }
  return areas;
}
export function partnerOf(run: Run, member: Member, other?: Run): Member | undefined {
  const id = other && pairing(run, other).get(member.id);
  return id ? memberById(other, id) : undefined;
}
export type Pair = { member: Member; partner: Member };
export function pairs(run: Run, other?: Run): Pair[] {
  if (!other) return [];
  return run.members.flatMap((member) => {
    const partner = partnerOf(run, member, other);
    return partner ? [{ member, partner }] : [];
  });
}
// Living Pokémon whose partner has died.
export function losses(run: Run, other?: Run) {
  if (!other || run.deleted) return [];
  return pairs(run, other)
    .filter(({ member, partner }) => fallen(other, partner) && !fallen(run, member))
    .map((pair) => ({ ...pair, step: deathStep(other, pair.partner) }));
}
function deathStep(run: Run, member: Member) {
  const entry = deathFor(run, member.id);
  return entry && entry.kind !== "death" ? entry.opponent || entry.step : undefined;
}
// Who this Pokémon could link to: same area first, then anyone still unlinked.
export function candidates(run: Run, member: Member, other?: Run) {
  if (!other) return [];
  const area = areaOf(run, member);
  const taken = new Set(
    pairs(run, other).filter((p) => p.member.id !== member.id).map((p) => p.partner.id),
  );
  return other.members
    .map((partner) => ({
      partner,
      area: !!area && areaOf(other, partner) === area ? area : undefined,
      taken: taken.has(partner.id),
    }))
    .sort((a, b) => Number(a.taken) - Number(b.taken) || Number(!!b.area) - Number(!!a.area));
}
// Partners keep their current nickname wherever the link is shown.
export function withPartnerNames(run: Run, other?: Run): Run {
  const names = new Map(pairs(run, other).map((p) => [p.member.id, p.partner.name]));
  if (![...names].some(([id, name]) => memberById(run, id)?.details?.linkedTo !== name)) return run;
  return {
    ...run,
    members: run.members.map((m) =>
      names.has(m.id) ? { ...m, details: { ...m.details, linkedTo: names.get(m.id) } } : m,
    ),
  };
}
// The party of the other run, in the same columns as the partners in this one.
export function partyBeside(run: Run, other: Run) {
  const columns: (Member | undefined)[] = Array(Math.max(partyLimit(run), partyLimit(other))).fill(undefined);
  const placed = new Set<string>();
  for (const m of run.members) {
    const partner = m.slot ? partnerOf(run, m, other) : undefined;
    // A partner who died stays in place until the loss is matched.
    if (!partner || placed.has(partner.id) || !(partner.slot || fallen(other, partner))) continue;
    columns[m.slot - 1] = partner;
    placed.add(partner.id);
  }
  const rest = other.members
    .filter((m) => m.slot && !placed.has(m.id))
    .sort((a, b) => a.slot - b.slot);
  for (const m of rest) {
    const open = columns.indexOf(undefined);
    if (open < 0) columns.push(m);
    else columns[open] = m;
  }
  return columns;
}
// Both teams as rows for an image, each pair side by side.
type Row = { mine?: Member; theirs?: Member; linked: boolean };

export function duoRows(run: Run, other: Run): Row[] {
  const seen = (m?: Member) => (m && !m.details?.hidden ? m : undefined);
  const [...columns] = partyBeside(run, other);
  // Beside a full party, someone still alive takes the place of a loss.
  for (const extra of columns.splice(Math.max(partyLimit(run), partyLimit(other)))) {
    const lost = columns.findIndex((m) => m && fallen(other, m));
    if (lost >= 0) columns[lost] = extra;
  }
  return columns
    .map((beside, i) => {
      const mine = seen(run.members.find((m) => m.slot === i + 1));
      const theirs = seen(beside);
      const linked = !!mine && !!theirs && partnerOf(run, mine, other)?.id === theirs.id;
      return { mine, theirs, linked };
    })
    .filter((row) => row.mine || row.theirs);
}
// The dead of both runs, with lost pairs in the same position on each side.
export function duoFallen(run: Run, other: Run, shown: Set<string>) {
  const mine = bench(run).fallen;
  const theirs = bench(other).fallen.filter((m) => !shown.has(m.id));
  const partners = new Map(mine.map((m) => [m.id, partnerOf(run, m, other)?.id]));
  const paired = mine.filter((m) => theirs.some((t) => t.id === partners.get(m.id)));
  const facing = paired.map((m) => theirs.find((t) => t.id === partners.get(m.id))!);
  return [
    [...paired, ...mine.filter((m) => !paired.includes(m))],
    [...facing, ...theirs.filter((m) => !facing.includes(m))],
  ];
}
// Black faces White. Otherwise your own team comes first.
export const duoSwapped = (run: Run, other: Run) =>
  !run.customGame && !other.customGame && run.game.startsWith("white") && other.game.startsWith("black");
// Whether a matched loss can be moved out: it needs a Dead box, or room for one.
export const canBury = (run: Run) => run.boxes.some(isDead) || run.boxes.length < maxBoxes;

const stored = (run: Run, m: Member) =>
  !m.slot && run.boxes.some((b) => b.id === (m.box ?? "0") && !isDead(b) && !isChamps(b));
export function primaryType(run: Run, m: Member) {
  return m.details?.type1 || typesIn(run.game, m.species, rosterGen(run), m.details?.form)[0];
}
// Areas where this player lost their encounter and has no other catch.
function missedAreas(run: Run) {
  const areas = firstCatches(run);
  return new Set(
    guideLog(journeyFor(run.game), run.journal ?? []).flatMap((e) => (e.kind === "miss" && !areas.has(e.step) ? [e.step] : [])),
  );
}

// What the linked rules ask of this player right now, worked out from both runs.
export type Prompt = { id: string } & (
  | { kind: "loss"; member: Member; partner: Member; step?: string }
  | { kind: "missed"; member: Member; step: string }
  | { kind: "box" | "party"; member: Member; partner: Member }
  | { kind: "types"; type: string; members: Member[]; partners: Member[] }
);
export function prompts(run: Run, other?: Run): Prompt[] {
  if (!other || run.deleted) return [];
  const rules = soulRules(run.rules);
  const list: Prompt[] = [];
  if (rules.losses)
    for (const loss of losses(run, other))
      list.push({ id: `loss:${loss.member.id}:${loss.partner.id}`, kind: "loss", ...loss });
  const links = pairs(run, other);
  if (rules.missed) {
    const linked = new Set(links.map((p) => p.member.id));
    const catches = firstCatches(run);
    for (const step of missedAreas(other)) {
      const member = catches.get(step);
      if (member?.slot && !linked.has(member.id))
        list.push({ id: `missed:${member.id}:${step}`, kind: "missed", member, step });
    }
  }
  if (rules.together)
    for (const { member, partner } of links) {
      const kind =
        member.slot && stored(other, partner)
          ? "box"
          : partner.slot && stored(run, member)
            ? "party"
            : undefined;
      if (kind) list.push({ id: `${kind}:${member.id}:${partner.id}`, kind, member, partner });
    }
  if (rules.types) list.push(...sharedTypes(run, other, links));
  return list;
}
// Primary types used more than once across both parties, or within a living pair.
function sharedTypes(run: Run, other: Run, links: Pair[]) {
  const types = new Map<string, { mine: Set<Member>; theirs: Set<Member> }>();
  const add = (side: "mine" | "theirs", owner: Run, m: Member) => {
    const type = primaryType(owner, m);
    if (!type) return;
    if (!types.has(type)) types.set(type, { mine: new Set(), theirs: new Set() });
    types.get(type)![side].add(m);
  };
  for (const m of run.members) if (m.slot) add("mine", run, m);
  for (const m of other.members) if (m.slot) add("theirs", other, m);
  for (const { member, partner } of links) {
    if (fallen(run, member) || fallen(other, partner)) continue;
    const type = primaryType(run, member);
    if (!type || type !== primaryType(other, partner)) continue;
    add("mine", run, member);
    add("theirs", other, partner);
  }
  return [...types].flatMap(([type, { mine, theirs }]) => {
    if (mine.size + theirs.size < 2) return [];
    const [members, partners] = [[...mine], [...theirs]];
    const ids = [...members, ...partners].map((m) => m.id).sort().join(",");
    return [{ id: `types:${type}:${ids}`, kind: "types" as const, type, members, partners }];
  });
}
// The same prompts for the API, with IDs in place of whole Pokémon.
export function describePrompts(run: Run, other?: Run) {
  const id = (m: Member) => m.id;
  return prompts(run, other).map((p) =>
    p.kind === "types"
      ? { ...p, members: p.members.map(id), partners: p.partners.map(id) }
      : { ...p, member: p.member.id, ...("partner" in p && { partner: p.partner.id }) },
  );
}
// What an area holds for this player before they catch anything there.
export function areaNote(run: Run, other: Run, step: string) {
  const rules = soulRules(run.rules);
  const partner = firstCatches(other).get(step);
  if (partner) {
    if (!untouched(partner) || pairs(run, other).some((p) => p.partner.id === partner.id)) return;
    return { partner, avoid: rules.types ? primaryType(other, partner) : undefined };
  }
  return rules.missed && missedAreas(other).has(step) ? { missed: true as const } : undefined;
}

// What the API reports about a link.
export function describePairs(run: Run, other?: Run) {
  const lost = new Set(losses(run, other).map((p) => p.member.id));
  return pairs(run, other).map(({ member, partner }) => ({
    member: member.id,
    partner: partner.id,
    status: lost.has(member.id)
      ? "match-loss"
      : fallen(run, member)
        ? fallen(other!, partner)
          ? "lost"
          : "partner-to-match"
        : "alive",
  }));
}
