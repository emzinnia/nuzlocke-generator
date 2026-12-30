import { showTimeline, timelineImage, timelinePng } from "./themes/timeline.ts";
import { find } from "./editor-dom.ts";
import { displayMember } from "./game-schema.ts";
import { classic, type Theme } from "./themes/theme.ts";
import { showHiddenStats, visibleMember } from "./hidden-stats.ts";
import { timelineDefaults } from "./themes/timeline-style.ts";
import { themedPortrait } from "./themes/portrait.ts";
import { partyMembers } from "./utils/pokemon.ts";
import { gridPosition, squareCrop } from "./utils/layout.ts";
import { createRenderer, exportPng, type Scene, type Layer } from "./renderer/index.ts";
import type { Member, Run } from "./run.ts";
import { artFor } from "./appearance.ts";
import { bench, benchGroups } from "./bench.ts";
import { benchIcons } from "./bench-icons.ts";
import { regionAt, type Region } from "./themes/regions.ts";
import type { Duo } from "./themes/soul-link.ts";
import type { Source } from "./renderer/index.ts";

type Picture = {
  source: Source;
  width: number;
  height: number;
  pixel: boolean;
  crop?: ReturnType<typeof squareCrop>;
};
const loaded = new Map<string, Promise<Picture>>();

function picture(member: Member): Promise<Picture> {
  const { icon, portrait, width, height } = artFor(member.species, member.details);
  const fallback = { source: icon, width, height, pixel: true };
  if (!portrait) return Promise.resolve(fallback);
  const cached = loaded.get(portrait);
  if (cached) return cached;
  const request = fetch(portrait)
    .then(async (response) => {
      if (!response.ok) throw Error("Portrait unavailable");
      const source = await response.blob();
      const image = await createImageBitmap(source);
      const size = Math.min(image.width, image.height);
      const crop = squareCrop(image.width, image.height);
      image.close();
      return { source, width: size, height: size, pixel: false, crop };
    })
    .catch(() => {
      loaded.delete(portrait);
      return fallback;
    });
  loaded.set(portrait, request);
  return request;
}

const visibleParty = (members: Member[]) => partyMembers(members).filter((m) => !m.details?.hidden);
const metrics = document.createElement("canvas").getContext("2d")!;
async function portrait(run: Run, revision: number) {
  const { members } = run;
  const images: Record<string, Source> = {};
  const party = visibleParty(members);
  const pictures = await Promise.all(party.map(picture));
  // Champs, boxed and fallen Pokémon get a strip along the bottom; the team moves up
  // and shrinks a little to make room.
  const groups = benchGroups(run);
  const strip = groups.length > 0;
  const art = strip ? 260 : 300;
  const top = strip ? 44 : 80;
  const pitch = strip ? 430 : 490;
  const height = 1080 + pitch * Math.max(0, Math.ceil((party.at(-1)?.slot ?? 0) / 3) - 2);
  const regions: Region[] = [];
  const layers: Layer[] = [
    { id: "paper", kind: "rect", x: 0, y: 0, width: 1440, height, fill: "#ffffff" },
  ];
  for (const [index, member] of party.entries()) {
    const image = pictures[index];
    images[member.id] = image.source;
    const scale = art / Math.max(image.width, image.height);
    const width = Math.round(image.width * scale);
    const height = Math.round(image.height * scale);
    const { id, slot, level } = member;
    const name = (member.details?.mvp ? "★ " : "") + member.name;
    const { column, row } = gridPosition(slot - 1, 3);
    const center = 280 + 440 * column;
    const y = top + pitch * row;
    regions.push({ member: id, x: center - 208, y, width: 416, height: art + 138 });
    layers.push({
      id,
      kind: "image",
      asset: id,
      x: center - Math.floor(width / 2),
      y: y + Math.floor((art - height) / 2),
      width,
      height,
      radius: 14,
      sampling: image.pixel ? "pixel" : "smooth",
      crop: image.crop,
    });
    const label = {
      kind: "text",
      x: center - 208,
      width: 416,
      height: 58,
      align: "center",
      lineHeight: 54,
    } as const;
    let size = 42;
    do {
      metrics.font = "600 " + size + "px Arial";
      if (metrics.measureText(name).width <= 408) break;
      size -= 2;
    } while (size > 12);
    layers.push(
      {
        ...label,
        id: id + "-name",
        y: y + art + 24,
        font: "600 " + size + "px Arial",
        text: name,
        fill: "#22242b",
      },
      {
        ...label,
        id: id + "-level",
        y: y + art + 80,
        font: "34px Arial",
        text: "Lv. " + level,
        fill: "#737881",
      },
    );
  }
  if (!party.length)
    layers.push({
      kind: "text",
      id: "empty",
      text: "No Pokémon in party",
      x: 0,
      y: 520,
      width: 1440,
      height: 60,
      font: "36px Arial",
      lineHeight: 48,
      align: "center",
      fill: "#737881",
    });
  if (strip) await benchStrip(layers, regions, images, groups, height - 120);
  const scene: Scene = { revision, width: 1440, height, images, layers };
  return { scene, regions };
}

