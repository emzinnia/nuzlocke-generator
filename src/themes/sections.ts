import { groupName, lostMembers, storedBoxes } from "../bench.ts";
import { benchIcons, type BenchIcon } from "../bench-icons.ts";
import { checkpointsFor } from "../checkpoints.ts";
import { awardIcon, checkpointIcon } from "../red/icons.ts";
import { activeRules, record } from "../record.ts";
import type { Member, Run } from "../run.ts";
import { trainerPortrait } from "../trainer-portraits.ts";
import type { Section, Theme } from "./theme.ts";
import type { EmeraldArt } from "./portrait.ts";
import { xml } from "./xml.ts";

type Embed = (url: string) => Promise<string>;

export async function trainer(run: Run, embed: Embed, emerald?: EmeraldArt) {
  const t = run.trainer ?? {};
  // Only bundled portraits. An image on the web would tell its host who's looking.
  const local = emerald?.trainer(t.image ?? "") ?? trainerPortrait(t.image ?? "");
  const src = local && (await embed(local));
  const facts = [
    ["ID", t.id],
    ["Time", t.time],
    ["Total", t.totalTime],
    ["Money", t.money],
  ].filter(([, value]) => value);
  const name = t.name || t.title;
  if (!src && !name && !facts.length) return "";
  return `<div class="trainer">${src ? `<img class="trainer-portrait" alt="" src="${src}"/>` : ""}<div>
    ${name ? `<div class="trainer-name">${xml(name)}${t.name && t.title ? ` <span class="trainer-title">${xml(t.title)}</span>` : ""}</div>` : ""}
    ${facts.length ? `<div class="trainer-facts">${facts.map(([label, value]) => `<div><span>${label}</span> ${xml(value!)}</div>`).join("")}</div>` : ""}</div></div>`;
}

export async function badges(run: Run, embed: Embed, emerald?: EmeraldArt) {
  const marks = await Promise.all(
    checkpointsFor(run).map(async ({ badge, earned, icon, name: label }) => {
      const name = xml(label);
      const src = await embed(badge ? emerald?.badge(badge) ?? awardIcon(run.game, badge) : checkpointIcon(icon, run.trainer));
      return `<img class="badge${earned ? "" : " unearned"}" data-badge="${name}" alt="${name}" src="${src}"/>`;
    }),
  );
  const content = marks.join("");
  return content && `<div class="badges">${content}</div>`;
}

export function rules(run: Run) {
  const list = activeRules(run);
  return list.length
    ? `<div class="rules"><div class="rules-title">Rules</div><ul>${list.map((text) => `<li>${xml(text)}</li>`).join("")}</ul></div>`
    : "";
}
const numbers = (run: Run) =>
  `<div class="record">${record(run).map(([label, n]) => `<div><b>${xml(String(n))}</b> <span>${xml(label)}</span></div>`).join("")}</div>`;

async function boxes(run: Run, emerald?: EmeraldArt) {
  const all = storedBoxes(run);
  const icons = await benchIcons(all.flatMap((b) => b.members), false, 68, emerald?.boxSprite);
  const list = all.map(({ name, members }) => {
    const mine = icons.splice(0, members.length);
    return `<div class="box" data-box="${xml(name)}"><div class="section-title">${xml(name)} <span>${members.length}</span></div><div class="stored">${mine.map((icon) => stored(icon, `<span>Lv. ${icon.member.level}</span>`)).join("")}</div></div>`;
  });
  return list.length ? `<div class="boxes">${list.join("")}</div>` : "";
}
async function fallen(run: Run, emerald?: EmeraldArt) {
  const lost = lostMembers(run);
  if (!lost.length) return "";
  const icons = await benchIcons(lost.map((l) => l.member), true, 68, emerald?.boxSprite);
  const rows = lost.map(({ step, cause }, i) =>
    stored(icons[i], [`Lv. ${icons[i].member.level}`, step, cause].filter(Boolean).map((text) => `<span>${xml(text!)}</span>`).join("")),
  );
  return `<div class="fallen"><div class="section-title">${xml(groupName(run, "fallen"))} <span>${lost.length}</span></div><div class="stored">${rows.join("")}</div></div>`;
}
export function storedAttributes(member: Member) {
  const gender = member.details?.gender;
  return `data-member="${xml(member.id)}" data-species="${xml(member.species)}"` +
    (gender ? ` data-gender="${xml(gender)}"` : "");
}

const stored = ({ member, src, width, height }: BenchIcon, facts: string) =>
  `<div class="stored-pokemon" ${storedAttributes(member)}><i><img class="bench-sprite" alt="" src="${xml(src)}" style="width:${width}px;height:${height}px"/></i><div><b>${xml(member.name || member.species)}</b>${facts}</div></div>`;

// Trainer and badges share a line above the team, or a column beside it. The rest goes below,
// except rules, which can go above the team or with the trainer.
export async function sectionMarkup(run: Run, t: Theme, embed: Embed, emerald?: EmeraldArt) {
  const chosen = t.sections ?? [];
  const has = (name: Section) => chosen.includes(name);
  const list = has("rules") ? rules(run) : "";
  const about = (has("trainer") ? await trainer(run, embed, emerald) : "") + (has("badges") ? await badges(run, embed, emerald) : "") + (t.rules === "Trainer" ? list : "");
  return {
    about: about && `<div class="about">${about}</div>`,
    above: t.rules === "Above" ? list : "",
    below: (has("boxes") ? await boxes(run, emerald) : "") + (has("fallen") ? await fallen(run, emerald) : "") + (has("record") ? numbers(run) : "") + (t.rules === "Trainer" || t.rules === "Above" ? "" : list),
  };
}
