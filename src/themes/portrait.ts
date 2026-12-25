import { xml } from "./xml.ts";
import { artFor } from "../appearance.ts";
import { games, gameName, gameTitle } from "../games.ts";
import type { Member, Run } from "../run.ts";
import { partyMembers } from "../utils/pokemon.ts";
import { benchGroups } from "../bench.ts";
import { benchIcons } from "../bench-icons.ts";
import { cardData, fonts, type Theme, type CardField } from "./theme.ts";
import { duoColors, duoMarkup, type Duo } from "./soul-link.ts";
import { sectionMarkup } from "./sections.ts";
import { measureRegions } from "./regions.ts";
import styles from "./portrait.css?raw";
import duoStyles from "./soul-link.css?raw";

const cache = new Map<string, Promise<string>>();
export async function embed(url: string) {
  if (url.startsWith("data:")) return url;
  let request = cache.get(url);
  if (!request) {
    request = (async () => {
      const image = new Image();
      image.src = url;
      await image.decode();
      const scale = Math.min(1, 480 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(image.naturalWidth * scale);
      canvas.height = Math.round(image.naturalHeight * scale);
      canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
      return url.endsWith(".jpg") ? canvas.toDataURL("image/jpeg", 0.95) : canvas.toDataURL();
    })();
    if (cache.size >= 36) cache.delete(cache.keys().next().value!);
    cache.set(url, request);
  }
  try {
    return await request;
  } catch {
    cache.delete(url);
    return "";
  }
}

// The browser lays out the CSS inside an SVG loaded strictly as a static image.
// No user markup or stylesheet is ever attached to the editor document.
function facts(data: ReturnType<typeof cardData>) {
  const [battle, met, run] = data.sections.map((section) =>
    section
      .map(
        ({ key, label, value }) =>
          `<div class="field" data-field="${key}"><span class="label">${label}</span><span class="value">${xml(value)}</span></div>`,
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
async function card(run: Run, m: Member, t: Theme) {
  const art = artFor(m.species, m.details);
  const url =
    t.art === "Sprites"
      ? undefined
      : t.art === "Portraits"
        ? art.portrait
        : art.illustration;
  const src = (url && (await embed(url))) || (await embed(art.icon));
  const kind =
    src === art.icon || !url ? "pixel" : t.art === "Portraits" ? "photo" : "illustration";
  const show = (key: CardField) => t.fields.includes(key);
  const data = cardData(run, m, t.detail, t.fields);
  const { dex, types, line, headline } = data;
  const columns = t.layout === "Rows" ? 2 : 3;
  const index = m.slot - 1;
  const name = (show("mvp") && m.details?.mvp ? "★ " : "") + data.name;
  const labels = [
    ["species", headline],
    ["types", show("types") ? types : ""],
    ["custom", line],
  ].filter(([, text]) => text);
  const extra = facts(data);
  const expanded =
    !!extra || labels.length > 1 || labels.some(([, text]) => text.length > 20) || name.length > 14;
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
  const markup = `<div class="pokemon" data-member="${xml(m.id)}" data-slot="${m.slot}" data-species="${xml(m.species)}" data-name="${xml(m.name)}" data-level="${m.level}" data-types="${xml(types)}" data-dex="${dex.slice(1)}" ${m.details?.mvp ? 'data-mvp="true"' : ""} ${m.details?.shiny ? 'data-shiny="true"' : ""} style="--row:${1 + Math.floor(index / columns)};--col:${1 + (index % columns)}">
  ${show("dex") && dex ? `<span class="dex">${dex}</span>` : ""}
  <div class="art"><img class="sprite ${kind}" src="${src}"/></div>
  ${info ? `<div class="info">${info}</div>` : ""}${extra}</div>`;
  return { markup, expanded };
}

// Size the trusted preset with the browser's own text wrapping. Custom CSS
// is applied only inside the static image, never in the editor document.
function measure(content: string, css: string) {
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
  `--background:${t.background};--card:${t.card};--ink:${t.ink};--accent:${t.accent};--font:${fonts[t.font]};--gap:${t.gap}px;--radius:${t.radius}px`;
async function duoImage(run: Run, t: Theme, duo: Duo) {
  const [black, white] = duoColors(t);
  const preset = `@layer preset { .result{${variables(t)};--black:${black};--white:${white}} ${styles}${duoStyles}}`;
  return svgImage(await duoMarkup(run, duo, t, embed), preset, t.css, 1080);
}
async function resultImage(run: Run, t: Theme) {
  const party = partyMembers(run.members).filter((m) => !m.details?.hidden);
  const cards = await Promise.all(party.map((m) => card(run, m, t)));
  // Champs, boxed and fallen Pokémon: one quiet line of sprites under the team.
  const groups = await Promise.all(
    benchGroups(run, { boxes: t.sections?.includes("boxes"), fallen: t.sections?.includes("fallen") }).map(async ({ name, gray, members, more }) => {
      const icons = await benchIcons(members, gray);
      return `<div class="bench-group" data-group="${name.toLowerCase()}"><span class="bench-label">${name}</span>${icons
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
  const { above, below } = await sectionMarkup(run, t.sections ?? [], embed);
  const expanded = cards.some((c) => c.expanded);
  const tall = expanded || !!(above || below);
  const preset =
    "@layer preset { .result{" +
    `--game-color:${games[run.game].color};` +
    variables(t) +
    "} .pokemon{grid-area:var(--row)/var(--col)}" +
    styles +
    "}";
  const content = `<div xmlns="http://www.w3.org/1999/xhtml" class="result ${t.design.toLowerCase()} ${t.layout.toLowerCase()}${expanded ? " expanded" : ""}${above || below ? " sections" : ""}" data-game="${xml(game)}" data-title="${xml(run.title)}" data-count="${party.length}">
    ${t.title ? heading : ""}${above}
    <div class="party">${cards.map((c) => c.markup).join("") || '<div class="empty">No Pokémon in party</div>'}</div>${strip}${below}</div>`;
  const height = tall ? Math.max(1080, measure(content, preset)) : 1080;
  // Text rarely ends on a whole pixel. Fill the image to its last row.
  const fill = tall ? preset + `@layer preset{.result.${expanded ? "expanded" : "sections"}{min-height:${height}px}}` : preset;
  return svgImage(content, fill, t.css, height);
}
async function svgImage(content: string, preset: string, css: string, height: number) {
  // Keep very long journals inside canvas size limits without dropping rows.
  const scale = Math.min(1, 10000 / height);
  const [w, h] = [Math.ceil(1440 * scale), Math.ceil(height * scale)];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 1440 ${height}">
    <style>${xml(preset)}</style><style>${xml(css)}</style>
    <foreignObject width="1440" height="${height}">${content}</foreignObject></svg>`;
  const image = new Image();
  image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  await image.decode();
  return { image, regions: () => measureRegions(svg, w, h) };
}

export async function themedPortrait(run: Run, t: Theme, duo?: Duo) {
  const { image, regions } = await (duo ? duoImage(run, t, duo) : resultImage(run, t));
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  canvas.getContext("2d")!.drawImage(image, 0, 0);
  return { canvas, regions };
}
