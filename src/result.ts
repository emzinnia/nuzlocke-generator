import { displayMember } from "./game-schema.ts";
import { classic, type Theme } from "./themes/theme.ts";
import { themedPortrait } from "./themes/portrait.ts";
import { partyMembers } from "./utils/pokemon.ts";
import { gridPosition, squareCrop } from "./utils/layout.ts";
import { createRenderer, exportPng, type Scene, type Layer } from "./renderer/index.ts";
import type { Member, Run } from "./run.ts";
import { artFor } from "./appearance.ts";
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
async function portrait(members: Member[], revision: number): Promise<Scene> {
  const images: Record<string, Source> = {};
  const party = visibleParty(members);
  const pictures = await Promise.all(party.map(picture));
  const layers: Layer[] = [
    { id: "paper", kind: "rect", x: 0, y: 0, width: 1440, height: 1080, fill: "#ffffff" },
  ];
  for (const [index, member] of party.entries()) {
    const image = pictures[index];
    images[member.id] = image.source;
    const scale = 300 / Math.max(image.width, image.height);
    const width = Math.round(image.width * scale);
    const height = Math.round(image.height * scale);
    const { id, slot, level } = member;
    const name = (member.details?.mvp ? "★ " : "") + member.name;
    const { column, row } = gridPosition(slot - 1, 3);
    const center = 280 + 440 * column;
    const y = 80 + 490 * row;
    layers.push({
      id,
      kind: "image",
      asset: id,
      x: center - Math.floor(width / 2),
      y: y + Math.floor((300 - height) / 2),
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
        y: y + 324,
        font: "600 " + size + "px Arial",
        text: name,
        fill: "#22242b",
      },
      {
        ...label,
        id: id + "-level",
        y: y + 380,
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
  return { revision, width: 1440, height: 1080, images, layers };
}

const original = (theme: Theme) => JSON.stringify(theme) === JSON.stringify(classic);
async function themedPng(run: Run, theme: Theme) {
  const canvas = await themedPortrait(run, theme);
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(Error("PNG failed")))),
  );
}

function displayRun(run: Run) {
  if (!run.strict) return run;
  return { ...run, members: run.members.map((m) => (m.slot ? displayMember(run, m) : m)) };
}

export async function portraitPng(run: Run, theme: Theme) {
  run = displayRun(run);
  return original(theme)
    ? (await exportPng(await portrait(run.members, run.revision))).blob
    : await themedPng(run, theme);
}

export async function downloadPortrait(run: Run, theme: Theme) {
  // Freeze the local team at click time, independent of scroll and preview zoom.
  const blob = await portraitPng(run, theme);
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = "pokemon-red-team.png";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function preview(container: HTMLElement, sizePortrait: (canvas: HTMLCanvasElement) => void) {
  const renderer = createRenderer();
  let revision = 0,
    previous = "";
  return async (run: Run, theme: Theme) => {
    run = displayRun(run);
    const { members } = run;
    const simple = original(theme);
    const key = simple
      ? JSON.stringify(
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
        )
      : JSON.stringify([
          theme,
          run.title,
          run.game,
          run.customGame,
          run.trainer,
          visibleParty(members),
          run.journal,
        ]);
    if (key === previous) return;
    previous = key;
    const current = ++revision;
    try {
      let canvas: HTMLCanvasElement;
      if (simple) {
        const scene = await portrait(members, current);
        const surface = await renderer;
        if (current !== revision) return;
        const frame = await surface.render(scene);
        if (current !== revision || frame.status === "stale") return;
        canvas = surface.canvas;
      } else {
        canvas = await themedPortrait(run, theme);
        if (current !== revision) return;
      }
      canvas.dataset.design = theme.design;
      const summary = visibleParty(members)
        .map((m) => m.name + " Lv. " + m.level)
        .join(", ");
      canvas.setAttribute("role", "img");
      canvas.setAttribute("aria-label", summary || "Empty party");
      sizePortrait(canvas);
      if (canvas.parentElement !== container) container.replaceChildren(canvas);
    } catch {
      if (current !== revision) return;
      previous = "";
      container.textContent = "Team preview unavailable";
    }
  };
}
