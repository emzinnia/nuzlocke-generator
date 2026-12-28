import { artFor } from "../appearance.ts";
import { prepareIcon } from "../bench-icons.ts";
import { gameTitle } from "../games.ts";
import { awardName, splitForm } from "../journey.ts";
import { fieldSprite } from "../profile-sprites.ts";
import { awardIcon } from "../red/icons.ts";
import { resultEvents, type ResultEvent } from "../result-events.ts";
import type { Run } from "../run.ts";
import { embed, measure, pixelFont, svgImage } from "./portrait.ts";
import { xml } from "./xml.ts";
import styles from "./timeline.css?raw";

const labels = {
  catch: "Caught", met: "Met", win: "Victory", loss: "Defeat", death: "Died",
  note: "Note", miss: "Missed", skip: "Skipped",
};
const marks = { catch: "+", met: "+", win: "★", loss: "×", death: "†", note: "“", miss: "!", skip: "–" };
const join = (...values: (string | undefined | false)[]) => values.filter(Boolean).join(" · ");

// Only escaped text and bundled artwork enter the preview or the exported SVG.
export async function timelineImage(run: Run) {
  const events = resultEvents(run);
  const members = new Map(run.members.map((m) => [m.id, m]));
  const caught = events.filter((e) => e.kind === "catch" || e.kind === "met").length;
  const wins = events.filter((e) => e.kind === "win").length;
  const lost = events.filter((e) => e.kind === "death").length;
  const face = await pixelFont();
  const bw = run.style?.css.includes("--bw-") ? await import("./bw-art.ts") : undefined;
  async function artwork(e: ResultEvent) {
    if (e.species) {
      const { species, form } = splitForm(e.species);
      const m = members.get(e.member ?? "");
      const details = m?.species === species ? m.details : { form, shiny: m?.details?.shiny, gender: m?.details?.gender };
      const src = bw?.battleSprite({ species, details }) ?? artFor(species, details).icon;
      return (await prepareIcon(src, e.kind === "death", 48)).src;
    }
    if (e.badge) {
      const src = awardIcon(run.game, e.badge);
      if (src) return embed(src);
    }
    return "";
  }
  async function row(e: ResultEvent, index: number) {
    const { kind, step, opponent, species, name } = e;
    const label = kind === "catch" && step === "Starter" ? "Starter" : labels[kind];
    const title = name || species || (kind === "death" ? "Unknown Pokémon" : opponent || step);
    const place = (species || opponent || kind === "death") && step !== "Dead" && step !== "Starter" && step;
    const level = e.level ? "Lv. " + e.level : undefined;
    const detail = kind === "met"
      ? join(place, level && "Met at " + level, name && name !== species && "Now " + species, e.method)
      : join(name && species !== name && species, level, place, kind === "death" && opponent,
          e.method !== "Starter" && e.method, e.badge && awardName(e.badge));
    const src = await artwork(e);
    const comment = e.cause || e.note;
    const section = e.unplaced && !events[index - 1]?.unplaced ? '<div class="undated">Order unknown</div>' : "";
    return section + `<div role="listitem" class="event ${kind}" data-kind="${kind}">
      <div class="marker">${src ? `<img alt="" src="${xml(src)}"/>` : marks[kind]}</div>
      <div class="entry"><div class="lead"><b>${label}</b><strong>${xml(title)}</strong></div>
      ${detail ? `<div class="facts">${xml(detail)}</div>` : ""}
      ${comment ? `<div class="comment">${xml(comment)}</div>` : ""}</div>
    </div>`;
  }
  const rows: string[] = [];
  for (let i = 0; i < events.length; i += 32)
    rows.push(...await Promise.all(events.slice(i, i + 32).map((e, j) => row(e, i + j))));
  const game = gameTitle(run.game, run.customGame);
  const ball = fieldSprite("ball", "Poké Ball");
  const heading = join(run.title !== game && game, run.trainer?.name, run.trainer?.title);
  const content = `<div xmlns="http://www.w3.org/1999/xhtml" class="result">
    <div class="mast">
      <div class="kicker">${ball ? `<img alt="" src="${xml(await embed(ball))}"/>` : ""}Timeline</div>
      <h2>${xml(run.title || game)}</h2>
      ${heading ? `<div class="byline">${xml(heading)}</div>` : ""}
      <div class="totals"><span>${caught} caught</span><span>${wins} ${wins === 1 ? "win" : "wins"}</span><span>${lost} ${lost === 1 ? "death" : "deaths"}</span></div>
    </div>
    ${rows.length ? `<div class="events" role="list">${rows.join("")}</div>` :
      '<div class="empty">No events yet. Log a catch, battle or note to start your timeline.</div>'}
  </div>`;
  return { content, face };
}

export function showTimeline(root: ShadowRoot, image: Awaited<ReturnType<typeof timelineImage>>) {
  const style = document.createElement("style");
  style.textContent = styles;
  const template = document.createElement("template");
  template.innerHTML = image.content;
  root.replaceChildren(style, template.content);
}

export async function timelinePng(run: Run) {
  const { content, face } = await timelineImage(run);
  const width = 720;
  const css = styles + ".result{width:" + width + "px}";
  const height = measure(content, css);
  const { image } = await svgImage(content, face + css, "", width, height, 2);
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  canvas.getContext("2d")!.drawImage(image, 0, 0);
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(Error("PNG export failed"))));
}
