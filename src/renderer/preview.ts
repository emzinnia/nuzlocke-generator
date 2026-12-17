import { snapshot, type Scene } from "./scene.ts";
import { Resources } from "./raster.ts";
import { canvas2d, type Backend, type BackendName, type Lost } from "./backend.ts";
import { webgpu } from "./webgpu.ts";
import { webgl2 } from "./webgl.ts";

export type PreviewOptions = {
  backend?: BackendName | "auto";
  onFallback?: (event: {
    from: BackendName;
    to: BackendName;
    canvas: HTMLCanvasElement;
    reason: unknown;
  }) => void;
};
export type FrameResult = { revision: number; status: "rendered" | "stale"; rasterized: number };

export async function createRenderer(options: PreviewOptions = {}) {
  const resources = new Resources();
  let current: Backend;
  let committed: Scene | undefined;
  let latest = -1;
  let disposed = false;
  let loading: AbortController | undefined;
  let queue: Promise<unknown> = Promise.resolve();

  // Serialize writes to the cache, skipping obsolete requests before they can present.
  function enqueue<T>(job: () => Promise<T>): Promise<T> {
    const next = queue.then(job);
    queue = next.catch(() => {});
    return next;
  }

  function recover(reason: unknown, scene = committed) {
    const old = current;
    // Context types cannot be mixed on one canvas. Rebuild on a fresh surface.
    let replacement: Backend | undefined;
    if (old.name === "webgpu") {
      try {
        replacement = webgl2(lost("webgl2"));
        if (scene) replacement.render(scene, resources, true);
      } catch {
        replacement?.dispose();
        replacement = undefined;
      }
    }
    if (!replacement) {
      replacement = canvas2d();
      if (scene) replacement.render(scene, resources, true);
    }
    current = replacement;
    const canvas = current.canvas;
    for (const attr of old.canvas.attributes) {
      if (attr.name !== "width" && attr.name !== "height")
        canvas.setAttribute(attr.name, attr.value);
    }
    old.canvas.replaceWith(canvas);
    old.dispose();
    options.onFallback?.({ from: old.name, to: current.name, canvas, reason });
  }

  const lost =
    (source: BackendName): Lost =>
    (reason) => {
      void enqueue(async () => {
        if (disposed || current.name !== source) return;
        recover(reason);
      });
    };

  const candidates: BackendName[] =
    options.backend === "canvas2d"
      ? ["canvas2d"]
      : options.backend === "webgl2"
        ? ["webgl2", "canvas2d"]
        : ["webgpu", "webgl2", "canvas2d"];
  async function choose() {
    let failure: unknown;
    for (const name of candidates) {
      try {
        const backend =
          name === "webgpu"
            ? await webgpu(lost("webgpu"))
            : name === "webgl2"
              ? webgl2(lost("webgl2"))
              : canvas2d();
        if (failure)
          options.onFallback?.({
            from: candidates[0],
            to: name,
            canvas: backend.canvas,
            reason: failure,
          });
        return backend;
      } catch (error) {
        failure = error;
      }
    }
    throw failure;
  }
  current = await choose();
  return {
    get backend() {
      return current.name;
    },
    get canvas() {
      return current.canvas;
    },
    get revision() {
      return committed?.revision;
    },
    async render(input: Scene): Promise<FrameResult> {
      if (disposed) throw new Error("Renderer disposed");
      const revision = input.revision;
      const stale: FrameResult = { revision, status: "stale", rasterized: 0 };
      if (revision <= latest) return stale;
      const scene = snapshot(input, document.baseURI);
      latest = revision;
      loading?.abort();
      return enqueue(async () => {
        if (disposed || latest !== revision) return stale;
        try {
          loading = new AbortController();
          const fontsChanged = await resources.prepare(scene, loading.signal);
          loading = undefined;
          if (disposed || latest !== revision) return stale;
          let rasterized;
          try {
            rasterized = current.render(scene, resources, fontsChanged);
          } catch (error) {
            if (current.name === "canvas2d") throw error;
            recover(error, scene);
            rasterized = scene.layers.length;
          }
          committed = scene;
          return { revision, status: "rendered", rasterized };
        } catch (error) {
          loading = undefined;
          if (disposed || latest !== revision) return stale;
          latest = committed?.revision ?? -1;
          throw error;
        }
      });
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      loading?.abort();
      current.dispose();
      void queue.then(() => resources.dispose());
    },
  };
}
