import { artFor } from "../appearance.ts";
import { prepareIcon } from "../bench-icons.ts";
import { gameTitle, type Game } from "../games.ts";
import { awardName, journalPlace, journeyFor, splitForm } from "../journey.ts";
import { fieldSprite } from "../profile-sprites.ts";
import { redTrainerArt } from "../red/icons.ts";
import { resultEvents, timelineGroups, type ResultEvent } from "../result-events.ts";
import type { Run } from "../run.ts";
import { badges } from "./sections.ts";
import { embed, measure, pixelFont, reportBanner, svgImage } from "./portrait.ts";
import { xml } from "./xml.ts";
import styles from "./timeline.css?raw";

const labels = {
  catch: "Caught", met: "Met", win: "Victory", loss: "Defeat", death: "Died",
  note: "Note", miss: "Missed",
};
const marks = { catch: "+", met: "+", win: "★", loss: "×", death: "†", note: "“", miss: "!" };
const join = (...values: (string | undefined | false)[]) => values.filter(Boolean).join(" · ");

async function versus(game: Game, opponent: string) {
  if (["black", "white", "black-2", "white-2"].includes(game)) {
    const [name] = opponent.replace(/ rematch( \d+)?$/, "").split(" · ");
    const sequel = game === "black-2" || game === "white-2";
    const key = sequel && ["Cheren", "Elesa", "Ghetsis"].includes(name) ? name + "2" : name;
    const { default: trainers } = await import("../assets/unova-trainers.json");
    if (Object.hasOwn(trainers, key)) {
      const trainer = trainers[key as keyof typeof trainers];
      return { portrait: trainer.portrait, bar: "bar" in trainer ? trainer.bar : "" };
    }
  }
  const red = redTrainerArt(game, opponent);
  if (red) return { portrait: await embed(red), bar: "" };
}

// Only escaped text and bundled artwork enter the preview or the exported SVG.
export async function timelineImage(run: Run) {
  const events = resultEvents(run);
  const groups = timelineGroups(events);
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
    return "";
  }
  async function row(e: ResultEvent, nested = false): Promise<string> {
    const { kind, step, opponent, species, name } = e;
    const label = kind === "catch" && step === "Starter" ? "Starter" : labels[kind];
    const title = name || species || (kind === "death" ? "Unknown Pokémon" : opponent || step);
    const place = !nested && (species || opponent || kind === "death" || (kind === "met" && name)) && step !== "Dead" && step !== "Starter" && journalPlace(run.game, e);
    const level = e.level ? "Lv. " + e.level : undefined;
    const detail = join(name && species !== name && species, level, place, !nested && kind === "death" && opponent,
      e.method !== "Starter" && e.method);
    const src = await artwork(e);
    const comment = e.cause || e.note;
    const marker = src ? `<img alt="" src="${xml(src)}"/>` : marks[kind];
    return `<div class="${nested ? "casualty" : "event"} ${kind}" data-kind="${kind}"${nested ? "" : ' role="listitem"'}>
      <div class="marker">${marker}</div>
      <div class="entry"><div class="lead"><b>${label}</b><strong>${xml(title)}</strong></div>
      ${detail ? `<div class="facts">${xml(detail)}</div>` : ""}
      ${comment ? `<div class="comment">${xml(comment)}</div>` : ""}</div>
    </div>`;
  }
  async function group({ event: e, casualties }: typeof groups[number], index: number) {
    const section = e.unplaced && !groups[index - 1]?.event.unplaced ? '<div class="undated">Order unknown</div>' : "";
    if (e.kind !== "win" && e.kind !== "loss") return section + await row(e);
    const title = e.opponent || e.step;
    const art = !run.customGame && await versus(run.game, title);
    // A side battle can share a stop with a story trainer, even a Gym Leader.
    const side = e.opponent && !art && (run.customGame || !Object.hasOwn(journeyFor(run.game).fights, title));
    const detail = join(e.opponent && journalPlace(run.game, e), e.badge && awardName(e.badge));
    const team = await Promise.all((e.team ?? []).map(async ({ member, species, form, shiny, gender }) => {
      const details = { form, shiny, gender };
      const src = bw?.battleSprite({ species, details }) ?? artFor(species, details).icon;
      const icon = await prepareIcon(src, false, 48);
      const name = members.get(member)?.name;
      const label = xml(name && name !== species ? name + " · " + species : species);
      return `<img src="${xml(icon.src)}" alt="${label}" title="${label}"/>`;
    }));
    const losses = await Promise.all(casualties.map((death) => row(death, true)));
    return `<div role="listitem" class="event battle ${e.kind}" data-kind="${e.kind}">
      <div class="match${side ? " side" : ""}">
        <div class="versus">
          ${art && art.bar ? `<img class="speed" alt="" src="${xml(art.bar)}"/>` : ""}
          ${art ? `<img class="trainer" alt="" src="${xml(art.portrait)}"/>` : marks[e.kind]}
        </div>
        <div class="opponent">
          <div class="lead"><b>${labels[e.kind]}</b><strong>${xml(title)}</strong></div>
          ${detail ? `<div class="facts">${xml(detail)}</div>` : ""}
        </div>
        ${team.length ? `<div class="winners" role="group" aria-label="Winning team">${team.join("")}</div>` : ""}
      </div>
      ${e.note ? `<div class="comment">${xml(e.note)}</div>` : ""}
      ${losses.join("")}
    </div>`;
  }
  const rows: string[] = [];
  for (let i = 0; i < groups.length; i += 32)
    rows.push(...await Promise.all(groups.slice(i, i + 32).map((g, j) => group(g, i + j))));
  const game = gameTitle(run.game, run.customGame);
  const ball = fieldSprite("ball", "Poké Ball");
  const heading = join(run.title !== game && game, run.trainer?.name, run.trainer?.title);
  const banner = await reportBanner(run).catch(() => undefined);
  const title = xml(run.title || game);
  const profile = banner
    ? `<img class="banner" src="${banner.src}" alt="${title} ${xml(heading)}" width="${banner.width}" height="${banner.height}"/>`
    : `<div class="summary"><div><h2>${title}</h2>${heading ? `<div class="byline">${xml(heading)}</div>` : ""}</div>
        ${await badges(run, embed)}</div>`;
  const content = `<div xmlns="http://www.w3.org/1999/xhtml" class="result">
    ${profile}
    <div class="mast">
      <div class="kicker">${ball ? `<img alt="" src="${xml(await embed(ball))}"/>` : ""}Timeline</div>
      <div class="totals"><span>${caught} caught</span><span>${wins} key ${wins === 1 ? "win" : "wins"}</span><span>${lost} ${lost === 1 ? "death" : "deaths"}</span></div>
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
