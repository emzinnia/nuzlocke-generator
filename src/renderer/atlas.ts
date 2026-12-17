import type { Bounds, Layer, Scene } from "./scene.ts";
import { paint, type Resources } from "./raster.ts";

type Slot = Bounds & { index: number };
type Layout = { width: number; height: number; slots: Slot[] };
export type Page = Layout & {
  surface: HTMLCanvasElement;
  instances: Float32Array<ArrayBuffer>;
  uploads: Bounds[];
};

// Keep pages contiguous in painter order so overlapping transparent layers never reorder.
// A layer larger than the shelf size gets a page of its own.
export function pack(layers: readonly Layer[], limit = 2048): Layout[] {
  const pages: Layout[] = [];
  let page: Layout | undefined;
  let x = 0,
    y = 0;
  for (const [index, { width, height }] of layers.entries()) {
    if (page && x + width > limit) {
      x = 0;
      y = page.height;
    }
    if (!page || width > limit || y + height > limit) {
      page = { width: 0, height: 0, slots: [] };
      pages.push(page);
      x = y = 0;
    }
    page.slots.push({ x, y, width, height, index });
    x += width;
    page.width = Math.max(page.width, x);
    page.height = Math.max(page.height, y + height);
    if (width > limit || height > limit) page = undefined;
  }
  return pages;
}

function newPage(layout: Layout): Page {
  const surface = document.createElement("canvas");
  surface.width = layout.width;
  surface.height = layout.height;
  return { ...layout, surface, instances: new Float32Array(layout.slots.length * 8), uploads: [] };
}

// Position is carried by the quad. Only changes to its pixels invalidate the tile.
export function samePixels(
  a: Layer,
  b: Layer,
  scene: Scene,
  previous: Scene,
  fontsChanged: boolean,
) {
  if (
    a.kind !== b.kind ||
    a.opacity !== b.opacity ||
    a.radius !== b.radius ||
    a.width !== b.width ||
    a.height !== b.height
  )
    return false;
  if (a.kind === "image" && b.kind === "image") {
    return (
      scene.images?.[a.asset] === previous.images?.[b.asset] &&
      a.sampling === b.sampling &&
      a.crop?.x === b.crop?.x &&
      a.crop?.y === b.crop?.y &&
      a.crop?.width === b.crop?.width &&
      a.crop?.height === b.crop?.height
    );
  }
  if (a.kind === "text" && b.kind === "text")
    return (
      !fontsChanged &&
      a.font === b.font &&
      a.lineHeight === b.lineHeight &&
      a.text === b.text &&
      a.align === b.align &&
      a.fill === b.fill
    );
  if (a.kind === "path" && b.kind === "path") return a.d === b.d && a.fill === b.fill;
  return a.kind === "rect" && b.kind === "rect" && a.fill === b.fill;
}

export class Atlas {
  pages: Page[] = [];
  private previous?: Scene;

  update(scene: Scene, resources: Resources, fontsChanged: boolean) {
    const previous = this.previous;
    const resized =
      !previous ||
      scene.layers.length !== previous.layers.length ||
      scene.layers.some(
        ({ width, height }, i) =>
          width !== previous.layers[i].width || height !== previous.layers[i].height,
      );
    if (resized) {
      this.dispose();
      this.pages = pack(scene.layers).map(newPage);
    }
    let rasterized = 0;
    for (const page of this.pages) {
      const ctx = page.surface.getContext("2d");
      if (!ctx) throw new Error("Cannot create texture page");
      const v = page.instances;
      page.uploads.length = 0;
      let offset = 0;
      for (const slot of page.slots) {
        const { index, x, y, width, height } = slot;
        const layer = scene.layers[index];
        if (
          resized ||
          !previous ||
          !samePixels(layer, previous.layers[index], scene, previous, fontsChanged)
        ) {
          ctx.clearRect(x, y, width, height);
          paint(ctx, scene, resources, layer, x, y);
          page.uploads.push(slot);
          rasterized++;
        }
        // Clip-space rectangle followed by the corresponding normalized texture rectangle.
        v[offset++] = (2 * layer.x) / scene.width - 1;
        v[offset++] = 1 - (2 * layer.y) / scene.height;
        v[offset++] = (2 * width) / scene.width;
        v[offset++] = (-2 * height) / scene.height;
        v[offset++] = x / page.width;
        v[offset++] = y / page.height;
        v[offset++] = width / page.width;
        v[offset++] = height / page.height;
      }
      if (resized || page.uploads.length > 16) {
        page.uploads = [{ x: 0, y: 0, width: page.width, height: page.height }];
      }
    }
    this.previous = scene;
    return { resized, rasterized };
  }

  dispose() {
    for (const page of this.pages) page.surface.width = page.surface.height = 0;
    this.pages = [];
    this.previous = undefined;
  }
}
