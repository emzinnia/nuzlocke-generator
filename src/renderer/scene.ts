export type Source = string | Blob;
export type Font = { family: string; source: Source; weight?: string; style?: string };
export type Bounds = { x: number; y: number; width: number; height: number };

type Content =
  | { kind: "image"; asset: string; crop?: Bounds; sampling?: "pixel" | "smooth" }
  | { kind: "rect"; fill: string }
  | { kind: "path"; d: string; fill: string }
  | {
      kind: "text";
      text: string;
      font: string;
      fill: string;
      lineHeight: number;
      align?: "left" | "center" | "right";
    };

// Coordinates are logical pixels. The array order is back to front.
export type Layer = Bounds & Content & { id: string; opacity?: number; radius?: number };
export type Scene = {
  revision: number;
  width: number;
  height: number;
  layers: readonly Layer[];
  images?: Readonly<Record<string, Source>>;
  fonts?: readonly Font[];
};

function checkSize({ width, height }: Pick<Bounds, "width" | "height">, name: string) {
  if (!Number.isSafeInteger(width) || width < 1 || !Number.isSafeInteger(height) || height < 1)
    throw new RangeError(`Expected positive integer dimensions for ${name}`);
}
function checkBounds(bounds: Bounds, name: string) {
  checkSize(bounds, name);
  if (!Number.isSafeInteger(bounds.x) || !Number.isSafeInteger(bounds.y))
    throw new RangeError(`Expected integer coordinates for ${name}`);
}

// Copy only referenced assets. Resolve relative paths before crossing a worker boundary.
export function snapshot(input: Scene, base: string, scale = 1): Scene {
  if (!Number.isSafeInteger(input.revision) || input.revision < 0)
    throw new RangeError("Invalid revision");
  if (!Number.isSafeInteger(scale) || scale < 1)
    throw new RangeError("Expected a positive integer scale");
  checkSize({ width: input.width * scale, height: input.height * scale }, "scene");
  const ids = new Set<string>();
  const images: Record<string, Source> = Object.create(null);
  const resolve = (source: Source) =>
    typeof source === "string" ? new URL(source, base).href : source;
  const layers = input.layers.map((layer) => {
    if (!layer.id || ids.has(layer.id))
      throw new Error(`Invalid or duplicate layer ID: ${layer.id}`);
    ids.add(layer.id);
    checkBounds(layer, layer.id);
    const { opacity = 1, radius = 0 } = layer;
    if (
      !Number.isFinite(opacity) ||
      opacity < 0 ||
      opacity > 1 ||
      !Number.isFinite(radius) ||
      radius < 0
    )
      throw new RangeError(`Invalid opacity or radius: ${layer.id}`);
    switch (layer.kind) {
      case "image": {
        const key = layer.asset;
        if (!input.images || !Object.hasOwn(input.images, key) || !input.images[key])
          throw new Error(`Missing image: ${key}`);
        images[key] = resolve(input.images[key]);
        if (layer.crop) checkBounds(layer.crop, layer.id);
        break;
      }
      case "text":
        if (!Number.isFinite(layer.lineHeight) || layer.lineHeight <= 0)
          throw new RangeError(`Invalid line height: ${layer.id}`);
        break;
      case "path":
      case "rect":
        break;
      default:
        throw new Error("Unknown layer kind");
    }
    // Only image crops are nested. Avoid serializing hundreds of flat layers per frame.
    if (layer.kind === "image" && layer.crop) return { ...layer, crop: { ...layer.crop } };
    return { ...layer };
  });
  return {
    width: input.width,
    height: input.height,
    revision: input.revision,
    layers,
    images,
    fonts: input.fonts?.map((f) => ({ ...f, source: resolve(f.source) })),
  };
}
