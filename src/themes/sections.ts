import { awardIcon } from "../red/icons.ts";
import { awardName, isGuided, journeyFor, progress } from "../journey.ts";
import { activeRules, record } from "../record.ts";
import type { Run } from "../run.ts";
import { trainerPortrait } from "../trainer-portraits.ts";
import type { Section } from "./theme.ts";
import { xml } from "./xml.ts";

type Embed = (url: string) => Promise<string>;

async function trainer(run: Run, embed: Embed) {
  const t = run.trainer ?? {};
  // Only bundled portraits. An image on the web would tell its host who's looking.
  const local = trainerPortrait(t.image ?? "");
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

async function badges(run: Run, embed: Embed) {
  if (!isGuided(run)) return "";
  const { awards } = progress(journeyFor(run.game), run.journal ?? []);
  const marks = await Promise.all(
    awards.map(async ({ badge, earned }) => {
      const name = xml(awardName(badge));
      const src = await embed(awardIcon(run.game, badge));
      return `<img class="badge${earned ? "" : " unearned"}" data-badge="${name}" alt="${name}" src="${src}"/>`;
    }),
  );
  const content = marks.join("");
  return content && `<div class="badges">${content}</div>`;
}

function rules(run: Run) {
  const list = activeRules(run);
  return list.length
    ? `<div class="rules"><div class="rules-title">Rules</div><ul>${list.map((text) => `<li>${xml(text)}</li>`).join("")}</ul></div>`
    : "";
}
const numbers = (run: Run) =>
  `<div class="record">${record(run).map(([label, n]) => `<div><b>${xml(String(n))}</b> <span>${xml(label)}</span></div>`).join("")}</div>`;

// Trainer and badges share a line above the team. Record and rules go below it.
export async function sectionMarkup(run: Run, chosen: readonly Section[], embed: Embed) {
  const has = (name: Section) => chosen.includes(name);
  const about = (has("trainer") ? await trainer(run, embed) : "") + (has("badges") ? await badges(run, embed) : "");
  return {
    above: about && `<div class="about">${about}</div>`,
    below: (has("record") ? numbers(run) : "") + (has("rules") ? rules(run) : ""),
  };
}
