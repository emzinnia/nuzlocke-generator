import type { Bounds } from "../renderer/index.ts";

// Where a Pokémon is drawn, in image pixels.
export type Region = Bounds & { member: string };

// A result image is a static SVG, so lay the same SVG out again to see where its
// Pokémon ended up. The frame runs no scripts and loads nothing from the network,
// which keeps custom CSS as contained as it is in the image.
const policy = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:";
export async function measureRegions(svg: string, width: number, height: number, selector = "[data-member]") {
  const host = document.createElement("div");
  host.ariaHidden = "true";
  host.style.cssText =
    "position:fixed;inset:0 auto auto 0;visibility:hidden;pointer-events:none;contain:strict";
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-same-origin");
  frame.tabIndex = -1;
  frame.style.cssText = `border:0;width:${width}px;height:${height}px`;
  frame.srcdoc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="${policy}"><style>body{margin:0}body>svg{display:block}</style>${svg}`;
  host.append(frame);
  try {
    await new Promise((resolve) => {
      frame.onload = resolve;
      document.body.append(host);
    });
    const page = frame.contentDocument!;
    await page.fonts.ready;
    const origin = page.querySelector("svg")!.getBoundingClientRect();
    return Array.from(page.querySelectorAll<HTMLElement>(selector), (el): Region => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return { member: el.dataset.member ?? "", x: x - origin.x, y: y - origin.y, width, height };
    }).filter((r) => r.width && r.height);
  } finally {
    host.remove();
  }
}

// The Pokémon at a point. Small sprites also accept a near miss.
export function regionAt(regions: readonly Region[], x: number, y: number, slack = 0) {
  let best: Region | undefined;
  let nearest = slack;
  for (const r of regions) {
    const distance = Math.hypot(
      Math.max(r.x - x, 0, x - r.x - r.width),
      Math.max(r.y - y, 0, y - r.y - r.height),
    );
    // Later ones are drawn on top.
    if (distance > nearest) continue;
    best = r;
    nearest = distance;
  }
  return best?.member;
}
