import { artFor } from "../appearance.ts";
import { bench, groupName, lostMembers } from "../bench.ts";
import { benchIcons } from "../bench-icons.ts";
import { searchKey } from "../utils/pokemon.ts";
import { gameName, games } from "../games.ts";
import { fieldSprite } from "../profile-sprites.ts";
import { record } from "../record.ts";
import type { Member, Run } from "../run.ts";
import { runStats } from "../run-stats.ts";
import { controlColors } from "../utils/color.ts";
import { badges, rules, storedAttributes, trainer } from "./sections.ts";
import type { cardData, Theme } from "./theme.ts";
import type { EmeraldArt } from "./portrait.ts";
import { xml } from "./xml.ts";

const origins = new Map(Object.values(games).map((g) => [searchKey(g.name), g.color]));
type Embed = (url: string, limit?: number) => Promise<string>;
type Data = ReturnType<typeof cardData>;

// Keep the type behind the text solid so the foreground contrasts with it.
function colors(types: string, palette: Record<string, string>) {
  const [first, second = first] = types.split(" / ").map((name) => {
    const key = Object.keys(palette).find((c) => c.toLowerCase() === name.toLowerCase());
    return key ? palette[key] : "#888888";
  });
  return `--first:${first};--second:${second};--on-type:${controlColors(second).ink}`;
}

export async function reportCard(
  m: Member, t: Theme, data: Data,
  { src, kind, name, moves, icon, palette, artVars }: {
    src: string; kind: string; name: string; moves: string; icon: string; artVars: string; palette: Record<string, string>;
  },
  embed: Embed, facts: (data: Data) => string, emerald?: EmeraldArt,
) {
  const { dex, types, headline, line } = data;
  const shown = t.fields;
  const fields = new Map(data.sections.flat().map(({ key, value }) => [key, value]));
  const pictures = new Map<string, string>();
  for (const key of ["item", "ball"] as const) {
    const text = fields.get(key);
    const url = text && (emerald?.item(text) ?? fieldSprite(key, text));
    const image = url && await embed(url);
    if (image) pictures.set(key, `<img class="${key}" alt="${xml(text!)}" src="${xml(image)}"/>`);
  }
  const met = fields.get("met");
  const level = fields.get("metLevel");
  const caught = [met && "Met in " + met, level && (met ? "from Lv. " : "Met at Lv. ") + level].filter(Boolean).join(", ");
  const nature = fields.get("nature");
  const detail = [
    shown.includes("types") && types, caught, nature && nature + " nature", fields.get("ability"), line,
  ].filter((s): s is string => !!s);
  const used = new Set(["met", "metLevel", "nature", "ability", ...pictures.keys()]);
  if (moves) used.add("moves");
  const other = facts({ ...data, sections: data.sections.map((group) => group.filter((f) => !used.has(f.key))) });
  const summary = headline.split(" · ").map((part) => part === "Male" ? "♂" : part === "Female" ? "♀" : part).join(" ");
  const identity = [shown.includes("dex") && dex, summary, shown.includes("level") && "Lv. " + m.level].filter(Boolean).join(" ");
  const mini = kind !== "pixel" && t.design !== "Journey" ? `<img class="mini" src="${xml(icon)}"/>` : "";
  return `<div class="pokemon" data-member="${xml(m.id)}" data-slot="${m.slot}" data-species="${xml(m.species)}" data-name="${xml(m.name)}" data-types="${xml(types)}" data-level="${m.level}" style="${colors(types, palette)}${artVars}">
    <div class="art"><img class="sprite ${kind}" src="${xml(src)}"/>${mini}${[...pictures.values()].join("")}</div>
    <div class="info"><span class="name">${xml(name)}</span> <span class="level">${xml(identity)}</span>
    ${detail.map((s) => `<div class="detail">${xml(s)}</div>`).join("")}</div>
    ${moves ? `<div class="moves" data-field="moves">${moves}</div>` : ""}${other}</div>`;
}

function stats(run: Run) {
  // Keep hidden members out of cause rankings as well as totals.
  const visible = { ...run, members: run.members.filter((m) => !m.details?.hidden) };
  const { types, causes } = runStats(visible);
  const rows = record(visible);
  for (const [label, list] of [["Most common causes", causes], ["Most common types", types]] as const) {
    if (list.length) rows.push([label, list.slice(0, 5).map(({ name, count }) => name + " (" + count + ")").join(", ")]);
  }
  return `<div class="record"><div class="section-title">Stats</div>${rows.map(([label, n]) => `<div><b>${xml(label)}:</b> ${xml(String(n))}</div>`).join("")}</div>`;
}

