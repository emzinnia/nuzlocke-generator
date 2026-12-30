import { checkpointsFor } from "./checkpoints.ts";
import { runReport } from "./report/history.ts";
import type { Run } from "./run.ts";
import type { StreamConfig } from "./stream.ts";
import { xml } from "./themes/xml.ts";

export type Score = {
  cells: { label: string; value: string; wide: boolean }[];
  // Event identities stay with the producer. They never enter the picture.
  events: { key: string; text: string }[];
};
export type StreamFrame = { image: string; events: Score["events"] };

export function streamScore(run: Run, config: StreamConfig, sample = false): Score {
  const score: Score = { cells: [], events: [] };
  const { badges, cap, deaths, catches, memorial, names, alerts } = config;
  if (!(badges || cap || deaths || catches || memorial)) return score;
  const add = (label: string, value: string | number, wide = false) =>
    score.cells.push({ label, value: String(value), wide });
  if (sample) {
    if (badges) add("Badges", "3/8");
    if (cap) add("Level cap", 29);
    if (deaths) add("Deaths", 1);
    if (catches) add("Last catch", "Zubat", true);
    if (memorial) add("Last loss", "Caterpie", true);
    return score;
  }
  const report = runReport(run);
  const who = (m: { name: string; species: string }) => (names && m.name) || m.species;
  const custom = !report.badges.total && report.checkpoints.length > 0;
  if (badges && custom)
    add("Milestones", report.checkpoints.filter((c) => c.earned).length + "/" + report.checkpoints.length);
  else if (badges) add("Badges", report.badges.total ? report.badges.earned + "/" + report.badges.total : "—");
  if (cap) add("Level cap", report.next.cap ?? "—");
  if (deaths) add("Deaths", report.deaths);
  if (alerts && deaths)
    for (const b of report.fights.battles)
      if (b.result === "wipe") score.events.push({ key: "wipe/" + b.id, text: "Team wipe" });
  if (alerts && (memorial || deaths))
    for (const m of report.memorial) {
      if (!deaths && !m.recorded) continue;
      score.events.push({ key: "loss/" + m.member, text: memorial && m.recorded ? "Farewell, " + who(m) : "Pokémon lost" });
    }
  if (alerts && badges)
    for (const b of checkpointsFor(run)) {
      if (b.badge && b.earned) score.events.push({ key: "badge/" + b.badge, text: b.name + " earned" });
      if (custom && b.custom && b.earned) score.events.push({ key: "checkpoint/" + b.name, text: "Checkpoint reached" });
    }
  if (catches) {
    const visible = new Map(run.members.filter((m) => !m.details?.hidden).map((m) => [m.id, m]));
    let last = "";
    for (const e of run.journal ?? []) {
      const m = visible.get(e.id);
      if (m && e.kind === "catch" && e.step !== "Starter") {
        last = (names && m.name) || e.species || m.species;
        if (alerts) score.events.push({ key: "catch/" + e.id, text: "Caught " + last });
      }
    }
    add("Last catch", last || "—", true);
  }
  if (memorial) {
    const last = report.memorial.find((m) => m.recorded);
    add("Last loss", last ? who(last) : "—", true);
  }
  return score;
}

// The three original OBS canvases keep their exact dimensions. Portrait
// overlays stack the two longer fields underneath the numeric counters.
export function scoreStrip(score: Score, { layout, theme: t, alerts }: StreamConfig) {
  const side = layout === "side", big = layout === "break";
  const sets = [score.cells.filter((c) => !c.wide), score.cells.filter((c) => c.wide)].filter((g) => g.length);
  const height = side ? sets.length * 78 : big ? 114 : 64;
  const cells = sets.map((group) =>
    '<div class="' + (group[0].wide ? "recent" : "counts") + '">' +
    group.map((c) => '<div><b>' + xml(c.label) + '</b><strong>' + xml(c.value) + '</strong></div>').join("") + '</div>',
  ).join("");
  const css = `
      .score { grid-column:1/-1; grid-row:-2/-1; position:relative; display:flex; flex-direction:${side ? "column" : "row"};
        overflow:hidden; background:${t.card}; border-radius:${t.radius}px; text-shadow:none;
        border-left:8px solid ${t.accent}; font-size:${big ? 42 : side ? 33 : 32}px; font-variant-numeric:tabular-nums }
      .score>div { display:flex; flex:1; align-items:center; justify-content:space-evenly }
      .score>.recent { flex:${side ? 1 : Math.max(1, score.cells.filter((c) => c.wide).length * 0.68)} }
      .score>div>div { display:flex; align-items:center; justify-content:center; gap:0.45em; padding:0 0.46em; flex:1 }
      .score>div>div+div { border-left:2px solid ${t.ink}26 }
      .score b { font-size:0.57em; opacity:0.82; white-space:nowrap; letter-spacing:0.055em; text-transform:uppercase }
      ${side ? ".score>div>div { flex-direction:column; gap:0 } .score strong { max-width:100% }" : ""}
      .score>.headline { position:absolute; inset:0; background:${t.card}; padding:0 0.6em; font-size:1.15em }
    `;
  return { height, css, html: '<div class="score">' + cells + (alerts ? "<!--news-->" : "") + "</div>" };
}

export function banner(image: string, text: string) {
  return image.replace("<!--news-->", () => '<div class="headline"><strong>' + xml(text) + "</strong></div>");
}
