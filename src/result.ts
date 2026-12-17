import { createRenderer, exportPng, type Scene, type Layer } from "./renderer/index.ts";
import type { Member, Run } from "./run.ts";
import pidgey from "./img/pidgey.jpg";
import bulbasaur from "./img/bulbasaur.jpg";
import rattata from "./img/rattata.jpg";
import pikachu from "./img/pikachu.jpg";
import butterfree from "./img/butterfree.jpg";
import geodude from "./img/geodude.jpg";

const images = { pidgey, bulbasaur, rattata, pikachu, butterfree, geodude };
const sizes: Record<string, [number, number]> = {
  pidgey: [350, 350],
  bulbasaur: [482, 500],
  rattata: [474, 500],
  pikachu: [420, 371],
  butterfree: [500, 389],
  geodude: [500, 388],
};

const metrics = document.createElement("canvas").getContext("2d")!;
function portrait(members: Member[], revision: number): Scene {
  const layers: Layer[] = [
    { id: "paper", kind: "rect", x: 0, y: 0, width: 1440, height: 1080, fill: "#ffffff" },
  ];
  for (const member of members) {
    if (!member.slot) continue;
    const { id, name, slot, level } = member;
    const center = 280 + 440 * ((slot - 1) % 3);
    const y = 80 + 490 * Math.floor((slot - 1) / 3);
    const [width, height] = sizes[id];
    const side = Math.min(width, height);
    layers.push({
      id,
      kind: "image",
      asset: id,
      x: center - 150,
      y,
      width: 300,
      height: 300,
      radius: 14,
      crop: {
        x: Math.floor((width - side) / 2),
        y: Math.floor((height - side) / 2),
        width: side,
        height: side,
      },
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
  if (!members.some((m) => m.slot))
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

export async function downloadPortrait(run: Run) {
  // Freeze the local team at click time, independent of scroll and preview zoom.
  const { blob } = await exportPng(portrait(run.members, run.revision));
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = "pokemon-red-team.png";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function preview(container: HTMLElement) {
  const renderer = createRenderer();
  let revision = 0,
    previous = "";
  return async (members: Member[]) => {
    const key = JSON.stringify(members);
    if (key === previous) return;
    previous = key;
    const scene = portrait(members, ++revision);
    try {
      const surface = await renderer;
      const frame = await surface.render(scene);
      if (frame.status === "stale") return;
      const canvas = surface.canvas;
      const summary = members
        .filter((m) => m.slot)
        .sort((a, b) => a.slot - b.slot)
        .map((m) => m.name + " Lv. " + m.level)
        .join(", ");
      canvas.setAttribute("role", "img");
      canvas.setAttribute("aria-label", summary || "Empty party");
      if (canvas.parentElement !== container) container.replaceChildren(canvas);
    } catch {
      previous = "";
      container.textContent = "Team preview unavailable";
    }
  };
}
