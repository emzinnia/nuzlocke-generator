import type { Scene } from "./scene.ts";
import { paintScene, type Resources } from "./raster.ts";
import { Atlas, type Page } from "./atlas.ts";

export type BackendName = "webgpu" | "webgl2" | "canvas2d";
export interface Backend {
  name: BackendName;
  canvas: HTMLCanvasElement;
  render(scene: Scene, resources: Resources, fontsChanged: boolean): number;
  dispose(): void;
}
export type Lost = (error: Error) => void;

export function resize(canvas: HTMLCanvasElement, scene: Scene) {
  if (canvas.width !== scene.width) canvas.width = scene.width;
  if (canvas.height !== scene.height) canvas.height = scene.height;
}

export function canvas2d(): Backend {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D unavailable");
  return {
    name: "canvas2d",
    canvas,
    render(scene, resources) {
      resize(canvas, scene);
      paintScene(ctx, scene, resources);
      return scene.layers.length;
    },
    dispose() {
      canvas.width = canvas.height = 0;
    },
  };
}

// Both GPU drivers retain page textures. Only new or invalidated tiles cross the CPU/GPU boundary.
export function compositor<T>(config: {
  name: BackendName;
  canvas: HTMLCanvasElement;
  maxSize: number;
  allocate(page: Page): T;
  free(texture: T): void;
  draw(pages: Page[], textures: T[]): void;
  close(): void;
}): Backend {
  const atlas = new Atlas();
  const textures: T[] = [];
  function clear() {
    for (const texture of textures) config.free(texture);
    textures.length = 0;
  }
  return {
    name: config.name,
    canvas: config.canvas,
    render(scene, resources, fontsChanged) {
      if (
        Math.max(scene.width, scene.height) > config.maxSize ||
        scene.layers.some((l) => Math.max(l.width, l.height) > config.maxSize)
      )
        throw new Error("Scene exceeds the GPU texture limit");
      resize(config.canvas, scene);
      const { resized, rasterized } = atlas.update(scene, resources, fontsChanged);
      if (resized) {
        clear();
        for (const page of atlas.pages) textures.push(config.allocate(page));
      }
      config.draw(atlas.pages, textures);
      return rasterized;
    },
    dispose() {
      clear();
      atlas.dispose();
      config.close();
    },
  };
}
