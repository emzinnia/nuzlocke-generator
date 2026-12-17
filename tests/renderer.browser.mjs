import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { build } from "vite";

let browser, page;
const errors = [];
before(async () => {
  // Exercise the production bundle and real module worker without a demo app.
  const bundle = await build({
    root: "src",
    configFile: false,
    logLevel: "error",
    build: {
      write: false,
      rollupOptions: {
        input: resolve("src/renderer/index.ts"),
        preserveEntrySignatures: "strict",
        output: { entryFileNames: "engine.js" },
      },
    },
  });
  const files = new Map(
    bundle.output.map((f) => ["/" + f.fileName, f.type === "chunk" ? f.code : f.source]),
  );
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "chromium",
    headless: !process.env.HEADED,
  });
  page = await browser.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Renderer tests</title>",
      });
    if (files.has(path))
      return route.fulfill({ contentType: "text/javascript", body: files.get(path) });
    if (path === "/test.ttf")
      return route.fulfill({ path: resolve("src/assets/pokemon-dp-font.ttf") });
    if (path === "/image.png") return route.fulfill({ path: resolve("src/assets/pokeball.png") });
    return route.fulfill({ status: 404 });
  });
  await page.goto("http://localhost:39891/");
  await page.evaluate(async () => {
    window.engine = await import("/engine.js");
    window.pixels = async (source) => {
      const image = source instanceof Blob ? await createImageBitmap(source) : source;
      const c = document.createElement("canvas");
      c.width = image.width;
      c.height = image.height;
      const ctx = c.getContext("2d");
      ctx.drawImage(image, 0, 0);
      const data = ctx.getImageData(0, 0, c.width, c.height).data;
      if (image instanceof ImageBitmap) image.close();
      return (x, y) => Array.from(data.slice((x + y * c.width) * 4, (x + y * c.width) * 4 + 4));
    };
    window.square = { kind: "rect", id: "a", x: 1, y: 1, width: 8, height: 8, fill: "#ef4400" };
    window.scene = { width: 32, height: 16, revision: 1, layers: [square] };
  });
});
after(async () => {
  await browser?.close();
  assert.deepEqual(errors, []);
});

test("PNG uses the requested revision, scale and alpha in both execution modes", async () => {
  for (const worker of [true, false]) {
    const actual = await page.evaluate(async (worker) => {
      const request = structuredClone(scene);
      const job = engine.exportPng(request, { scale: 2, worker });
      request.layers[0].fill = "blue";
      request.revision = 2;
      const { blob, revision, backend } = await job;
      const p = await pixels(blob);
      return {
        revision,
        backend,
        type: blob.type,
        background: p(0, 0),
        color: p(17, 17),
        end: p(63, 31),
      };
    }, worker);
    assert.deepEqual(actual, {
      revision: 1,
      backend: worker ? "worker" : "canvas2d",
      type: "image/png",
      background: [0, 0, 0, 0],
      color: [239, 68, 0, 255],
      end: [0, 0, 0, 0],
    });
  }
});

test("worker decodes images and fonts, names missing sources, and supports blocked workers", async () => {
  const result = await page.evaluate(async () => {
    const input = {
      ...scene,
      width: 96,
      height: 48,
      fonts: [{ family: "Test", source: "./test.ttf" }],
      images: { sprite: "./image.png" },
      layers: [
        { ...square, kind: "image", width: 40, height: 40, asset: "sprite" },
        {
          ...square,
          id: "label",
          kind: "text",
          font: "24px Test",
          text: "Hi",
          x: 45,
          lineHeight: 26,
          width: 40,
          height: 40,
        },
      ],
    };
    const { blob, backend } = await engine.exportPng(input);
    const p = await pixels(blob);
    let left = 0,
      right = 0;
    for (let y = 0; y < 48; y++)
      for (let x = 0; x < 96; x++)
        if (p(x, y)[3]) {
          if (x < 45) left++;
          else right++;
        }
    let msg;
    try {
      await engine.exportPng({ ...input, images: { sprite: "./broken.png" } });
    } catch (e) {
      msg = e.message;
    }
    const original = window.Worker;
    try {
      window.Worker = undefined;
      return {
        backend,
        image: left > 0,
        text: right > 0,
        msg,
        fallback: (await engine.exportPng(scene)).backend,
      };
    } finally {
      window.Worker = original;
    }
  });
  assert.deepEqual(result, {
    backend: "worker",
    image: true,
    text: true,
    msg: "Cannot load image: sprite",
    fallback: "canvas2d",
  });
});
