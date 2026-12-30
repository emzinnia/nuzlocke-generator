import { checkpointsFor } from "./checkpoints.ts";
import { games } from "./games.ts";
import { awardAt, awardName, isCarriedDeath, isGuided, journalPlace, journeyFor, type Entry } from "./journey.ts";
import type { Run } from "./run.ts";
import { memberLabel, partyMembers } from "./utils/pokemon.ts";

// An entry in words, one fact per line.
export function summary(e: Entry, run: Run) {
  if (e.kind === "catch")
    return e.species + " · Lv. " + e.level + (e.step === "Starter" ? "" : " · " + e.method);
  if (e.kind === "miss") return "Missed encounter";
  if (e.kind === "skip") return "Skipped";
  if (e.kind === "note") return e.note!;
  const badge = e.kind === "win" && !e.opponent && awardAt(journeyFor(run.game), e.step);
  const fallen = e.deaths
    ?.map((id) => {
      const name = run.members.find((m) => m.id === id)?.name;
      const cause = e.causes?.[id];
      return "Died · " + name + (cause ? " — " + cause : "");
    })
    .join("\n");
  if (e.kind === "death") return fallen!;
  return [
    (e.wipe ? "Wipe" : e.kind === "win" ? "Won" : "Lost") + (e.opponent ? " · " + e.opponent : ""),
    badge && awardName(badge),
    fallen,
    e.note,
  ]
    .filter(Boolean)
    .join("\n");
}

// Markdown treats these as formatting when they come from a player's own text.
const plain = (text: string) => text.replace(/[\\`*_[\]<>#|]/g, "\\$&");
// The whole run as Markdown, oldest first, to paste into a post or keep as a file.
export function journalText(run: Run) {
  const log = (run.journal ?? []).filter((e) => !isCarriedDeath(e));
  const title = plain(run.title || "Nuzlocke");
  const facts = [run.customGame?.name ?? games[run.game].name];
  if (isGuided(run)) {
    const earned = checkpointsFor(run).filter((c) => c.badge && c.earned).length;
    facts.push(earned + (earned === 1 ? " badge" : " badges"));
  }
  const died = new Set(log.flatMap((e) => e.deaths ?? [])).size;
  if (died) facts.push(died + (died === 1 ? " death" : " deaths"));
  const lines = ["# " + title, "", facts.map(plain).join(" · ")];
  let place: string | undefined;
  for (const e of log) {
    const heading = journalPlace(run.game, e) ?? "Battle";
    if (heading !== place) lines.push("", "## " + plain((place = heading)), "");
    const caught = e.kind === "catch" ? run.members.find((m) => m.id === e.id) : undefined;
    const name = caught && caught.name !== e.species && caught.name ? " · “" + caught.name + "”" : "";
    lines.push("- " + plain(((e.kind === "catch" ? "Caught " : "") + summary(e, run) + name).replaceAll("\n", " · ")));
  }
  const party = partyMembers(run.members);
  if (party.length) lines.push("", "## Party", "", ...party.map((m) => "- " + plain(memberLabel(m))));
  return lines.join("\n") + "\n";
}
