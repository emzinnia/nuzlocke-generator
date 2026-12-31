import { xml } from "./xml.ts";
import { artFor } from "../appearance.ts";
import { games, gameName, gameTitle, rosterGen } from "../games.ts";
import type { Member, Run } from "../run.ts";
import { partyMembers } from "../utils/pokemon.ts";
import { benchGroups } from "../bench.ts";
import { benchIcons, prepareIcon } from "../bench-icons.ts";
import { cardData, classic, fonts, isRetro, type Theme, type CardField } from "./theme.ts";
import { duoRows } from "../links.ts";
import { duoColors, duoMarkup, type Duo } from "./soul-link.ts";
import { sectionMarkup } from "./sections.ts";
import { moveTypeFor, typesFor } from "../custom-types.ts";
import { moveName } from "../move-catalog.ts";
import { moveList } from "../moves.ts";
import { controlColors } from "../utils/color.ts";
import { measureRegions } from "./regions.ts";
import { report, reportCard } from "./report.ts";
import reportStyles from "./report.css?raw";
import styles from "./portrait.css?raw";
import duoStyles from "./soul-link.css?raw";

// Keep the Emerald pack out of the default render path and the shared style.
export type EmeraldArt = typeof import("./emerald-art.ts");
export const emeraldArt = (theme?: Theme) =>
  theme?.css.includes("--emerald-sprite") ? import("./emerald-art.ts") : undefined;

