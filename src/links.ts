// Soul Link compares two runs. Nothing here writes to either one, so a pair is
// always up to date: undo a death and its prompt goes away on both sides.
import { bench } from "./bench.ts";
import { isDead } from "./box.ts";
import { deathFor, type Member, type Run } from "./run.ts";
import { memberById } from "./positions.ts";
import { maxBoxes } from "./save.ts";

// "<run>/<Pokémon>" in the linkedId detail points at one Pokémon in another run.
export const linkTo = (run: Run, member: Member) => run.id + "/" + member.id;

export function fallen(run: Run, member: Member) {
  return !member.slot && run.boxes.some((b) => b.id === (member.box ?? "0") && isDead(b));
}
export function areaOf(run: Run, member: Member) {
  return (
    member.details?.met ||
    run.journal?.find((e) => e.kind === "catch" && e.id === member.id)?.step ||
    ""
  );
}

// Either player can set a link and both see it. Your own choice wins if they differ.
export function partnerOf(run: Run, member: Member, other?: Run): Member | undefined {
  if (!other) return;
  const [runId, id] = member.details?.linkedId?.split("/") ?? [];
  const chosen = runId === other.id ? memberById(other, id) : undefined;
  if (chosen) return chosen;
  const mine = linkTo(run, member);
  return other.members.find((m) => m.details?.linkedId === mine);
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
  const columns: (Member | undefined)[] = Array(6).fill(undefined);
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
  for (const extra of columns.splice(6)) {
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
