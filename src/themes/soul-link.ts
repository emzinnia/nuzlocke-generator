import { artFor } from "../appearance.ts";
import { groupName } from "../bench.ts";
import { benchIcons } from "../bench-icons.ts";
import { gameName } from "../games.ts";
import { duoFallen, duoRows, duoSwapped, fallen } from "../links.ts";
import type { Member, Run } from "../run.ts";
import { cardData, classic, type Theme } from "./theme.ts";
import { xml } from "./xml.ts";

// Both teams of a Soul Link in one image, split down the middle. Each row is a
// pair, so partners face each other across the line.
export type Duo = { mine: string; name: string; run: Run };
const fallenLimit = 8;
const luminance = (hex: string) =>
  [1, 3, 5].reduce((sum, at, i) => sum + parseInt(hex.slice(at, at + 2), 16) * [0.3, 0.59, 0.11][i], 0);
// The theme's base and text colors, darker one first. Untouched ones are plain black and white.
export function duoColors({ background, ink }: Theme) {
  if (background === classic.background && ink === classic.ink) return ["#000000", "#ffffff"];
  return [background, ink].sort((a, b) => luminance(a) - luminance(b));
}
export async function duoMarkup(
  run: Run,
  duo: Duo,
  t: Theme,
  embed: (url: string) => Promise<string>,
) {
  const other = duo.run;
  const rows = duoRows(run, other);
  const shown = new Set(rows.flatMap((r) => (r.theirs ? [r.theirs.id] : [])));
  const lost = duoFallen(run, other, shown);
  const swapped = duoSwapped(run, other);

  async function cell(owner: Run, m: Member | undefined, side: string) {
    if (!m) return `<div class="pokemon" data-side="${side}" data-empty="true"></div>`;
    const art = artFor(m.species, m.details);
    const url =
      t.art === "Sprites" ? undefined : t.art === "Portraits" ? art.portrait : art.illustration;
    const picture = url && (await embed(url));
    const src = picture || (await benchIcons([m], false))[0].src;
    const kind = !picture ? "pixel" : t.art === "Portraits" ? "photo" : "illustration";
    // The line already says who is linked. Stat tables don't fit a row.
    const data = cardData(owner, m, t.detail, t.fields.filter((f) => f !== "linkedTo"));
    const name = (t.fields.includes("mvp") && m.details?.mvp ? "★ " : "") + data.name;
    const facts = [
      t.fields.includes("dex") && data.dex,
      data.headline,
      t.fields.includes("types") && data.types,
      ...data.traits,
      ...data.sections.flat().map((s) => s.value),
      data.line,
    ].filter(Boolean);
    return `<div class="pokemon" data-member="${xml(m.id)}" data-side="${side}" data-slot="${m.slot}" data-species="${xml(m.species)}" data-level="${m.level}" ${m.details?.mvp ? 'data-mvp="true"' : ""} ${m.details?.shiny ? 'data-shiny="true"' : ""} ${fallen(owner, m) ? 'data-fallen="true"' : ""}>
      <div class="art"><img class="sprite ${kind}" src="${xml(src)}"/></div>
      <div class="info">${name ? `<div class="name">${xml(name)}</div>` : ""}${t.fields.includes("level") ? `<div class="level">Lv. ${m.level}</div>` : ""}${facts.length ? `<div class="detail">${xml(facts.join(" · "))}</div>` : ""}</div></div>`;
  }
  const party = await Promise.all(
    rows.map(async ({ mine, theirs, linked }) => {
      const ours = [run, mine] as const, yours = [other, theirs] as const;
      const [left, right] = swapped ? [yours, ours] : [ours, yours];
      return `<div class="pair">${await cell(...left, "black")}<span class="link"${linked ? "" : ' data-empty="true"'}></span>${await cell(...right, "white")}</div>`;
    }),
  );
  const strips = await Promise.all(
    lost.map(async (list, i) => {
      const icons = await benchIcons(list.slice(0, fallenLimit), true);
      const more = list.length - icons.length;
      return (
        icons
          .map((i) => `<img class="bench-sprite" data-member="${xml(i.member.id)}" alt="${xml(i.member.name)}" src="${xml(i.src)}" style="width:${i.width}px;height:${i.height}px"/>`)
          .join("") +
        (more > 0 ? `<span>+${more}</span>` : "") +
        (list.length ? `<span class="bench-label">${xml(groupName(i ? other : run, "fallen"))}</span>` : "")
      );
    }),
  );
  const heads = [
    [duo.mine, run],
    [duo.name, other],
  ].map(
    ([name, r]) =>
      `<div><div class="title">${xml(name as string)}</div><div class="game">${xml(t.title ? (r as Run).title : gameName(r as Run))}</div></div>`,
  );
  const sides = <T>(list: T[]) => (swapped ? list.toReversed() : list);
  return `<div xmlns="http://www.w3.org/1999/xhtml" class="result duo" data-count="${rows.length}">
    <div class="heading">${sides(heads).join("")}</div>
    <div class="party" style="--rows:${Math.max(1, rows.length)}">${party.join("") || `<div class="empty">${"<span>No Pokémon in party</span>".repeat(2)}</div>`}</div>
    ${lost.some((l) => l.length) ? `<div class="bench">${sides(strips).map((s) => `<div class="bench-group">${s}</div>`).join("")}</div>` : ""}</div>`;
}