// One centered line: each group's name, then its sprites, then "+N".
async function benchStrip(
  layers: Layer[],
  regions: Region[],
  images: Record<string, Source>,
  list: ReturnType<typeof benchGroups>,
  y: number,
) {
  const step = 58;
  const label = "26px Arial";
  function shorten(name: string, limit: number) {
    metrics.font = label;
    if (metrics.measureText(name).width <= limit) return name;
    let text = [...name];
    while (metrics.measureText(text.join("") + "…").width > limit) text.pop();
    return text.join("").trimEnd() + "…";
  }
  const groups = await Promise.all(
    list.map(async (g) => ({ kind: g.kind, name: shorten(g.name, 170), more: g.more, icons: await benchIcons(g.members, g.gray) })),
  );
  metrics.font = label;
  const total = () =>
    groups.reduce(
      (sum, g) =>
        sum + Math.ceil(metrics.measureText(g.name).width) + 12 + g.icons.length * step + 16 +
        (g.more ? Math.ceil(metrics.measureText("+" + g.more).width) + 8 : 0),
      56 * (groups.length - 1),
    );
  // Box names can be long. The largest group gives up a sprite until the line fits.
  while (total() > 1400) {
    const largest = groups.reduce((a, b) => (b.icons.length > a.icons.length ? b : a));
    if (largest.icons.length < 2) break;
    largest.icons.pop();
    largest.more++;
  }
  let x = Math.round((1440 - total()) / 2);
  for (const [index, group] of groups.entries()) {
    const nameWidth = Math.ceil(metrics.measureText(group.name).width);
    layers.push({
      kind: "text", id: "bench-" + group.kind, text: group.name, x, y: y + 16, width: nameWidth + 4,
      height: 36, font: label, lineHeight: 32, align: "left", fill: "#737881",
    });
    x += nameWidth + 12;
    for (const { member, src, width, height } of group.icons) {
      const id = "bench-" + member.id;
      regions.push({ member: member.id, x, y, width: step, height: 56 });
      images[id] = src;
      // Sit each sprite on a shared baseline, centered in its step.
      layers.push({
        kind: "image", id, asset: id, x: x + Math.floor((step - width) / 2),
        y: y + 52 - height, width, height, sampling: "pixel",
      });
      x += step;
    }
    x += 16;
    if (group.more) {
      const text = "+" + group.more;
      const w = Math.ceil(metrics.measureText(text).width) + 4;
      layers.push({
        kind: "text", id: "bench-more-" + group.kind, text, x, y: y + 16, width: w, height: 36,
        font: label, lineHeight: 32, align: "left", fill: "#737881",
      });
      x += w + 4;
    }
    if (index < groups.length - 1) x += 56;
  }
}

// Timeline-only changes must never switch the Classic team to the themed renderer.
const original = (theme: Theme) => JSON.stringify({ ...classic, ...theme, ...timelineDefaults }) === JSON.stringify(classic);
async function themedPng(run: Run, theme: Theme, duo?: Duo) {
  const { canvas } = await themedPortrait(run, theme, duo);
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(Error("PNG failed")))),
  );
}

function displayRun(run: Run) {
  if (!run.strict && showHiddenStats()) return run;
  return { ...run, members: run.members.map((m) => visibleMember(m.slot ? displayMember(run, m) : m)) };
}

// The Soul Link layout needs a partner. Until there is one, or for a guest who
// can't see them, draw the same theme as a grid.
function arrange(theme: Theme, duo?: Duo): [Theme, Duo?] {
  if (theme.layout !== "Soul Link") return [theme];
  return duo ? [theme, { ...duo, run: displayRun(duo.run) }] : [{ ...theme, layout: "Grid" }];
}

export async function portraitPng(run: Run, style: Theme, partner?: Duo) {
  run = displayRun(run);
  const [theme, duo] = arrange(style, partner);
  return original(theme)
    ? (await exportPng((await portrait(run, run.revision)).scene)).blob
    : await themedPng(run, theme, duo);
}

export type ResultFace = "team" | "timeline";

export async function downloadPortrait(run: Run, theme: Theme, duo?: Duo, face: ResultFace = "team") {
  // Freeze the local team at click time, independent of scroll and preview zoom.
  const blob = face === "timeline" ? await timelinePng({ ...run, style: theme }) : await portraitPng(run, theme, duo);
  downloadFile(blob, face === "timeline" ? "nuzlocke-timeline.png" : "pokemon-red-team.png");
}

