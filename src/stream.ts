import { displayMember } from "./game-schema.ts";
import { ApiError, object, streamActions } from "./api.ts";
import { partyLimit, partySize } from "./utils/pokemon.ts";
import { classic, fonts, isTheme, type Theme } from "./themes/theme.ts";
import { xml } from "./themes/xml.ts";
import { initial, type Run, type Member } from "./run.ts";
import { scoreStrip, type Score } from "./stream-progress.ts";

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
const extras = { badges: false, cap: false, deaths: false, catches: false, memorial: false, alerts: false };
export function streamDefaults(theme: Theme = classic) {
  return {
    layout: "strip" as keyof typeof layouts,
    names: false,
    levels: false,
    tiles: true,
    transparent: true,
    ...extras,
    delay: 0,
    theme: streamTheme(theme),
  };
}
export type StreamConfig = ReturnType<typeof streamDefaults>;
export function validateStream(input: unknown): StreamConfig {
  object(input, Object.keys(streamDefaults()));
  const { layout, theme, names, levels, tiles, transparent, delay = 0 } = input;
  object(theme, Object.keys(streamTheme(classic)));
  if (
    typeof layout !== "string" ||
    !Object.hasOwn(layouts, layout) ||
    ![names, levels, tiles, transparent].every((v) => typeof v === "boolean") ||
    Object.keys(extras).some((k) => k in input && typeof input[k] !== "boolean") ||
    typeof delay !== "number" || !Number.isInteger(delay) || delay < 0 || delay > 120 ||
    Object.keys(theme).length !== Object.keys(streamTheme(classic)).length ||
    !isTheme({ ...classic, ...theme })
  )
    throw new ApiError("Invalid stream configuration.", 422);
  return { ...extras, ...input, delay } as StreamConfig;
}

export type OutputMode = "hidden" | "test" | "live" | "held";
// Validate the same source transitions for a local Browser Source and an owner's capture window.
export function nextOutput(
  run: Run,
  current: { version: number; mode: OutputMode; config: StreamConfig | null } | undefined,
  input: unknown,
) {
  object(input, ["action", "version", "revision", "config"]);
  const { version, revision } = input;
  const action = input.action as StreamAction;
  if (!streamActions.includes(action)) throw new ApiError("Unknown stream action.");
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 0)
    throw new ApiError("Supply the stream version.", 428);
  if (version !== (current?.version ?? 0))
    throw new ApiError("Stream changed. Refresh before applying.", 409);
  if (run.deleted) throw new ApiError("Restore the run first.", 409);
  if (["live", "resume"].includes(action) && revision !== run.revision)
    throw new ApiError("Run changed. Check the preview again.", 409);
  const edit = ["configure", "live", "test"].includes(action);
  if (!edit && (!current?.config || "config" in input))
    throw new ApiError("Expected an existing source and no configuration.");
  const config = validateStream(edit ? input.config : current?.config);
  if ((action === "hold" && current?.mode !== "live") ||
      (action === "configure" && current && current.mode !== "hidden"))
    throw new ApiError("Unavailable stream action.", 409);
  const mode = ({
    configure: "hidden", live: "live", test: "test", hold: "held",
    resume: "live", hide: "hidden", rotate: "hidden",
  } as const)[action];
  return { version: version + 1, mode, config };
}

// Resolve only the visible slots. Test always uses the bundled demo party.
export function slots(run: Run, sample = false) {
  const members: (Member | null)[] = Array(sample ? partySize : partyLimit(run)).fill(null);
  const source = sample ? initial() : run;
  const roster = source.members;
  for (const member of roster)
    if (member.slot && !member.details?.hidden)
      members[member.slot - 1] = displayMember(source, member);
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
  score?: Score,
) {
  const { layout, names, levels, tiles, transparent, theme: t } = config;
  const { width, height, columns: usual } = layouts[layout];
  const side = layout === "side",
    big = layout === "break";
  const strip = score && score.cells.length ? scoreStrip(score, config) : null;
  // Keep the OBS source dimensions stable. Fit larger parties in additional tracks.
  const count = members.length;
  const columns = count <= partySize ? Math.min(usual, count) :
    side ? Math.ceil(count / 10) : big ? Math.ceil(Math.sqrt(count * 1.5)) : Math.ceil(count / Math.ceil(count / 10));
  const rows = Math.ceil(count / columns);
  const scale = Math.min(1, usual / columns, (partySize / usual) / rows);
  const spacing = Math.round(t.gap * (side ? 0.6 : big ? 1.4 : 1) * scale);
  const gap = strip ? Math.min(spacing, side ? 24 : big ? 48 : 14) : spacing;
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
        grid-template-columns:repeat(${columns},1fr); grid-template-rows:repeat(${rows},1fr)${strip ? " " + strip.height + "px" : ""};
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
      ${strip?.css ?? ""}</style>${cards}${strip?.html ?? ""}
    </div></foreignObject></svg>`;
}
