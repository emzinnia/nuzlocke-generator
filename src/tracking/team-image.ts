import { ApiError, object } from "../api-input.ts";

export type Crop = { x: number; y: number; width: number; height: number };
export type ImageOptions = { signal?: AbortSignal; crop?: Crop };

async function bitmap(image: Blob) {
  if (!(image instanceof Blob) || !image.size || image.size > 12 * 1024 * 1024)
    throw new ApiError("Choose a PNG, JPEG or WebP up to 12 MB.", 422);
  const bytes = new Uint8Array(await image.slice(0, 12).arrayBuffer());
  const magic = (...prefix: number[]) => prefix.every((n, i) => n === bytes[i]);
  if (!magic(137, 80, 78, 71, 13, 10, 26, 10) && !magic(255, 216, 255) &&
    !(magic(82, 73, 70, 70) && String.fromCharCode(...bytes.slice(8)) === "WEBP"))
    throw new ApiError("Choose a PNG, JPEG or WebP screenshot.", 422);
  try { return await createImageBitmap(image); }
  catch { throw new ApiError("Couldn’t open this screenshot. Try a cropped PNG.", 422); }
}

// Strip metadata and bound both the image dimensions and the work the OCR
// engine can do. Small console fonts need magnifying before recognition.
async function pixels(image: Blob, crop?: Crop) {
  const picture = await bitmap(image);
  const canvas = document.createElement("canvas");
  try {
    const { x, y, width, height } = crop ?? { x: 0, y: 0, width: picture.width, height: picture.height };
    if (picture.width * picture.height > 16_000_000 || width < 20 || height < 10)
      throw new ApiError("Crop to the party list. Images must be at most 16 megapixels.", 422);
    if (![x, y, width, height].every(Number.isSafeInteger) || x < 0 || y < 0 ||
      x + width > picture.width || y + height > picture.height)
      throw new ApiError("Choose a region inside the screenshot.", 422);
    const scale = Math.min(3, 1800 / Math.max(width, height));
    const w = Math.round(width * scale), h = Math.round(height * scale);
    canvas.width = w + 32;
    canvas.height = h + 32;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new ApiError("Can’t read images in this browser.", 422);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(picture, x, y, width, height, 16, 16, w, h);
    const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob((data) =>
      data ? resolve(data) : reject(new ApiError("Couldn’t read this screenshot.", 422)), "image/png"));
    return new Uint8Array(await png.arrayBuffer());
  } finally {
    picture.close();
    canvas.width = canvas.height = 0;
  }
}

export async function recognizeTeam(image: Blob, options: ImageOptions = {}): Promise<string> {
  object(options, ["signal", "crop"]);
  const { signal, crop } = options;
  if (crop !== undefined) object(crop, ["x", "y", "width", "height"]);
  if (signal !== undefined && !(signal instanceof AbortSignal)) throw new ApiError("Supply an AbortSignal.");
  signal?.throwIfAborted();
  const bytes = await pixels(image, crop);
  signal?.throwIfAborted();
  const worker = new Worker(new URL("./team-ocr.ts", import.meta.url), { type: "module" });
  let timeout: number | undefined, abort: (() => void) | undefined;
  try {
    return await new Promise<string>((resolve, reject) => {
      abort = () => reject(signal?.reason);
      signal?.addEventListener("abort", abort, { once: true });
      const failed = () => reject(new ApiError("Can’t load the image reader. Reconnect or enter the team as text.", 503));
      worker.onerror = (e) => { e.preventDefault(); failed(); };
      worker.onmessageerror = failed;
      worker.onmessage = ({ data }) => typeof data.text === "string" ? resolve(data.text) : failed();
      timeout = window.setTimeout(() => reject(new ApiError("Reading took too long. Crop the image or enter text.", 408)), 45000);
      worker.postMessage(bytes, [bytes.buffer]);
    });
  } finally {
    if (abort) signal?.removeEventListener("abort", abort);
    window.clearTimeout(timeout);
    worker.terminate();
  }
}
