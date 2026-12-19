import { artFor } from "../appearance.ts";
import { games, gameName, gameTitle } from "../games.ts";
import type { Member, Run } from "../run.ts";
import { partyMembers } from "../utils/pokemon.ts";
import { cardData, fonts, type Theme } from "./theme.ts";
import styles from "./portrait.css?raw";

const cache = new Map<string, Promise<string>>();
async function embed(url: string) {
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
function xml(s: string) {
  return s
    .replace(/[\ud800-\udfff]/gu, "�")
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
async function card(run: Run, m: Member, t: Theme, sample: boolean) {
  const art = artFor(m.species, m.details);
  const url =
    sample || t.art === "Sprites"
      ? undefined
      : t.art === "Portraits"
        ? art.portrait
        : art.illustration;
  const src = (url && (await embed(url))) || (await embed(art.icon));
  const kind =
    src === art.icon || !url ? "pixel" : t.art === "Portraits" ? "photo" : "illustration";
  const { dex, types, line } = cardData(run, m, t.detail);
  const columns = t.layout === "Rows" ? 2 : 3;
  const index = m.slot - 1;
  const name = (m.details?.mvp ? "★ " : "") + m.name;
  return `<div class="pokemon" data-slot="${m.slot}" data-species="${xml(m.species)}" data-name="${xml(m.name)}" data-level="${m.level}" data-types="${xml(types)}" data-dex="${dex.slice(1)}" ${m.details?.mvp ? 'data-mvp="true"' : ""} ${m.details?.shiny ? 'data-shiny="true"' : ""} style="--row:${1 + Math.floor(index / columns)};--col:${1 + (index % columns)}">
  ${t.dex && dex ? `<span class="dex">${dex}</span>` : ""}
  <div class="art"><img class="sprite ${kind}" src="${src}"/></div>
  <div class="info"><div class="identity"><span class="name">${xml(name)}</span>${t.level ? `<span class="level">Lv. ${m.level}</span>` : ""}</div>
  ${line ? `<div class="detail${line.length > 20 ? " long" : ""}">${xml(line)}</div>` : ""}</div></div>`;
}
export async function resultImage(run: Run, t: Theme, sample = false) {
  const party = partyMembers(run.members).filter((m) => !m.details?.hidden);
  const cards = await Promise.all(party.map((m) => card(run, m, t, sample)));
  const game = gameName(run);
  const variables = `--game-color:${games[run.game].color};--background:${t.background};--card:${t.card};--ink:${t.ink};--accent:${t.accent};--font:${fonts[t.font]};--gap:${t.gap}px;--radius:${t.radius}px`;
  const heading = `<div class="heading"><span class="title">${xml(run.title)}</span>${game === run.title || gameTitle(run.game, run.customGame) === run.title ? "" : `<span class="game">${xml(game)}</span>`}</div>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="1080">
    <foreignObject width="1440" height="1080">
    <div xmlns="http://www.w3.org/1999/xhtml" class="result ${t.design.toLowerCase()} ${t.layout.toLowerCase()}" data-game="${xml(game)}" data-title="${xml(run.title)}" data-count="${party.length}">
    <style>${xml("@layer preset { .result{" + variables + "} .pokemon{grid-area:var(--row)/var(--col)}" + styles + "}")}</style>
    <style>${xml(t.css)}</style>
    ${t.title ? heading : ""}
    <div class="party">${cards.join("") || '<div class="empty">No Pokémon in party</div>'}</div>
    </div></foreignObject></svg>`;
  const image = new Image();
  image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  await image.decode();
  return image;
}

export async function themedPortrait(run: Run, t: Theme) {
  const image = await resultImage(run, t);
  const canvas = document.createElement("canvas");
  canvas.width = 1440;
  canvas.height = 1080;
  canvas.getContext("2d")!.drawImage(image, 0, 0);
  return canvas;
}