async function storage(run: Run, t: Theme, embed: Embed, emerald?: EmeraldArt) {
  const { boxed, champs } = bench(run);
  const lost = lostMembers(run);
  const groups = [
    ["boxed", boxed], ["fallen", lost.map((entry) => entry.member)], ["champs", champs],
  ] as const;
  const blocks: string[] = [];
  for (const [kind, members] of groups) {
    const dead = kind === "fallen";
    if (!members.length || !t.sections?.includes(dead ? "fallen" : "boxes")) continue;
    const iconSize = 32;
    const icons = await benchIcons(members, dead, iconSize, emerald?.boxSprite);
    const portraits = !emerald && dead && t.design === "Journey";
    const tiles: string[] = [];
    for (let i = 0; i < icons.length; i += 16) {
      tiles.push(...await Promise.all(icons.slice(i, i + 16).map(async ({ member: m, src, width, height }, j) => {
        const { step, cause } = dead ? lost[i + j] : { step: "", cause: "" };
        const url = portraits && artFor(m.species, m.details).portrait;
        const image = url && await embed(url, 144);
        // Fit boxed and fallen sprites into equal squares. Champs keep their integer zoom.
        const w = kind === "champs" ? width : iconSize;
        const h = kind === "champs" ? height : iconSize;
        const art = image ? `<img class="memorial" src="${xml(image)}"/>` :
          `<img class="bench-sprite" src="${xml(src)}" style="width:${w}px;height:${h}px"/>`;
        const compact = kind === "champs" || (dead && t.design === "Generations" && !cause && !step);
        const start = dead && m.details?.metLevel;
        const levels = start ? "Levels " + start + "–" + m.level : "Lv. " + m.level;
        const text = compact ? "" : `<div><b>${xml(m.name || m.species)}</b> ${xml(levels)}
          <div>${xml([step, cause].filter(Boolean).join(" · "))}</div></div>`;
        const origin = origins.get(searchKey(m.details?.origin || "")) ?? games[run.game].color;
        return `<div style="--origin:${origin}" class="stored-pokemon${compact ? " compact" : ""}" ${storedAttributes(m)}><i>${art}</i>${text}</div>`;
      })));
    }
    const name = groupName(run, kind, members);
    blocks.push(`<div class="${kind}"><div class="section-title">${xml(name)} (${members.length})</div><div class="stored">${tiles.join("")}</div></div>`);
  }
  return blocks.join("");
}

async function photo(src: string) {
  if (!src) return "";
  const image = new Image();
  image.src = src;
  try {
    await image.decode();
    return `<img class="snapshot" src="${xml(src)}" style="aspect-ratio:${image.naturalWidth}/${image.naturalHeight}"/>`;
  } catch {
    return "";
  }
}

export async function report(run: Run, t: Theme, cards: string, embed: Embed, emerald?: EmeraldArt, headerOnly = false) {
  const has = (name: NonNullable<Theme["sections"]>[number]) => t.sections?.includes(name);
  const game = gameName(run);
  const heading = t.title ? `<div class="heading"><span class="game">${xml(game)}</span>${game === run.title ? "" : `<div class="title">${xml(run.title)}</div>`}</div>` : "";
  const profile = heading + (has("trainer") ? await trainer(run, embed, emerald) : "") + (has("badges") ? await badges(run, embed, emerald) : "");
  const list = has("rules") ? rules(run) : "";
  const numbers = has("record") ? stats(run) : "";
  const snapshot = await photo(t.photo ?? "");
  const side = t.aside !== "Top";
  const withTrainer = t.rules === "Trainer";
  const about = (side ? snapshot : "") + (profile ? `<div class="profile${t.band ? " band" : ""}">${profile}</div>` : "")
    + (withTrainer ? list + numbers : "");
  const sidebar = side && !!about;
  const bottom = (t.rules === "Below" ? list : "") + (withTrainer ? "" : numbers);
  const team = headerOnly ? snapshot : (side ? "" : snapshot) + (t.rules === "Above" ? list : "") +
    `<div class="party">${cards || '<div class="empty">No Pokémon in party</div>'}</div>` + await storage(run, t, embed, emerald)
    + (bottom ? `<div class="bottom">${bottom}</div>` : "");
  const columns = Math.max(1, Math.min(t.layout === "Rows" ? 2 : 3,
    Math.floor((t.width! * (sidebar ? (t.design === "Journey" ? 0.76 : 0.64) : 1) + t.gap) / (372 + t.gap))));
  const content = `<div xmlns="http://www.w3.org/1999/xhtml" class="result ${t.design.toLowerCase()} ${sidebar ? "aside-" + t.aside!.toLowerCase() : "top"}" data-game="${xml(game)}" data-title="${xml(run.title)}">
    ${about ? `<div class="about">${about}</div>` : ""}<div class="team">${team}</div></div>`;
  return { content, columns };
}
