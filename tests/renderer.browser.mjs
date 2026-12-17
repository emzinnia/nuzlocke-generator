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
    configFile: "vite.renderer.config.js",
    logLevel: "error",
    build: { write: false },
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

const backends = ["webgpu", "webgl2", "canvas2d"];
for (const backend of backends) {
  test(backend + " composites ordered layers and accepts only the latest revision", async () => {
    const actual = await page.evaluate(async (backend) => {
      const renderer = await engine.createRenderer({ backend });
      try {
        const b = { ...square, id: "b", x: 4, fill: "#0000ff", opacity: 0.5 };
        const input = { ...scene, layers: [square, b] };
        const result = await renderer.render(input);
        const first = await pixels(renderer.canvas);
        const obsolete = renderer.render({ ...input, revision: 2 });
        const latest = renderer.render({
          ...input,
          revision: 3,
          layers: [square, { ...b, x: 14 }],
        });
        const [stale, moved] = await Promise.all([obsolete, latest]);
        const second = await pixels(renderer.canvas);
        const edited = await renderer.render({
          ...input,
          revision: 4,
          layers: [square, { ...b, fill: "#00ff00", opacity: 1 }],
        });
        const third = await pixels(renderer.canvas);
        const duplicate = await renderer.render(input);
        await renderer.render({ ...scene, width: 6, height: 3, layers: [], revision: 5 });
        const blank = await pixels(renderer.canvas);
        return {
          backend: renderer.backend,
          first: result.rasterized,
          stale: stale.status,
          moved: moved.rasterized,
          edited: edited.rasterized,
          duplicate: duplicate.status,
          revision: renderer.revision,
          samples: [
            first(0, 1),
            first(2, 2),
            first(5, 2),
            second(5, 2),
            second(16, 2),
            third(6, 2),
            blank(2, 2),
          ],
        };
      } finally {
        renderer.dispose();
      }
    }, backend);
    assert.equal(actual.backend, backend);
    assert.equal(actual.first, 2);
    assert.equal(actual.moved, backend === "canvas2d" ? 2 : 0);
    assert.equal(actual.edited, backend === "canvas2d" ? 2 : 1);
    assert.equal(actual.stale, "stale");
    assert.equal(actual.duplicate, "stale");
    assert.equal(actual.revision, 5);
    const expected = [
      [0, 0, 0, 0],
      [239, 68, 0, 255],
      [119, 34, 128, 255],
      [239, 68, 0, 255],
      [0, 0, 255, 128],
      [0, 255, 0, 255],
      [0, 0, 0, 0],
    ];
    for (const [i, pixel] of expected.entries())
      assert.ok(
        pixel.every((v, j) => Math.abs(v - actual.samples[i][j]) <= 1),
        JSON.stringify(actual),
      );
  });
}
test("WebGL context loss replaces the surface and restores the last confirmed scene", async () => {
  const value = await page.evaluate(async () => {
    let notify;
    const fallback = new Promise((resolve) => {
      notify = resolve;
    });
    const renderer = await engine.createRenderer({ backend: "webgl2", onFallback: notify });
    const original = renderer.canvas;
    document.body.append(original);
    try {
      await renderer.render(scene);
      original.getContext("webgl2").getExtension("WEBGL_lose_context").loseContext();
      const { from, to } = await fallback;
      const result = await pixels(renderer.canvas);
      return [from, to, original.isConnected, renderer.canvas.isConnected, result(2, 2)];
    } finally {
      renderer.canvas.remove();
      renderer.dispose();
    }
  });
  assert.deepEqual(value, ["webgl2", "canvas2d", false, true, [239, 68, 0, 255]]);
});
test("a failed image load can be retried and a disposed renderer rejects new work", async () => {
  const values = await page.evaluate(async () => {
    const r = await engine.createRenderer({ backend: "canvas2d" });
    const errors = [];
    const request = { ...scene, layers: [{ ...square, kind: "image", asset: "test" }] };
    try {
      await r.render({ ...request, images: { test: "/missing.png" } });
    } catch (e) {
      errors.push(e.message);
    }
    await r.render({ ...request, images: { test: "/image.png" } });
    r.dispose();
    r.dispose();
    try {
      await r.render({ ...scene, revision: 2 });
    } catch (e) {
      errors.push(e.message);
    }
    return [r.revision, ...errors];
  });
  assert.deepEqual(values, [1, "Cannot load image: test", "Renderer disposed"]);
});

