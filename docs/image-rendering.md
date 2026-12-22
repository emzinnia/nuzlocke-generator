# Image rendering

The [standalone engine](../src/renderer/index.ts) accepts a resolved scene. The caller owns layout, field visibility and when to request a frame. The [team preview](../src/result.ts) uses it to render the active party. [Real-time collaboration](build-order.md#real-time-collaboration-proof) remains the first product milestone. Image export is [step 2](build-order.md#build-order), ahead of the library and tracker, because broken and blurry downloads are the most common v1 complaint.

## Using the engine

Run `npm run build:renderer` and serve `dist/renderer/engine.js` as an ES module with its adjacent `assets/` directory. Build the engine last if building both outputs, since the app build clears `dist/`.

```ts
import { createRenderer, exportPng, type Scene } from "./renderer/index.ts";

async function renderOnce(scene: Scene) {
  const preview = await createRenderer();
  try {
    const frame = await preview.render(scene);
    const png = await exportPng(scene, { scale: 2 });
    return { frame, png };
  } finally {
    preview.dispose();
  }
}
```

For live use, keep one renderer per surface and attach `preview.canvas`. Send increasing nonnegative integer revisions, including for layout changes. Superseded requests return `status: "stale"`. Updates that need the same assets share pending downloads. A rendered frame reports how many layers were rasterized. Measure display latency separately.

- **Scene.** Supply integer dimensions and an ordered list of [layers](../src/renderer/scene.ts) from back to front. Each has a unique ID, integer pixel bounds, optional opacity and optional corner radius. The engine clips each layer to its bounds. Use rectangles, filled SVG paths, text with explicit line breaks and line height, or images with optional source crops and pixel or smooth sampling.
- **Assets.** Supply images by key and fonts by family with a URL or Blob. Relative URLs resolve against the document. Use CORS-readable, versioned URLs or fresh Blobs for changed content. Include custom fonts in the scene so the worker can load them too.
- **Preview.** Auto selection tries WebGPU, WebGL 2, then Canvas 2D. GPU previews cache rasterized layers and composite them in order. Moving a layer reuses its pixels. Changing layer count or sizes rebuilds the cache. Canvas 2D redraws the entire scene. On GPU loss the engine replaces the surface and replays the last rendered revision. Use `onFallback` to refresh stored canvas references or listeners.
- **Export.** Each call snapshots its own revision. The result contains a PNG `blob`, `revision` and `backend`. Scale defaults to 1 and must be a positive integer. Worker failure or `worker: false` selects main-thread Canvas 2D.

Run `npm run typecheck`, `npm test` and `npm run test:browser` with Playwright Chromium installed. The browser tests use the built engine and worker. The performance targets below still require end-to-end testing.

## Comparison plan

The original comparison included CanvasKit via WebAssembly. It remains an experimental candidate outside the engine.

| Candidate | First implementation | What would justify keeping it |
| --- | --- | --- |
| [Canvas 2D](https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/imageSmoothingEnabled) | Draw text, shapes and decoded images directly. Test the main thread first, then a worker with [OffscreenCanvas](https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas). | Correct exports and responsive editing with the smallest implementation. Keep the worker if it protects editing during large exports enough to offset message and asset transfer costs. |
| [WebGL 2](https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext) | Pack sprites into a shared texture, batch rectangles, cache text drawn at output resolution and update changed labels. | Fewer missed frames in animated scenes after including texture uploads, clipping and [pixel readback](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices). |
| [WebGPU](https://developer.mozilla.org/en-US/docs/Web/API/WebGPU_API) | Submit the same textured rectangles and text layers with instancing. Include adapter acquisition, pipeline creation and the first draw. | A measurable benefit over WebGL 2 on target hardware. Check for a usable device in a secure context and recover from device loss. Test actual OBS installations. |
| [CanvasKit via WebAssembly](https://skia.org/docs/user/modules/quickstart/) | Run Skia with the bundled fonts. Measure its software surface and WebGL-backed surface separately. Record which one actually ran. | Fewer text, clipping or export differences across devices, with acceptable download size, initialization cost and memory. |

WebAssembly is a way to run compiled code. CanvasKit supplies the drawing engine and can itself use WebGL. A fast CanvasKit GPU run would measure the combination. Compare complete paths and record hardware acceleration or software fallback for every result.

## One scene for all outputs

1. Start with a permitted run revision, a versioned template, asset versions, dimensions and a fixed animation time. Apply stream delay and field visibility before sending data to the renderer. Collaborators exchange run and layout changes. Each device renders its own pixels.
2. Resolve layout once in logical coordinates. Produce ordered layers for text, images, paths, clips, colors, transforms and opacity. Reuse the same line breaks and crop rectangles across preview, PNG and stream. Store editable values and asset IDs in the template. Keep textures and browser handles local.
3. Keep editable text fields, focus, keyboard navigation and selection handles in HTML. Invalidate only the affected layers after an edit. When Pip levels up, reuse the portrait and background. A worker must tag each result with its revision so a slow frame cannot replace a newer one.
4. Render a still from a frozen scene at the requested pixel dimensions, independent of browser zoom. Wait for fonts and image decoding. Check cross-origin image permissions before drawing. Report a blocked asset by name and offer replacement. Measure through the completed [PNG blob](https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/toBlob) or [worker export](https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas/convertToBlob).
5. When WebGPU fails, try WebGL 2 before redrawing with Canvas 2D on a fresh surface. Test the same fallback when worker rendering is unavailable. Never require a GPU feature to open a run.

## Three scenes using the repository assets

| Scene | Reproducible workload | Visible checks |
| --- | --- | --- |
| Team portrait | 1200 × 630, then 2400 × 1260. Six cards with artwork, nicknames, levels and four moves each. Eight badges, rounded masks, gradient, shadow and a cropped custom image. Change Pip from level 3 to 4 while exporting the previous revision. | Both sizes show the correct revision. Long names wrap predictably. Check accents, gender symbols, fallback glyphs and cropped edges. |
| Full run | 3840 × 2160 PNG with 300 distinct boxed sprites, six party portraits and a memorial. Export opaque and transparent versions, then repeat after switching runs. | Exact dimensions, correct order, no missing sprites, no leaked private fields. Composite on black and white to catch fringes. |
| Live overlay | 1920 × 1080 transparent scene. Measure idle separately. During motion, animate six cards and a badge reveal, update two labels per second and run the same sequence in OBS. | No idle redraw loop. Check smooth motion, legible text and a clean return from a hidden scene. Compare the same animation instant with a still. |

Use the [40 × 30 sprite](../src/assets/icons/pokemon/regular/pidgey.png) at whole-number scales with nearest-neighbor sampling. Smooth the [350 × 350 portrait](../src/img/pidgey.jpg). Include the [transparent badge](../src/img/checkpoints/boulder-badge.png) and [both local fonts](../src/assets/pokemon-font.css). Pin the ordered asset list, fonts, browser versions and animation script for every trial.

## How to decide

**First require visual correctness.** Compare approved reference images at identical dimensions and animation times. Check positions, alpha, line breaks and selected sprite pixels directly. Inspect differences around glyph edges separately so minor antialiasing changes cannot hide missing text. Reject a path that silently changes the result or fails to export.

**Proposed budgets to test**

| Player experience | Pass condition |
| --- | --- |
| Edit while previewing or exporting | Retain the [collaboration latency and correctness targets](build-order.md#proposed-performance-targets) with the preview visible and during a large export. Record time to the corresponding visible preview change separately. Target a p95 of 50 ms from applying a local or incoming change to the updated preview. |
| Download a still | From pressing Export to a ready PNG with assets already decoded, 95% within 250 ms for the 1200 × 630 card and 2 seconds for the 4K run. Record first use with uncached assets separately. |
| Stream at 60 fps | During motion on a 60 Hz target, miss at most 1% of presentation deadlines over 60 seconds. Check OBS output and browser traces. Also report a separate 30 fps profile for slower hardware. |

Use a production build. Test desktop Chromium, Firefox and Safari, a phone and the target OBS browser source. Run all four candidates against every applicable scene. Use OBS for the overlay test. Mark unsupported configurations explicitly. For each supported path, record cold startup and bytes fetched, then repeat three trials of 50 warmed exports per size and three animation trials. Keep input data and cache policy identical. Report median, p95, worst case, peak memory where measurable, device and graphics backend. Include layout, label updates, drawing, GPU completion, readback and encoding in the relevant measurements. Timing JavaScript submission alone misses work.

**Release criteria** — Verify the selected backends against the same approved frames. Investigate any missed budget at the stage where it occurs. Save the samples, timings and decision alongside the tested revision.
