import type { Scene, Source, Layer, Font } from "./scene.ts";

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

async function bytes(source: Source, signal?: AbortSignal) {
  if (typeof source !== "string") return source;
  const response = await fetch(source, { mode: "cors", signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.blob();
}

async function fontFace(font: Font, signal?: AbortSignal) {
  try {
    const data = await (await bytes(font.source, signal)).arrayBuffer();
    return await new FontFace(font.family, data, {
      weight: font.weight ?? "normal",
      style: font.style ?? "normal",
    }).load();
  } catch (error) {
    throw new Error(`Cannot load font: ${font.family}`, { cause: error });
  }
}

export function sameFonts(a: readonly Font[] = [], b: readonly Font[] = []) {
  return (
    a.length === b.length &&
    a.every(
      (f, i) =>
        f.source === b[i].source &&
        f.family === b[i].family &&
        f.weight === b[i].weight &&
        f.style === b[i].style,
    )
  );
}

// An asset pool belongs to a single preview or frozen export. Updates are serialized.
export class Resources {
  private bitmaps = new Map<Source, ImageBitmap>();
  private faces: FontFace[] = [];
  private specs: readonly Font[] = [];
  private fonts =
    typeof document === "undefined"
      ? (globalThis as unknown as { fonts: FontFaceSet }).fonts
      : document.fonts;

  async prepare(scene: Scene, signal?: AbortSignal) {
    const fonts = scene.fonts ?? [];
    const changed = !sameFonts(fonts, this.specs);
    const wanted = new Map<Source, string>();
    for (const [name, source] of Object.entries(scene.images ?? {})) wanted.set(source, name);
    const additions = new Map<Source, ImageBitmap>();
    const pending = Array.from(wanted).filter(([s]) => !this.bitmaps.has(s));
    // Bound simultaneous image decodes for large rosters.
    const jobs = Array.from({ length: Math.min(8, pending.length) }, async () => {
      while (pending.length && !signal?.aborted) {
        const [source, name] = pending.pop()!;
        try {
          additions.set(source, await createImageBitmap(await bytes(source, signal)));
        } catch (error) {
          throw new Error(`Cannot load image: ${name}`, { cause: error });
        }
      }
    });
    let faces: FontFace[] = [];
    if (changed)
      jobs.push(
        Promise.all(fonts.map((font) => fontFace(font, signal))).then((loaded) => {
          faces = loaded;
        }),
      );
    const results = await Promise.allSettled(jobs);
    const failure = results.find((r) => r.status === "rejected");
    if (failure || signal?.aborted) {
      for (const image of additions.values()) image.close();
      if (failure) throw failure.reason;
      return false;
    }
    for (const [source, image] of additions) this.bitmaps.set(source, image);
    for (const [source, image] of this.bitmaps) {
      if (!wanted.has(source)) {
        image.close();
        this.bitmaps.delete(source);
      }
    }
    if (changed) {
      for (const face of this.faces) this.fonts.delete(face);
      for (const face of faces) this.fonts.add(face);
      this.faces = faces;
      this.specs = fonts;
    }
    return changed;
  }

  image(scene: Scene, id: string) {
    return this.bitmaps.get(scene.images![id])!;
  }

  dispose() {
    for (const image of this.bitmaps.values()) image.close();
    for (const face of this.faces) this.fonts.delete(face);
    this.bitmaps.clear();
    this.faces = [];
    this.specs = [];
  }
}

// Both the texture cache and PNG export use the same local clipping and text metrics.
export function paint(
  ctx: Context,
  scene: Scene,
  resources: Resources,
  layer: Layer,
  x: number,
  y: number,
) {
  const { width: w, height: h } = layer;
  ctx.save();
  try {
    ctx.translate(x, y);
    ctx.beginPath();
    if (layer.radius) ctx.roundRect(0, 0, w, h, layer.radius);
    else ctx.rect(0, 0, w, h);
    ctx.clip();
    ctx.globalAlpha = layer.opacity ?? 1;
    if (layer.kind === "image") {
      const image = resources.image(scene, layer.asset);
      const crop = layer.crop ?? { x: 0, y: 0, width: image.width, height: image.height };
      ctx.imageSmoothingEnabled = layer.sampling !== "pixel";
      ctx.drawImage(image, crop.x, crop.y, crop.width, crop.height, 0, 0, w, h);
      return;
    }
    ctx.fillStyle = layer.fill;
    if (layer.kind === "rect") ctx.fillRect(0, 0, w, h);
    if (layer.kind === "path") ctx.fill(new Path2D(layer.d));
    if (layer.kind === "text") {
      ctx.font = layer.font;
      ctx.textAlign = layer.align ?? "left";
      ctx.textBaseline = "top";
      const left = layer.align === "right" ? w : layer.align === "center" ? w / 2 : 0;
      for (const [i, line] of layer.text.split("\n").entries()) {
        ctx.fillText(line, left, i * layer.lineHeight);
      }
    }
  } finally {
    ctx.restore();
  }
}

export function paintScene(ctx: Context, scene: Scene, resources: Resources, scale = 1) {
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.save();
  try {
    ctx.scale(scale, scale);
    for (const layer of scene.layers) paint(ctx, scene, resources, layer, layer.x, layer.y);
  } finally {
    ctx.restore();
  }
}
