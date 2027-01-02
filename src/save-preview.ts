import { prepareIcon } from "./bench-icons.ts";
import type { Checkpoint } from "./checkpoints.ts";
import { typesFor } from "./custom-types.ts";
import { games } from "./games.ts";
import { mascots } from "./mascots.ts";
import { awardIcon, checkpointIcon, spriteSource } from "./red/icons.ts";
import type { Member, Run } from "./run.ts";
import { type saveParty, saveSummary } from "./save-summary.ts";
import { memberLabel } from "./utils/pokemon.ts";
import "./save-preview.css";

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = "") {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

export type PreviewMember = Pick<Member, "name" | "species" | "level" | "details">;
export function previewIcon(member: PreviewMember, label = true) {
  const image = new Image();
  image.alt = label ? memberLabel(member) : "";
  if (label) image.dataset.tooltip = image.alt;
  // Reserve the space and show only the finished crop. The originals have wide margins.
  const source = spriteSource(member.species, member.details);
  void prepareIcon(source, false, 1).then(({ src }) => { image.src = src; });
  return image;
}

function awards(run: Run, marks: Checkpoint[]) {
  const group = element("div", "save-awards");
  if (!marks.length) return group;
  const earned = marks.filter((c) => c.earned).length;
  const icons = element("div", "save-badges");
  for (const { badge, name, earned, icon } of marks) {
    const image = new Image();
    image.src = badge ? awardIcon(run.game, badge) : checkpointIcon(icon, run.trainer);
    image.alt = image.dataset.tooltip = name + (earned ? "" : " · Not earned");
    image.classList.toggle("unearned", !earned);
    icons.append(image);
  }
  group.append(icons, element("span", "save-progress", earned + " / " + marks.length));
  return group;
}

export const totals = (party: number, boxed: number) => `${party} in party · ${boxed} in boxes`;

export function partyPreview(party: ReturnType<typeof saveParty>, colors: Record<string, string>) {
  const line = element("ol", "save-party");
  line.ariaLabel = "Party in the save";
  for (const member of party) {
    const { name, level, species } = member;
    const tile = element("li", "save-slot");
    const [type] = member.types;
    tile.style.setProperty("--type", colors[type] ?? "#888888");
    tile.dataset.tooltip = memberLabel(member);
    const image = previewIcon(member, false);
    image.alt = name === species ? "" : species;
    tile.append(image, element("strong", "save-nickname", name), element("span", "save-level", "Lv. " + level));
    line.append(tile);
  }
  return line;
}

// The preview always describes the file, even when the open run is a different game.
export function savePreview(run: Run, compact = false, badgesRead = true, boxesRead = true) {
  const { gameName, party, boxed, trainer, checkpoints } = saveSummary(run);
  const colors = typesFor(run);
  const card = element("div", "save-preview");
  const heading = element("div", "save-overview");
  const { color, sprite: mascot } = games[run.game];
  const emblem = element("div", "save-emblem");
  emblem.style.setProperty("--game", color);
  const art = new Image();
  art.src = mascots[mascot];
  art.alt = "";
  emblem.append(art);
  const facts = element("div", "save-facts");
  const name = element("strong", "save-trainer", trainer.name || gameName);
  if (trainer.name) name.append(element("span", "save-game", gameName));
  const stats = element("div", "save-stats");
  stats.append(element("span", "save-totals", boxesRead ? totals(party.length, boxed) : party.length + " in party · PC not read"));
  if (trainer.time) stats.append(element("span", "save-time", trainer.time + " played"));
  facts.append(name, stats);
  heading.append(emblem, facts, badgesRead ? awards(run, checkpoints) : element("span", "save-progress", "Badge progress unknown"));
  card.append(heading);
  card.classList.toggle("compact", compact);
  if (party.length) card.append(partyPreview(party, colors));
  return card;
}