const cache = new Map<string, Promise<string>>();
export async function embed(url: string, limit = 480) {
  if (url.startsWith("data:")) return url;
  const key = limit + ":" + url;
  let request = cache.get(key);
  if (!request) {
    request = (async () => {
      const image = new Image();
      image.src = url;
      await image.decode();
      const scale = Math.min(1, limit / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(image.naturalWidth * scale);
      canvas.height = Math.round(image.naturalHeight * scale);
      canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
      return url.endsWith(".jpg") ? canvas.toDataURL("image/jpeg", 0.95) : canvas.toDataURL();
    })();
    if (cache.size >= 36) cache.delete(cache.keys().next().value!);
    cache.set(key, request);
  }
  try {
    return await request;
  } catch {
    cache.delete(key);
    return "";
  }
}

// The browser lays out the CSS inside an SVG loaded strictly as a static image.
// No user markup or stylesheet is ever attached to the editor document.
function moveValues(run: Run, m: Member, colors?: Record<string, string>) {
  return moveList(m.details).map((raw) => {
    const name = xml(moveName(raw, rosterGen(run)));
    if (!colors) return `<span class="move">${name}</span>`;
    const type = moveTypeFor(run, raw);
    const key = Object.keys(colors).find((c) => c.toLowerCase() === type?.toLowerCase());
    const { fill, ink } = controlColors(key ? colors[key] : "#888888");
    return `<span class="move"${key ? ` data-type="${xml(key)}"` : ""} style="background:${fill};color:${ink}">${name}</span>`;
  }).join("");
}
function facts(data: ReturnType<typeof cardData>, moves = "", kind = "") {
  const [battle, met, run] = data.sections.map((section) =>
    section
      .map(
        ({ key, label, value }) =>
          key === "moves" && moves
            ? `<div class="field ${kind}" data-field="moves"><span class="label">${label}</span><span class="value">${moves}</span></div>`
            : `<div class="field" data-field="${key}"><span class="label">${label}</span><span class="value">${xml(value)}</span></div>`,
      )
      .join(""),
  );
  const traits = data.traits.length
    ? `<div class="traits">${data.traits.map((t) => `<span>${t}</span>`).join("")}</div>`
    : "";
  const table = data.numbers.length
    ? `<div class="numbers" style="--stats:${data.statNames.length}"><span></span>${data.statNames.map((stat) => `<b>${stat}</b>`).join("")}
    ${data.numbers.map(({ key, label, values }) => `<div data-field="${key}"><b>${label}</b>${values.map((v) => `<span>${v ? xml(v) : "—"}</span>`).join("")}</div>`).join("")}</div>`
    : "";
  const body = traits + battle + table + met + run;
  return body ? `<div class="facts">${body}</div>` : "";
}
const beside = (t: Theme) => (t.aside === "Left" || t.aside === "Right") && !!t.sections?.some((s) => s === "trainer" || s === "badges" || (s === "rules" && t.rules === "Trainer"));
// A tall image stacks the team two by three.
const upright = (t: Theme) => t.height! > t.width! * 1.15;
const cardRoom = (t: Theme) => upright(t) ? 1 : Math.min(1, (t.width! - (beside(t) ? 340 : 0)) / 1440);
// Only opt-in themes load the sprite pack. Supply trusted, embedded pixels so
// the exported SVG works offline and never needs to fetch an image by name.
async function battleArt(member: Member, types: string) {
  const { battleSprite, typeIcons } = await import("./bw-art.ts");
  const sprite = battleSprite(member);
  const icons = typeIcons(types);
  let css = "";
  if (sprite) {
    // Trim transparent margins at native resolution. Small Pokémon keep
    // their relative sizes and large ones stay within the artwork square.
    const { src, width, height } = await prepareIcon(sprite, false, 1);
    const scale = Math.min(1, Math.max(width, height) / 48);
    css += `;--bw-sprite:url(${src});--bw-scale:${scale}`;
  }
  icons.forEach((icon, i) => { css += `;--bw-type-${i + 1}:url(${icon})`; });
  return css;
}

async function card(run: Run, m: Member, t: Theme, emerald?: EmeraldArt) {
  const art = artFor(m.species, m.details);
  const url =
    t.art === "Sprites"
      ? undefined
      : t.art === "Portraits"
        ? art.portrait
        : art.illustration;
  // In Sprites mode skip loading the regular menu icon underneath the CSS artwork.
  const native = t.art === "Sprites" && emerald?.battleSprite(m);
  const src = native || (url && (await embed(url))) || (await embed(art.icon));
  const kind =
    src === art.icon || !url ? "pixel" : t.art === "Portraits" ? "photo" : "illustration";
  const show = (key: CardField) => t.fields.includes(key);
  const data = cardData(run, m, t.detail, t.fields);
  const { dex, types, line, headline } = data;
  const selectedTypes = show("types") ? types : "";
  const artVars = (emerald?.cardArt(m, selectedTypes) ?? "") +
    (t.css.includes("--bw-") ? await battleArt(m, selectedTypes) : "");
  const columns = t.layout === "Rows" || upright(t) ? 2 : 3;
  const index = m.slot - 1;
  const name = (show("mvp") && m.details?.mvp ? "★ " : "") + data.name;
  const labels = [
    ["species", headline],
    ["types", show("types") ? types : ""],
    ["custom", line],
  ].filter(([, text]) => text);
  const listed = show("moves") && t.moves && t.moves !== "Line";
  const palette = isRetro(t) || (listed && t.moves === "Colors") ? typesFor(run) : undefined;
  const moves = listed ? moveValues(run, m, t.moves === "Colors" ? palette : undefined) : "";
  if (isRetro(t)) {
    const markup = await reportCard(m, t, data, {
      src, kind, name, moves, artVars, icon: emerald?.boxSprite(m) ?? art.icon, palette: palette!,
    }, embed, facts, emerald);
    return { markup, expanded: true };
  }
  const extra = facts(
    data,
    moves,
    t.moves === "Colors" ? "move-colors" : "move-list",
  );
  // A narrower card wraps its text sooner.
  const room = cardRoom(t);
  const expanded =
    !!extra || labels.length > 1 || labels.some(([, text]) => text.length > 20 * room) || name.length > 14 * room;
  const identity =
    name || show("level")
      ? `<div class="identity">${name ? `<span class="name">${xml(name)}</span>` : ""}${show("level") ? `<span class="level">Lv. ${m.level}</span>` : ""}</div>`
      : "";
  const info =
    identity +
    labels
      .map(
        ([key, text]) =>
          `<div class="detail${text.length > 20 ? " long" : ""}" data-field="${key}">${xml(text)}</div>`,
      )
      .join("");
  const markup = `<div class="pokemon" data-member="${xml(m.id)}" data-slot="${m.slot}" data-species="${xml(m.species)}" data-name="${xml(m.name)}" data-level="${m.level}" data-types="${xml(types)}" data-dex="${dex.slice(1)}" ${m.details?.mvp ? 'data-mvp="true"' : ""} ${m.details?.shiny ? 'data-shiny="true"' : ""} style="--row:${1 + Math.floor(index / columns)};--col:${1 + (index % columns)}${artVars}">
  ${show("dex") && dex ? `<span class="dex">${dex}</span>` : ""}
  <div class="art"><img class="sprite ${kind}" src="${src}"/></div>
  ${info ? `<div class="info">${info}</div>` : ""}${extra}</div>`;
  return { markup, expanded };
}

let loadedFont: Promise<string> | undefined;
export function pixelFont() {
  return loadedFont ??= (async () => {
    const { default: url } = await import("../assets/pokemon-dp-font.ttf?inline");
    const source = "url(" + url + ")";
    const face = new FontFace("ResultPixel", source);
    document.fonts.add(await face.load());
    return "@font-face{font-family:ResultPixel;src:" + source + "}";
  })();
}

// Size the trusted preset with the browser's own text wrapping. Never put
// custom CSS in the editor document, even in a closed shadow root.
export function measure(content: string, css: string) {
  const host = document.createElement("div");
  host.style.cssText =
    "position:fixed;inset:0 auto auto 0;visibility:hidden;pointer-events:none;contain:strict";
  const shadow = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = css;
  const template = document.createElement("template");
  // Text and attributes were XML-escaped. The art has a fixed layout box.
  template.innerHTML = content.replace(/<img class="sprite [^>]*\/>/g, "");
  shadow.append(style, template.content);
  document.body.append(host);
  try {
    return Math.ceil(shadow.querySelector(".result")!.getBoundingClientRect().height);
  } finally {
    host.remove();
  }
}
const variables = (t: Theme) =>
  `--background:${t.background};--card:${t.card};--ink:${t.ink};--accent:${t.accent};--font:${fonts[t.font]};--gap:${t.gap}px;--radius:${t.radius}px;--width:${t.width}px;--height:${t.height}px;--header:${t.header};--header-ink:${controlColors(t.header!).ink}`;
async function duoImage(run: Run, t: Theme, duo: Duo) {
  const [black, white] = duoColors(t);
  const height = 1080 + Math.max(0, duoRows(run, duo.run).length - 6) * 150;
  t = { ...t, width: 1440, height };
  const preset = `@layer preset { .result{${variables(t)};--black:${black};--white:${white}} ${styles}${duoStyles}}`;
  const face = t.font === "Pixel" ? await pixelFont() : "";
  return svgImage(await duoMarkup(run, duo, t, embed), face + preset, t.css, 1440, height);
}
async function resultImage(run: Run, theme: Theme) {
  const t = { ...classic, ...theme };
  const face = t.font === "Pixel" ? await pixelFont() : "";
  const party = partyMembers(run.members).filter((m) => !m.details?.hidden);
  const emerald = await emeraldArt(t);
  const cards = await Promise.all(party.map((m) => card(run, m, t, emerald)));
  if (isRetro(t)) {
    const { content, columns } = await report(run, t, cards.map((c) => c.markup).join(""), embed, emerald);
    const preset = `@layer preset { .result{${variables(t)};--columns:${columns}} ${reportStyles} }`;
    return fittedImage(content, preset, face, t, ".result");
  }
  // Champs, boxed and fallen Pokémon: one quiet line of sprites under the team.
  const groups = await Promise.all(
    benchGroups(run, { boxes: t.sections?.includes("boxes"), fallen: t.sections?.includes("fallen") }).map(async ({ kind, name, gray, members, more }) => {
      const icons = await benchIcons(members, gray, 48, emerald?.boxSprite);
      return `<div class="bench-group" data-group="${kind}"><span class="bench-label">${xml(name)}</span>${icons
        .map(
          ({ member, src, width, height }) =>
            `<img class="bench-sprite" data-member="${xml(member.id)}" alt="${xml(member.name)}" src="${xml(src)}" style="width:${width}px;height:${height}px"/>`,
        )
        .join("")}${more ? `<span class="bench-more">+${more}</span>` : ""}</div>`;
    }),
  );
  const strip = groups.length ? `<div class="bench">${groups.join("")}</div>` : "";
  const game = gameName(run);
  const heading = `<div class="heading"><span class="title">${xml(run.title)}</span>${game === run.title || gameTitle(run.game, run.customGame) === run.title ? "" : `<span class="game">${xml(game)}</span>`}</div>`;
  const { about, above, below } = await sectionMarkup(run, t, embed, emerald);
  const aside = !!about && beside(t);
  const framed = !!(about || above || below) || (party.at(-1)?.slot ?? 0) > 6;
  const expanded = cards.some((c) => c.expanded);
  const tall = expanded || framed;
  const preset =
    "@layer preset { .result{" +
    `--game-color:${games[run.game].color};` +
    variables(t) +
    "} .pokemon{grid-area:var(--row)/var(--col)}" +
    styles +
    "}";
  const top = (t.title ? heading : "") + (aside ? "" : about);
  const team = `${above}
    <div class="party">${cards.map((c) => c.markup).join("") || '<div class="empty">No Pokémon in party</div>'}</div>${strip}${below}`;
  const content = `<div xmlns="http://www.w3.org/1999/xhtml" class="result ${t.design.toLowerCase()} ${t.layout.toLowerCase()}${expanded ? " expanded" : ""}${framed ? " sections" : ""}${upright(t) ? " upright" : ""}${aside ? " aside-" + t.aside!.toLowerCase() : ""}" data-game="${xml(game)}" data-title="${xml(run.title)}" data-count="${party.length}">
    ${top && t.band ? `<div class="band">${top}</div>` : top}${aside ? `<div class="beside">${about}<div class="team">${team}</div></div>` : team}</div>`;
  if (tall) return fittedImage(content, preset, face, t, expanded ? ".result.expanded" : ".result.sections");
  return svgImage(content, face + preset, t.css, t.width!, t.height!);
}

async function fittedImage(content: string, preset: string, face: string, t: Theme, selector: string) {
  const width = t.width!;
  let height = Math.max(t.height!, measure(content, preset));
  // Fill fractional rows to the edge of the exported image.
  const fill = () => face + preset + `@layer preset{${selector}{min-height:${height}px}}`;
  if (t.css.trim()) {
    // Custom fonts, spacing and wrapping can push the footer past the preset.
    // Use the same scriptless, offline frame as hit testing, with the embedded art and fonts.
    const { svg, w, h } = svgSource(content, fill(), t.css, width, height, 1);
    const [box] = await measureRegions(svg, w, h, ".result");
    if (box) height = Math.max(height, Math.ceil(box.height * height / h));
  }
  return svgImage(content, fill(), t.css, width, height);
}

export function svgSource(content: string, preset: string, css: string, width: number, height: number, density: number) {
  // Keep very long journals inside canvas size limits without dropping rows.
  const scale = Math.min(density, 10000 / height);
  const w = Math.ceil(width * scale);
  // Clamp the product directly so a rounded scale can't produce 10,001px.
  const h = Math.min(10000, Math.ceil(height * density));
  // WebKit skips the SVG viewBox scale on positioned HTML inside foreignObject.
  // Keep the timeline's rows, sprites and banner in one HTML coordinate system.
  if (density !== 1 && scale !== 1) {
    content = `<div xmlns="http://www.w3.org/1999/xhtml" style="width:${width}px;height:${height}px;transform-origin:0 0;transform:scale(${w / width},${h / height})">${content}</div>`;
    width = w;
    height = h;
  }
  // The first canvas draw in WebKit can precede the decoding of images
  // inside foreignObject, even after the SVG itself finishes decoding.
  content = content.replaceAll("<img ", '<img decoding="sync" ');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${width} ${height}">
    <style>${xml(preset)}</style><style>${xml(css)}</style>
    <foreignObject width="${width}" height="${height}">${content}</foreignObject></svg>`;
  return { svg, w, h };
}

export async function svgImage(content: string, preset: string, css: string, width: number, height: number, density = 1) {
  const { svg, w, h } = svgSource(content, preset, css, width, height, density);
  const image = new Image();
  image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  await image.decode();
  return { image, regions: () => measureRegions(svg, w, h),
    headerBounds: () => measureRegions(svg, w, h, ".profile, .snapshot") };
}

// Render a top profile with the regular report's own markup, theme and photo.
// Custom styles stay inside the isolated image, never in the live timeline.
export async function reportBanner(run: Run) {
  const t = { ...classic, ...run.style };
  if (!isRetro(t) || t.aside !== "Top" || !t.title) return;
  t.sections = t.sections?.filter((section) => section === "trainer" || section === "badges");
  const { content, columns } = await report(run, t, "", embed, await emeraldArt(t), true);
  const preset = `@layer preset { .result{${variables(t)};--columns:${columns}} ${reportStyles} }`;
  const face = t.font === "Pixel" ? await pixelFont() : "";
  const width = t.width!;
  const { image, headerBounds } = await svgImage(content, face + preset, t.css, width, t.height!);
  const bounds = await headerBounds();
  const height = Math.ceil(Math.max(0, ...bounds.map((r) => r.y + r.height)));
  if (!height || height > image.naturalHeight) return;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")!.drawImage(image, 0, 0);
  return { src: canvas.toDataURL(), width, height };
}

export async function themedPortrait(run: Run, t: Theme, duo?: Duo) {
  const { image, regions } = await (duo ? duoImage(run, t, duo) : resultImage(run, t));
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  canvas.getContext("2d")!.drawImage(image, 0, 0);
  return { canvas, regions };
}
