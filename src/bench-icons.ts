import { artFor } from "./appearance.ts";
import type { Member } from "./run.ts";

// Box sprites sit in wide transparent margins. Crop each to the Pokémon, gray
// it for the fallen, and scale by a whole number so the pixels stay crisp.
export type BenchIcon = { member: Member; src: string; width: number; height: number };
const prepared = new Map<string, Promise<Omit<BenchIcon, "member">>>();
export function prepareIcon(src: string, gray: boolean, target: number) {
  const key = target + (gray ? "gray:" : ":") + src;
  let result = prepared.get(key);
  if (!result) {
    result = (async () => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const { naturalWidth: w, naturalHeight: h } = image;
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(0, 0, w, h);
      const d = pixels.data;
      let left = w, top = h, right = -1, bottom = -1;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          if (d[i + 3] <= 8) continue;
          if (x < left) left = x;
          if (x > right) right = x;
          if (y < top) top = y;
          bottom = y;
          if (gray) d[i] = d[i + 1] = d[i + 2] = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
        }
      if (right < 0) return { src, width: target, height: target };
      ctx.putImageData(pixels, 0, 0);
      const bw = right - left + 1, bh = bottom - top + 1;
      const scale = Math.max(1, Math.floor(target / Math.max(bw, bh)));
      const out = document.createElement("canvas");
      out.width = bw * scale;
      out.height = bh * scale;
      const o = out.getContext("2d")!;
      o.imageSmoothingEnabled = false;
      o.drawImage(canvas, left, top, bw, bh, 0, 0, out.width, out.height);
      return { src: out.toDataURL(), width: out.width, height: out.height };
    })().catch(() => {
      prepared.delete(key);
      return { src, width: target, height: target };
    });
    prepared.set(key, result);
  }
  return result;
}

export async function benchIcons(
  members: Member[], fallen: boolean, size = 48, nativeIcon?: (member: Member) => string | undefined,
): Promise<BenchIcon[]> {
  const icons: BenchIcon[] = [];
  // Browsers refuse to decode hundreds of images at once.
  for (let i = 0; i < members.length; i += 32)
    icons.push(
      ...(await Promise.all(
        members.slice(i, i + 32).map(async (member) => {
          const src = nativeIcon?.(member);
          // Native 32×32 PC cells share a baseline. Keep the whole cell, including the margins.
          if (src) return { member, src, width: 32, height: 32 };
          return { member, ...await prepareIcon(artFor(member.species, member.details).icon, fallen, size) };
        }),
      )),
    );
  return icons;
}
