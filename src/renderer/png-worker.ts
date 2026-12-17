import type { Scene } from "./scene.ts";
import { Resources, paintScene } from "./raster.ts";

self.onmessage = async ({ data }: { data: { scene: Scene; scale: number } }) => {
  const { scene, scale } = data;
  const resources = new Resources();
  try {
    const surface = new OffscreenCanvas(scene.width * scale, scene.height * scale);
    const ctx = surface.getContext("2d");
    if (!ctx) throw new Error("OffscreenCanvas 2D unavailable");
    await resources.prepare(scene);
    paintScene(ctx, scene, resources, scale);
    const blob = await surface.convertToBlob({ type: "image/png" });
    self.postMessage({ blob });
  } catch (error) {
    self.postMessage({ error: String(error) });
  } finally {
    resources.dispose();
  }
};
