// Small images of the run's own, one on each line as "name | data:image/…". They travel with the
// run, so they sync, undo and save like its other fields and need nowhere else to live.
export type Picture = { id: string; src: string };
export const maxPicture = 12_000;
export const pictureSize = 96;
const maxSide = 256;

// A picture's real size, from its header. A tiny file can otherwise unpack to a huge image.
function sizeOf(type: string, data: string) {
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  } catch {
    return;
  }
  if (bytes.length < 33) return;
  const at = (i: number, text: string) => [...text].every((c, n) => bytes[i + n] === c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  if (type === "png") return at(0, "\x89PNG\r\n\x1a\n") && at(12, "IHDR") ? [view.getUint32(16), view.getUint32(20)] : undefined;
  if (!at(0, "RIFF") || !at(8, "WEBP")) return;
  if (at(12, "VP8X")) return [24, 27].map((i) => 1 + bytes[i] + (bytes[i + 1] << 8) + (bytes[i + 2] << 16));
  if (at(12, "VP8L")) return [1 + (view.getUint16(21, true) & 0x3fff), 1 + ((view.getUint32(21, true) >>> 14) & 0x3fff)];
  if (at(12, "VP8 ")) return [view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff];
}
function validImage(src: string, limit: number, sideLimit: number) {
  const [, type, data] = (src.length <= limit && src.match(/^data:image\/(png|webp);base64,([A-Za-z0-9+/]+={0,2})$/)) || [];
  const size = type && sizeOf(type, data);
  return !!size && size.every((side) => side > 0 && side <= sideLimit);
}
export const validPicture = (src: string) => validImage(src, maxPicture, maxSide);
// A result photo is printed larger than a badge. Keep the same two raster formats.
export const validPhoto = (src: string) => validImage(src, 120000, 640);
const read = (text: string) =>
  text.split("\n").map((line): Picture => {
    const at = line.indexOf(" | ");
    return { id: line.slice(0, Math.max(0, at)), src: line.slice(at + 3) };
  });
export function validPictures(text: string) {
  if (!text) return true;
  const all = read(text);
  return new Set(all.map((p) => p.id)).size === all.length && all.every((p) => /^[a-z0-9][a-z0-9-]{0,39}$/.test(p.id) && validPicture(p.src));
}
export const readPictures = (trainer?: { pictures?: string }) => (trainer?.pictures ? read(trainer.pictures) : []);
export const writePictures = (all: Picture[]) => all.map(({ id, src }) => id + " | " + src).join("\n");

// A checkpoint's icon names one of these as "own/name".
export const ownIcon = (id: string) => "own/" + id;
export const pictureFor = (icon = "", trainer?: { pictures?: string }) =>
  icon.startsWith("own/") ? readPictures(trainer).find((p) => ownIcon(p.id) === icon)?.src : undefined;
export function pictureName(name: string, taken: Picture[]) {
  const base = name.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+/, "").slice(0, 34).replace(/-+$/, "") || "image";
  let id = base;
  for (let n = 2; taken.some((p) => p.id === id); n++) id = base + "-" + n;
  return id;
}

// Shrinks a chosen file to a picture that fits.
export const readPicture = (file: Blob) => shrink(file, [pictureSize, 64, 48], validPicture);
export const readPhoto = (file: Blob) => shrink(file, [640, 500, 400, 320, 240, 160], validPhoto);
async function shrink(file: Blob, sizes: number[], valid: (src: string) => boolean) {
  const image = await createImageBitmap(file);
  try {
    for (const side of sizes) {
      const scale = Math.min(1, side / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const pen = canvas.getContext("2d")!;
      pen.imageSmoothingQuality = "high";
      pen.drawImage(image, 0, 0, canvas.width, canvas.height);
      // Sprites that weren't shrunk stay exact. Safari only writes PNG.
      const tries = [canvas.toDataURL("image/webp", 0.9), canvas.toDataURL()];
      if (scale === 1) tries.reverse();
      const fits = tries.find(valid);
      if (fits) return fits;
    }
  } finally {
    image.close();
  }
  throw Error("Too large");
}