for (const backend of ["webgpu", "webgl2"]) {
  test(
    backend + " updates sparse tiles on multiple pages and all 546 layers without stale pixels",
    async () => {
      const result = await page.evaluate(async (backend) => {
        const r = await engine.createRenderer({ backend });
        try {
          const layers = Array.from({ length: 546 }, (_, i) => ({
            ...square,
            id: String(i),
            x: (i % 26) * 96,
            y: Math.floor(i / 26) * 96,
            width: 96,
            height: 96,
            fill: "#001122",
          }));
          const input = { width: 26 * 96, height: 21 * 96, layers, revision: 1 };
          const counts = [];
          const sample = async () => {
            const p = await pixels(r.canvas);
            return [0, 400, 500, 545].map((i) =>
              p((i % 26) * 96 + 48, Math.floor(i / 26) * 96 + 48),
            );
          };
          counts.push((await r.render(input)).rasterized);
          layers[400].fill = "#ff3355";
          layers[545].fill = "#118822";
          counts.push((await r.render({ ...input, revision: 2 })).rasterized);
          const sparse = await sample();
          for (const layer of layers) layer.fill = "#224466";
          counts.push((await r.render({ ...input, revision: 3 })).rasterized);
          const all = await sample();
          return { backend: r.backend, sparse, all, counts };
        } finally {
          r.dispose();
        }
      }, backend);
      assert.deepEqual(result, {
        backend,
        sparse: [
          [0, 17, 34, 255],
          [255, 51, 85, 255],
          [0, 17, 34, 255],
          [17, 136, 34, 255],
        ],
        all: Array(4).fill([34, 68, 102, 255]),
        counts: [546, 2, 546],
      });
    },
  );
}
test("automatic selection handles unavailable adapters and missing WebGL", async () => {
  const chain = await page.evaluate(async () => {
    const get = HTMLCanvasElement.prototype.getContext;
    const backends = [];
    Object.defineProperty(navigator, "gpu", { value: undefined, configurable: true });
    try {
      const gl = await engine.createRenderer();
      backends.push(gl.backend);
      gl.dispose();
      HTMLCanvasElement.prototype.getContext = function (name, ...args) {
        return name === "webgl2" ? null : get.call(this, name, ...args);
      };
      const plain = await engine.createRenderer();
      backends.push(plain.backend);
      plain.dispose();
      return backends;
    } finally {
      delete navigator.gpu;
      HTMLCanvasElement.prototype.getContext = get;
    }
  });
  assert.deepEqual(chain, ["webgl2", "canvas2d"]);
});
test("device loss restores the current revision through WebGL 2", { timeout: 12000 }, async () => {
  const result = await page.evaluate(async () => {
    const request = GPUAdapter.prototype.requestDevice;
    let device, notify;
    const fallback = new Promise((resolve) => {
      notify = resolve;
    });
    GPUAdapter.prototype.requestDevice = async function (...args) {
      device = await request.apply(this, args);
      return device;
    };
    let r;
    try {
      r = await engine.createRenderer({ onFallback: notify });
      if (r.backend !== "webgpu") throw Error("WebGPU unavailable");
      await r.render(scene);
      device.destroy();
      const { from, to } = await fallback;
      await r.render({ ...scene, revision: 2 });
      return [from, to, r.revision, (await pixels(r.canvas))(2, 2)];
    } finally {
      GPUAdapter.prototype.requestDevice = request;
      r?.dispose();
    }
  });
  assert.deepEqual(result, ["webgpu", "webgl2", 2, [239, 68, 0, 255]]);
});

test("a pending fetch cannot block a newer revision or disposal", { timeout: 6000 }, async () => {
  const result = await page.evaluate(async () => {
    const r = await engine.createRenderer({ backend: "canvas2d" });
    const original = window.fetch;
    let start,
      aborted = 0;
    window.fetch = (_, options) =>
      new Promise((_, reject) => {
        start();
        options.signal.addEventListener(
          "abort",
          () => {
            aborted++;
            reject(options.signal.reason);
          },
          { once: true },
        );
      });
    try {
      const input = {
        ...scene,
        images: { x: "./delayed.png" },
        layers: [{ ...square, kind: "image", asset: "x" }],
      };
      const started = new Promise((resolve) => {
        start = resolve;
      });
      const first = r.render(input);
      await started;
      const next = await r.render({ ...scene, revision: 2 });
      const again = new Promise((resolve) => {
        start = resolve;
      });
      const pending = r.render({ ...input, revision: 3 });
      await again;
      r.dispose();
      return [(await first).status, next.status, (await pending).status, aborted];
    } finally {
      r.dispose();
      window.fetch = original;
    }
  });
  assert.deepEqual(result, ["stale", "rendered", "stale", 2]);
});

