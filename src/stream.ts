import { displayMember } from "./game-schema.ts";
import { ApiError, object, streamActions } from "./api.ts";
import { partyLimit, partySize } from "./utils/pokemon.ts";
import { classic, fonts, isTheme, type Theme } from "./themes/theme.ts";
import { xml } from "./themes/xml.ts";
import { initial, type Run, type Member } from "./run.ts";

export const layouts = {
  strip: { name: "Party strip", width: 1920, height: 270, columns: 6 },
  side: { name: "Side panel", width: 720, height: 1080, columns: 1 },
  break: { name: "Intermission", width: 1920, height: 1080, columns: 3 },
};
export type StreamAction = (typeof streamActions)[number];
export function streamTheme({
  background,
  card,
  ink,
  accent,
  font,
  art,
  gap,
  radius,
  design,
}: Theme) {
  return { background, card, ink, accent, font, art, gap, radius, design };
}
export function streamDefaults(theme: Theme = classic) {
  return {
    layout: "strip" as keyof typeof layouts,
    names: false,
    levels: false,
    tiles: true,
    transparent: true,
    theme: streamTheme(theme),
  };
}
export type StreamConfig = ReturnType<typeof streamDefaults>;
export function validateStream(input: unknown): StreamConfig {
  object(input, Object.keys(streamDefaults()));
  const { layout, theme, names, levels, tiles, transparent } = input;
  object(theme, Object.keys(streamTheme(classic)));
  if (
    typeof layout !== "string" ||
    !Object.hasOwn(layouts, layout) ||
    ![names, levels, tiles, transparent].every((v) => typeof v === "boolean") ||
    Object.keys(theme).length !== Object.keys(streamTheme(classic)).length ||
    !isTheme({ ...classic, ...theme })
  )
    throw new ApiError("Invalid stream configuration.", 422);
  return input as StreamConfig;
}

// Resolve only the visible slots. Test always uses the bundled demo party.
export function slots(run: Run, sample = false) {
  const members: (Member | null)[] = Array(sample ? partySize : partyLimit(run)).fill(null);
  const roster = sample ? initial().members : run.members;
  for (const member of roster)
    if (member.slot && !member.details?.hidden)
      members[member.slot - 1] = displayMember(run, member);
  return members;
}
export type Picture = { src: string; pixel: boolean };
export function picture(
  art: { icon: string; portrait?: string; illustration?: string },
  kind: Theme["art"],
): Picture {
  const url =
    kind === "Portraits" ? art.portrait : kind === "Illustrations" ? art.illustration : undefined;
  return { src: url || art.icon, pixel: !url };
}

// A self-contained, static image is the entire audience payload. No records,
// external resources, user CSS, editor identifiers or run-wide revision.
export function streamImage(
  config: StreamConfig,
  members: (Member | null)[],
  images: (Picture | null)[],
) {
  const { layout, names, levels, tiles, transparent, theme: t } = config;
  const { width, height, columns: usual } = layouts[layout];
  const side = layout === "side",
    big = layout === "break";
  // Keep the OBS source dimensions stable. Fit larger parties in additional tracks.
  const count = members.length;
  const columns = count <= partySize ? Math.min(usual, count) :
    side ? Math.ceil(count / 10) : big ? Math.ceil(Math.sqrt(count * 1.5)) : Math.ceil(count / Math.ceil(count / 10));
  const rows = Math.ceil(count / columns);
  const scale = Math.min(1, usual / columns, (partySize / usual) / rows);
  const gap = Math.round(t.gap * (side ? 0.6 : big ? 1.4 : 1) * scale);
  const size = Math.round((big ? 54 : side ? 44 : 34) * scale);
  const outline = tiles ? "none" : "0 2px 5px " + t.card + ",0 0 3px " + t.card;
  const cards = members
    .map((m, i) => {
      const art = images[i];
      if (!m || !art) return "<div/>";
      const label = names ? "<strong>" + xml(m.name) + "</strong>" : "";
      const level = levels ? "<span>Lv. " + m.level + "</span>" : "";
      return (
        '<div class="slot"><img src="' +
        art.src +
        '" class="' +
        (art.pixel ? "sprite" : "art") +
        '"/>' +
        (names || levels ? '<div class="caption">' + label + level + "</div>" : "") +
        "</div>"
      );
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <foreignObject width="100%" height="100%">
    <div xmlns="http://www.w3.org/1999/xhtml" class="party">
      <style>
      * { box-sizing:border-box; min-width:0; min-height:0 }
      .party { display:grid; width:100%; height:100%; padding:${gap}px; gap:${gap}px;
        grid-template-columns:repeat(${columns},1fr); grid-template-rows:repeat(${rows},1fr);
        background:${transparent ? "transparent" : t.background}; color:${t.ink};
        font:700 ${size}px/1.2 ${fonts[t.font]}; text-shadow:${outline} }
      .slot { display:flex; flex-direction:${side ? "row" : "column"}; align-items:center; justify-content:center;
        overflow:hidden; padding:${Math.round((side ? 8 : 14) * scale)}px; border-radius:${t.radius}px;
        ${tiles ? "background:" + t.card + ";border-" + (side ? "left" : "bottom") + ":" + Math.round(7 * scale) + "px solid " + t.accent : ""} }
      img { width:${side && (names || levels) ? "31%" : "100%"}; height:100%; object-fit:contain; flex:1 }
      .sprite { image-rendering:pixelated }
      .art { border-radius:${t.radius}px }
      .caption { display:flex; align-items:center; gap:0.34em; width:${side ? "69%" : "100%"}; flex:none;
        padding:${side ? "0 0.4em" : "0.24em 0 0"}; justify-content:${side && names ? "space-between" : "center"} }
      strong { white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
      span { flex:none; font-size:${names ? "0.72em" : "1em"}; white-space:nowrap;
        ${tiles ? "background:" + t.accent + "24;padding:0.12em 0.36em;border-radius:0.4em" : ""} }
      </style>${cards}
    </div></foreignObject></svg>`;
}
