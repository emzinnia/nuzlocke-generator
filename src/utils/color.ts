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
