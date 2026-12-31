import { artFor } from "../appearance.ts";
import { prepareIcon } from "../bench-icons.ts";
import { gameTitle, type Game } from "../games.ts";
import { awardName, journalPlace, journeyFor, splitForm } from "../journey.ts";
import { fieldSprite } from "../profile-sprites.ts";
import { redTrainerArt } from "../red/icons.ts";
import { resultEvents, timelineGroups, type ResultEvent } from "../result-events.ts";
import type { Member, Run } from "../run.ts";
import { contrastRatio, controlColors, mix } from "../utils/color.ts";
import { fonts } from "./theme.ts";
import { timelineStyle, type TimelineStyle } from "./timeline-style.ts";
import { badges } from "./sections.ts";
import { emeraldArt, type EmeraldArt, embed, measure, pixelFont, reportBanner, svgImage, svgSource } from "./portrait.ts";
import { measureRegions } from "./regions.ts";
import { xml } from "./xml.ts";
import styles from "./timeline.css?raw";

const labels = {
  catch: "Caught", met: "Met", win: "Victory", loss: "Defeat", death: "Died",
  note: "Note", miss: "Missed",
};
const marks = { catch: "+", met: "+", win: "★", loss: "×", death: "†", note: "“", miss: "!" };
const join = (...values: (string | undefined | false)[]) => values.filter(Boolean).join(" · ");

// Keep labels legible even when the chosen swatches are close to the background.
function presentation(t: TimelineStyle) {
  const base = t.timelineBase;
  const { ink } = controlColors(base);
  const readable = (color: string) => {
    for (let i = 0; i < 10; i++) {
      const result = mix(color, ink, i / 10);
      if (contrastRatio(result, base) >= 5) return result;
    }
    return ink;
  };
  return `.result{--base:${base};--ink:${ink};--muted:${readable(mix(base, ink, .69))};
    --accent:${readable(t.timelineAccent)};--win:${readable(t.timelineWin)};
    --loss:${readable(t.timelineLoss)};--note:${readable("#bdb0ff")};--heading:${fonts[t.timelineFont]}}`;
}

