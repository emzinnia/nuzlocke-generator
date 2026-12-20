// Opaque sRGB only. Composite transparency against its surface before measuring.
function channels(hex: string) {
  if (!/^#[\da-f]{6}$/i.test(hex)) throw new TypeError("Expected #rrggbb");
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

export function relativeLuminance(hex: string) {
  const [r, g, b] = channels(hex).map((value) => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string) {
  const x = relativeLuminance(a);
  const y = relativeLuminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

export function mix(a: string, b: string, amount: number) {
  if (!(amount >= 0 && amount <= 1)) throw new RangeError("Expected a fraction from 0 to 1");
  const end = channels(b);
  return "#" + channels(a)
    .map((v, i) => Math.round(v + (end[i] - v) * amount).toString(16).padStart(2, "0"))
    .join("");
}

export function controlColors(fill: string) {
  const ink = ["#ffffff", "#151922", "#000000"].find((c) => contrastRatio(fill, c) >= 4.5)!;
  // Keep the same foreground on hover, including near the luminance threshold.
  const darker = mix(fill, "#000000", 0.1);
  const lighter = mix(fill, "#ffffff", 0.12);
  const hover = (relativeLuminance(fill) < 0.025 || contrastRatio(darker, ink) < 4.5)
    ? lighter
    : darker;
  return { fill, ink, hover };
}

export function toHSV(hex: string, lastHue = 0) {
  const [r, g, b] = channels(hex).map((v) => v / 255);
  const value = Math.max(r, g, b);
  const delta = value - Math.min(r, g, b);
  if (!delta) return { h: lastHue, s: 0, v: value };
  const sector =
    value === r ? (g - b) / delta : value === g ? 2 + (b - r) / delta : 4 + (r - g) / delta;
  return { h: (sector * 60 + 360) % 360, s: delta / value, v: value };
}

export function fromHSV({ h, s, v }: { h: number; s: number; v: number }) {
  return (
    "#" +
    [5, 3, 1]
      .map((offset) => {
        const k = (offset + h / 60) % 6;
        return Math.round(255 * v * (1 - s * Math.max(0, Math.min(k, 4 - k, 1))))
          .toString(16)
          .padStart(2, "0");
      })
      .join("")
  );
}

// Choose actual sprite pixels. Weight frequent shades, then favor colors
// furthest from earlier picks so a large outline can't crowd out the accents.
export function spriteColors(pixels: Uint8ClampedArray) {
  const counts = new Map<number, number>();
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 240) continue;
    const key = (pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2];
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const candidates = Array.from(counts, ([key, count]) => ({
    hex: "#" + key.toString(16).padStart(6, "0"),
    rgb: [key >> 16, (key >> 8) & 255, key & 255],
    weight: Math.sqrt(count),
    distance: Infinity,
  }));
  const chosen: string[] = [];
  while (candidates.length && chosen.length < 8) {
    const score = (c: (typeof candidates)[number]) => c.weight * (chosen.length ? c.distance : 1);
    const next = candidates.reduce((a, b) => (score(a) >= score(b) ? a : b));
    if (next.distance < 12 ** 2) break;
    chosen.push(next.hex);
    for (const c of candidates)
      c.distance = Math.min(
        c.distance,
        c.rgb.reduce((d, n, i) => d + (n - next.rgb[i]) ** 2, 0),
      );
  }
  return chosen.sort((a, b) => relativeLuminance(a) - relativeLuminance(b));
}
