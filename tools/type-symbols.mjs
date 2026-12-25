// Cut white, transparent symbols out of the type icons: node tools/type-symbols.mjs
import { readdir, readFile, writeFile } from "node:fs/promises";
import { chromium } from "playwright";

const from = new URL("../src/assets/icons/types/", import.meta.url);
const to = new URL("../src/assets/icons/type-symbols/", import.meta.url);
const browser = await chromium.launch({ channel: "chromium" });
const page = await browser.newPage();
for (const file of await readdir(from)) {
  const [name, ext] = file.split(".");
  if (ext !== "png" && ext !== "svg") continue;
  const mime = ext === "svg" ? "image/svg+xml" : "image/png";
  const src = `data:${mime};base64,` + (await readFile(new URL(file, from))).toString("base64");
  const png = await page.evaluate(
    async ([src, gradient]) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 60;
      const context = canvas.getContext("2d");
      context.drawImage(image, 0, 0, 60, 60);
      const pixels = context.getImageData(0, 0, 60, 60);
      const d = pixels.data;
      const base = [...d.slice((3 * 60 + 3) * 4, (3 * 60 + 3) * 4 + 3)];
      const span = base.reduce((sum, c) => sum + (255 - c) ** 2, 0);
      for (let i = 0; i < d.length; i += 4) {
        const rgb = [d[i], d[i + 1], d[i + 2]];
        // Opacity is how far a pixel sits between the tile color and white.
        const alpha = gradient
          ? (Math.min(...rgb) - 215) / 35
          : rgb.reduce((sum, c, n) => sum + (c - base[n]) * (255 - base[n]), 0) / span;
        const clean = alpha < 0.04 ? 0 : Math.min(1, alpha);
        d[i + 3] = Math.round(d[i + 3] * clean);
        d[i] = d[i + 1] = d[i + 2] = 255;
      }
      context.putImageData(pixels, 0, 0);
      return canvas.toDataURL("image/png").split(",")[1];
    },
    [src, name === "stellar"],
  );
  await writeFile(new URL(name + ".png", to), Buffer.from(png, "base64"));
}
await browser.close();