test("GPU previews agree with worker PNG for cropped images, paths and text", async () => {
  const diffs = await page.evaluate(async () => {
    const input = {
      ...scene,
      width: 128,
      height: 64,
      fonts: [{ family: "LocalTest", source: "/test.ttf" }],
      images: { sample: "/image.png" },
      layers: [
        {
          ...square,
          kind: "image",
          x: 0,
          y: 0,
          width: 32,
          height: 32,
          sampling: "pixel",
          asset: "sample",
          crop: { x: 0, y: 0, width: 8, height: 8 },
        },
        {
          ...square,
          id: "path",
          x: 32,
          y: 0,
          width: 32,
          height: 32,
          kind: "path",
          d: "M0 0L32 0L16 32Z",
          fill: "#114488",
          opacity: 0.5,
        },
        {
          ...square,
          id: "type",
          x: 0,
          y: 32,
          width: 128,
          height: 32,
          kind: "text",
          text: "abc 123",
          font: "24px LocalTest",
          lineHeight: 26,
        },
        { ...square, id: "edge", radius: 6, width: 20, height: 20, x: 70, y: 4 },
      ],
    };
    const exported = await engine.exportPng(input);
    const png = await pixels(exported.blob);
    const results = [];
    for (const backend of ["webgpu", "webgl2"]) {
      const r = await engine.createRenderer({ backend });
      try {
        await r.render(input);
        const preview = await pixels(r.canvas);
        const change = {
          ...input,
          revision: 2,
          layers: input.layers.map((l) => (l.kind === "text" ? { ...l, text: "ABC" } : l)),
        };
        const edit = await r.render(change);
        let count = 0,
          peak = 0;
        for (let y = 0; y < input.height; y++)
          for (let x = 0; x < input.width; x++) {
            const a = png(x, y),
              b = preview(x, y);
            // Compare premultiplied channels, ignoring unobservable RGB at zero alpha.
            for (let j = 0; j < 4; j++) {
              const delta =
                j === 3 ? Math.abs(a[j] - b[j]) : Math.abs(a[j] * a[3] - b[j] * b[3]) / 255;
              if (delta > 2) count++;
              peak = Math.max(peak, delta);
            }
          }
        results.push({ backend: r.backend, count, peak, updated: edit.rasterized });
      } finally {
        r.dispose();
      }
    }
    return results;
  });
  for (const d of diffs) {
    assert.equal(d.updated, 1);
    assert.equal(d.count, 0, JSON.stringify(diffs));
  }
});

test(
  "edits during image loading reuse the request and present only the newest scene",
  { timeout: 6000 },
  async () => {
    const result = await page.evaluate(async () => {
      const r = await engine.createRenderer({ backend: "canvas2d" });
      const original = window.fetch;
      let release,
        start,
        requests = 0;
      const gate = new Promise((resolve) => {
        release = resolve;
      });
      const started = new Promise((resolve) => {
        start = resolve;
      });
      window.fetch = async (...args) => {
        requests++;
        start();
        await gate;
        return original(...args);
      };
      try {
        const input = {
          ...scene,
          images: { icon: "./image.png" },
          layers: [{ ...square, kind: "image", asset: "icon" }],
        };
        const first = r.render(input);
        await started;
        const burst = Array.from({ length: 20 }, (_, i) =>
          r.render({
            ...input,
            revision: i + 2,
            layers: [...input.layers, { ...square, id: "bar", x: i }],
          }),
        );
        release();
        const frames = await Promise.all([first, ...burst]);
        const sample = await pixels(r.canvas);
        return [
          requests,
          frames.filter((f) => f.status === "stale").length,
          frames.at(-1).status,
          r.revision,
          sample(26, 3),
        ];
      } finally {
        window.fetch = original;
        r.dispose();
      }
    });
    assert.deepEqual(result, [1, 20, "rendered", 21, [239, 68, 0, 255]]);
  },
);