async function versus(game: Game, opponent: string, emerald?: EmeraldArt) {
  if (game === "emerald" && emerald) {
    const [name, partner] = opponent.split(" & ");
    const portrait = emerald.trainer(name);
    if (portrait) return { portrait, bar: "", partner: partner && emerald.trainer(partner) };
  }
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
async function timelineDocument(run: Run) {
  const t = timelineStyle(run.style);
  const events = resultEvents(run);
  const groups = timelineGroups(t.timelineNotes ? events : events.filter((e) => e.kind !== "note"));
  const members = new Map(run.members.map((m) => [m.id, m]));
  const caught = events.filter((e) => e.kind === "catch" || e.kind === "met").length;
  const wins = events.filter((e) => e.kind === "win").length;
  const lost = events.filter((e) => e.kind === "death").length;
  const face = t.timelineFont === "Pixel" ? await pixelFont() : "";
  const emerald = await emeraldArt(run.style);
  const bw = run.style?.css.includes("--bw-") ? await import("./bw-art.ts") : undefined;
  async function sprite(species: string, details: Member["details"], dead = false) {
    const native = emerald?.battleSprite({ species, details });
    if (native) return native;
    const src = bw?.battleSprite({ species, details }) ?? artFor(species, details).icon;
    return (await prepareIcon(src, dead, 48)).src;
  }
  async function artwork(e: ResultEvent) {
    if (!t.timelineSprites) return "";
    const m = members.get(e.member ?? "");
    if (e.species) {
      const { species, form } = splitForm(e.species);
      const details = m?.species === species ? m.details : { form, shiny: m?.details?.shiny, gender: m?.details?.gender };
      return sprite(species, details, e.kind === "death");
    }
    // A past encounter can have a recorded ball but no reliable evolution stage.
    if (emerald && e.kind === "met") return emerald.item(m?.details?.ball || "Poké Ball") ?? "";
    if (emerald && e.kind === "note") return emerald.item("Letter") ?? "";
    return "";
  }
  async function row(e: ResultEvent, nested = false): Promise<string> {
    const { kind, step, opponent, species, name } = e;
    const label = kind === "catch" && step === "Starter" ? "Starter" : labels[kind];
    const title = name || species || (kind === "death" ? "Unknown Pokémon" : opponent || step);
    const place = !nested && (species || opponent || kind === "death" || (kind === "met" && name)) && step !== "Dead" && step !== "Starter" && journalPlace(run, e);
    const level = e.level ? "Lv. " + e.level : undefined;
    const detail = !t.timelineDetails && (kind === "catch" || kind === "met") ? "" :
      join(name && species !== name && species, level, place, !nested && kind === "death" && opponent,
      e.method !== "Starter" && e.method);
    const src = await artwork(e);
    const comment = e.cause || (t.timelineNotes && e.note);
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
    const art = t.timelineTrainers && !run.customGame && await versus(run.game, title, emerald);
    // A side battle can share a stop with a story trainer, even a Gym Leader.
    const side = e.opponent && !art && ((run.customGame && !run.customGame.definition) || !Object.hasOwn(journeyFor(run).fights, title));
    const detail = join(e.opponent && journalPlace(run, e), e.badge && awardName(e.badge));
    const team = await Promise.all((t.timelineTeams ? e.team ?? [] : []).map(async ({ member, species, form, shiny, gender }) => {
      const src = await sprite(species, { form, shiny, gender });
      const name = members.get(member)?.name;
      const label = xml(name && name !== species ? name + " · " + species : species);
      return `<img src="${xml(src)}" alt="${label}" title="${label}"/>`;
    }));
    const losses = await Promise.all(casualties.map((death) => row(death, true)));
    return `<div role="listitem" class="event battle ${e.kind}" data-kind="${e.kind}">
      <div class="match${side ? " side" : ""}">
        <div class="versus">
          ${art && art.bar ? `<img class="speed" alt="" src="${xml(art.bar)}"/>` : ""}
          ${art ? `<img class="trainer" alt="" src="${xml(art.portrait)}"/>` : marks[e.kind]}
          ${art && "partner" in art && art.partner ? `<img class="trainer partner" alt="" src="${xml(art.partner)}"/>` : ""}
        </div>
        <div class="opponent">
          <div class="lead"><b>${e.wipe ? "Wipe" : labels[e.kind]}</b><strong>${xml(title)}</strong></div>
          ${detail ? `<div class="facts">${xml(detail)}</div>` : ""}
        </div>
        ${team.length ? `<div class="winners" role="group" aria-label="${e.kind === "win" ? "Winning team" : "Battle team"}">${team.join("")}</div>` : ""}
      </div>
      ${t.timelineNotes && e.note ? `<div class="comment">${xml(e.note)}</div>` : ""}
      ${losses.join("")}
    </div>`;
  }
  const rows: string[] = [];
  for (let i = 0; i < groups.length; i += 32)
    rows.push(...await Promise.all(groups.slice(i, i + 32).map((g, j) => group(g, i + j))));
  const game = gameTitle(run.game, run.customGame);
  const ball = emerald?.item("Poké Ball") ?? fieldSprite("ball", "Poké Ball");
  const heading = join(run.title !== game && game, run.trainer?.name, run.trainer?.title);
  const banner = t.timelineHeader === "Auto" && await reportBanner(run).catch(() => undefined);
  const title = xml(run.title || game);
  const profile = t.timelineHeader === "None" ? "" : banner
    ? `<img class="banner" src="${banner.src}" alt="${title} ${xml(heading)}" width="${banner.width}" height="${banner.height}"/>`
    : `<div class="summary"><div><h2>${title}</h2>${heading ? `<div class="byline">${xml(heading)}</div>` : ""}</div>
        ${await badges(run, embed, emerald)}</div>`;
  const content = `<div xmlns="http://www.w3.org/1999/xhtml" class="result" data-layout="${xml(t.timelineLayout)}"
    data-density="${xml(t.timelineDensity)}" data-font="${xml(t.timelineFont)}">
    ${profile}
    ${t.timelineTotals ? `<div class="mast">
      <div class="kicker">${ball ? `<img alt="" src="${xml(await embed(ball))}"/>` : ""}Timeline</div>
      <div class="totals"><span>${caught} caught</span><span>${wins} key ${wins === 1 ? "win" : "wins"}</span><span>${lost} ${lost === 1 ? "death" : "deaths"}</span></div>
    </div>` : ""}
    ${rows.length ? `<div class="events" role="list">${rows.join("")}</div>` :
      events.length ? '<div class="empty">No visible events. Turn on Notes to show them.</div>' :
        '<div class="empty">No events yet. Log a catch, battle or note to start your timeline.</div>'}
  </div>`;
  return { content, face, preset: presentation(t) + styles, width: t.timelineWidth / 2, custom: t.timelineCss };
}

type Sheet = Awaited<ReturnType<typeof timelineDocument>>;

async function render({ content, face, preset, width, custom }: Sheet) {
  const css = `@layer preset{${preset}.result{width:${width}px}}`;
  let height = measure(content, css);
  if (custom.trim()) {
    // Custom rules can both shorten and lengthen the image. Measure them only
    // in the same scriptless, offline frame used by the team image.
    const { svg, w, h } = svgSource(content, face + css, custom, width, height, 2);
    const [box] = await measureRegions(svg, w, h, ".result");
    if (box) height = Math.max(1, Math.ceil((box.y + box.height) * height / h));
  }
  return (await svgImage(content, face + css, custom, width, height, 2)).image;
}

export async function timelineImage(run: Run) {
  const sheet = await timelineDocument(run);
  const image = sheet.custom.trim() ? await render(sheet) : undefined;
  return { ...sheet, image };
}

export function showTimeline(root: ShadowRoot, sheet: Awaited<ReturnType<typeof timelineImage>>) {
  (root.host as HTMLElement).style.setProperty("--timeline-width", sheet.width + "px");
  const style = document.createElement("style");
  style.textContent = sheet.preset;
  const template = document.createElement("template");
  template.innerHTML = sheet.content;
  if (sheet.image) {
    // Keep the accessible event list. Only the static image gets the custom CSS.
    style.textContent += ".result{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}";
    sheet.image.alt = "";
    sheet.image.style.cssText = "width:100%;height:auto;display:block";
    root.replaceChildren(style, sheet.image, template.content);
  } else root.replaceChildren(style, template.content);
}

export async function timelinePng(run: Run) {
  const image = await render(await timelineDocument(run));
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  canvas.getContext("2d")!.drawImage(image, 0, 0);
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(Error("PNG export failed"))));
}
