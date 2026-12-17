import { snapshot, type Scene } from "./scene.ts";
import { Resources, paintScene } from "./raster.ts";

async function onMainThread(scene: Scene, scale: number) {
  const resources = new Resources();
  const canvas = document.createElement("canvas");
  try {
    canvas.width = scene.width * scale;
    canvas.height = scene.height * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D unavailable");
    await resources.prepare(scene);
    paintScene(ctx, scene, resources, scale);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("PNG encoding failed"))),
        "image/png",
      ),
    );
  } finally {
    resources.dispose();
    canvas.width = canvas.height = 0;
  }
}

async function inWorker(scene: Scene, scale: number) {
  const worker = new Worker(new URL("./png-worker.ts", import.meta.url), { type: "module" });
  try {
    return await new Promise<Blob>((resolve, reject) => {
      worker.onmessage = ({ data }) =>
        data.blob ? resolve(data.blob) : reject(new Error(data.error));
      worker.onerror = (event) => reject(new Error(event.message || "PNG worker could not start"));
      worker.onmessageerror = () => reject(new Error("PNG worker result could not be decoded"));
      worker.postMessage({ scene, scale });
    });
  } finally {
    worker.terminate();
  }
}

export async function exportPng(input: Scene, { scale = 1, worker = true } = {}) {
  const scene = snapshot(input, document.baseURI, scale);
  const revision = scene.revision;
  if (worker && typeof Worker !== "undefined" && typeof OffscreenCanvas !== "undefined") {
    try {
      const blob = await inWorker(scene, scale);
      return { blob, revision, backend: "worker" as const };
    } catch {
      // Embedded browsers may expose OffscreenCanvas but block module workers or font loading.
    }
  }
  const blob = await onMainThread(scene, scale);
  return { blob, revision, backend: "canvas2d" as const };
}
