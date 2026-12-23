import { artFor } from "./appearance.ts";
import fallbackIcon from "./assets/icons/pokemon/unknown.png";

export const iconFor = (p: { icon?: string; shiny?: boolean }) =>
  p.icon ? artFor(p.icon, p.shiny ? { shiny: "1" } : undefined).icon : fallbackIcon;
// Icons have wide transparent margins around the Pokémon. Find the Pokémon's
// box once per sprite, so it can be scaled to fill a small space uncut.
type Bounds = { x: number; y: number; w: number; h: number; width: number; height: number };
const bounds = new Map<string, Promise<Bounds | undefined>>();
let scratch: CanvasRenderingContext2D | undefined;
function measure(src: string) {
  let result = bounds.get(src);
  if (!result) {
    result = (async () => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const { naturalWidth: width, naturalHeight: height } = image;
      if (!scratch) {
        const canvas = document.createElement("canvas");
        scratch = canvas.getContext("2d", { willReadFrequently: true })!;
      }
      scratch.canvas.width = width;
      scratch.canvas.height = height;
      scratch.drawImage(image, 0, 0);
      const { data } = scratch.getImageData(0, 0, width, height);
      let left = width, top = height, right = -1, bottom = -1;
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++)
          if (data[(y * width + x) * 4 + 3] > 8) {
            if (x < left) left = x;
            if (x > right) right = x;
            if (y < top) top = y;
            bottom = y;
          }
      if (right < 0) return;
      return { x: left, y: top, w: right - left + 1, h: bottom - top + 1, width, height };
    })().catch(() => undefined);
    bounds.set(src, result);
  }
  return result;
}
// A trimmed copy as an image, for the few places that show one person.
const trimmed = new Map<string, Promise<string>>();
const ready = new Map<string, string>();
function trim(src: string) {
  let result = trimmed.get(src);
  if (!result) {
    result = measure(src).then(async (box) => {
      if (!box) return src;
      const image = new Image();
      image.src = src;
      await image.decode();
      const out = document.createElement("canvas");
      out.width = box.w;
      out.height = box.h;
      out.getContext("2d")!.drawImage(image, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
      return out.toDataURL();
    });
    void result.then((url) => ready.set(src, url), () => {});
    trimmed.set(src, result);
  }
  return result;
}
// Show a person's Pokémon in an image, trimmed to the Pokémon itself.
export function showIcon(img: HTMLImageElement, p: { icon?: string; shiny?: boolean }) {
  const src = iconFor(p);
  if (img.dataset.icon === src) return;
  img.dataset.icon = src;
  // Already trimmed: show it in this frame, so a rebuilt list doesn't blink.
  const done = ready.get(src);
  if (done) return void (img.src = done);
  void trim(src).then((url) => {
    if (img.dataset.icon === src) img.src = url;
  });
}
// Paint a Pokémon as the background of a fixed-size element, scaled to fit
// without making a new image. Cheap enough for a scrolling grid.
export function paintIcon(el: HTMLElement, p: { icon?: string; shiny?: boolean }, size: [number, number]) {
  const src = iconFor(p);
  if (el.dataset.icon === src) return;
  el.dataset.icon = src;
  el.style.backgroundImage = `url("${src}")`;
  el.style.backgroundSize = "contain";
  el.style.backgroundPosition = "center";
  void measure(src).then((box) => {
    if (!box || el.dataset.icon !== src) return;
    const scale = Math.min(size[0] / box.w, size[1] / box.h);
    el.style.backgroundSize = `${box.width * scale}px ${box.height * scale}px`;
    el.style.backgroundPosition = `${(size[0] - box.w * scale) / 2 - box.x * scale}px ${(size[1] - box.h * scale) / 2 - box.y * scale}px`;
  });
}