export function downloadFile(blob: Blob, filename: string) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function preview(container: HTMLElement, sizePortrait: (canvas: HTMLCanvasElement) => void, onFlip: (face: ResultFace) => void) {
  const toggle = find<HTMLButtonElement>("#flip-result");
  const download = find("#download");
  const teamTip = download.dataset.tooltip!;
  const viewport = find("#viewport");
  const history = find("#result-history");
  const sheet = find("#event-sheet").attachShadow({ mode: "open" });
  let face: ResultFace = "team";
  let latest: Run | undefined;
  let historyKey = "";
  async function refresh(run: Run) {
    const key = JSON.stringify([run.id, run.title, run.game, run.customGame, run.trainer, run.members,
      run.journal, run.boxes, run.style]);
    if (key === historyKey) return;
    historyKey = key;
    try {
      const image = await timelineImage(run);
      if (historyKey === key) showTimeline(sheet, image);
    } catch {
      if (historyKey !== key) return;
      sheet.textContent = "Timeline unavailable";
      historyKey = "";
    }
  }
  function flip(next: ResultFace) {
    if (face === next) return;
    face = next;
    const back = face === "timeline";
    if (back && latest) void refresh(latest);
    find("#result").classList.toggle("flipped", back);
    viewport.inert = back;
    history.inert = !back;
    find("#style-timeline").hidden = !back;
    onFlip(face);
    toggle.setAttribute("aria-pressed", String(back));
    toggle.querySelector("span")!.textContent = back ? "Team" : "Timeline";
    download.dataset.tooltip = back ? "Download timeline PNG" : teamTip;
    find("#export-error").hidden = true;
  }
  toggle.onclick = () => flip(face === "team" ? "timeline" : "team");

  const renderer = createRenderer();
  let revision = 0,
    previous = "";
  // Themed images are measured only once someone points at them.
  let regions: () => Region[] | Promise<Region[]> = () => [];
  async function draw(run: Run, style: Theme, partner?: Duo) {
    if (latest?.id !== run.id) {
      historyKey = "";
      history.scrollTop = 0;
      sheet.textContent = "Loading timeline…";
    }
    // Include gestures that are already visible but still waiting to sync.
    latest = { ...run, style };
    if (face === "timeline") void refresh(latest);
    run = displayRun(run);
    const [theme, duo] = arrange(style, partner);
    const { members } = run;
    const simple = original(theme);
    // The strip below the team changes with boxes and deaths too.
    const { champs, boxed, fallen } = bench(run);
    const benched = [champs, boxed, fallen].map((list) =>
      list.map(({ id, species, details: d }) => [id, species, d?.shiny, d?.egg, d?.form, d?.sprite, d?.gender]),
    );
    const key = simple
      ? JSON.stringify([
          benched,
          benchGroups(run).map((g) => g.name),
          visibleParty(members).map(({ id, species, name, level, slot, details: d }) => [
            id,
            species,
            name,
            level,
            slot,
            d?.mvp,
            d?.shiny,
            d?.egg,
            d?.form,
            d?.sprite,
          ]),
        ])
      : JSON.stringify([
          benched,
          run.boxes.map((b) => [b.id, b.name, b.style?.inheritFrom]),
          { ...theme, ...timelineDefaults },
          run.title,
          run.game,
          run.customGame,
          run.trainer,
          run.rules,
          visibleParty(members),
          run.journal,
          theme.sections?.some((name) => name === "boxes" || name === "fallen" || name === "record") && [run.boxes, run.members],
          duo && [run.partySize, duo.run.partySize, duo.mine, duo.name, duo.run.title, duo.run.game, duo.run.customGame, duo.run.members, duo.run.journal, duo.run.boxes],
          // A link set on any Pokémon can pair two in the image.
          duo && run.members.map((m) => [m.id, m.details?.linkedId]),
        ]);
    if (key === previous) return;
    previous = key;
    const current = ++revision;
    try {
      let canvas: HTMLCanvasElement;
      let next: typeof regions;
      if (simple) {
        const { scene, regions } = await portrait(run, current);
        const surface = await renderer;
        if (current !== revision) return;
        const frame = await surface.render(scene);
        if (current !== revision || frame.status === "stale") return;
        canvas = surface.canvas;
        next = () => regions;
      } else {
        const image = await themedPortrait(run, theme, duo);
        if (current !== revision) return;
        canvas = image.canvas;
        let measured: Promise<Region[]> | undefined;
        next = () => (measured ??= image.regions().catch(() => []));
      }
      regions = next;
      canvas.dataset.design = theme.design;
      const list = (r: Run) =>
        visibleParty(r.members).map((m) => m.name + " Lv. " + m.level).join(", ");
      const summary = duo ? `${duo.mine}: ${list(run)}. ${duo.name}: ${list(duo.run)}` : list(run);
      canvas.setAttribute("role", "img");
      canvas.setAttribute("aria-label", summary || "Empty party");
      sizePortrait(canvas);
      if (canvas.parentElement !== container) container.replaceChildren(canvas);
    } catch {
      if (current !== revision) return;
      previous = "";
      regions = () => [];
      container.textContent = "Team preview unavailable";
    }
  }
  // The Pokémon drawn at a point on the screen.
  async function memberAt({ clientX, clientY }: { clientX: number; clientY: number }) {
    const canvas = container.querySelector("canvas");
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const scale = canvas.width / rect.width;
    const x = (clientX - rect.left) * scale;
    const y = (clientY - rect.top) * scale;
    return regionAt(await regions(), x, y, 6 * scale);
  }
  return { draw, memberAt, flip, get face() { return face; } };
}
