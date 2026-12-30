import { element } from "../save-preview.ts";
import type { Tracker } from "./controller.ts";
import type { Crop } from "./team-image.ts";

// Cropping changes only the portion sent to the local reader. The original
// image stays visible so the player can always check a number against it.
export function screenPicker(dialog: HTMLDialogElement, tracker: Tracker,
  start: () => void, finish: (text: string, message: string) => void) {
  const pane = element("section", "screen-picker");
  const pick = element("input", "");
  pick.type = "file";
  pick.hidden = true;
  pick.accept = "image/png,image/jpeg,image/webp";
  const choose = element("button", "primary", "Choose screenshot…");
  const hint = element("span", "", "or drop or paste an image here");
  const bar = element("div", "screen-buttons");
  bar.append(choose, hint, pick);
  const stage = element("div", "screen-stage");
  const frame = element("div", "screen-frame");
  const picture = element("img", "");
  picture.alt = "Your team screenshot";
  picture.draggable = false;
  const selection = element("span", "screen-selection");
  frame.append(picture, selection);
  const clip = element("button", "", "Read selection");
  const all = element("button", "", "Read whole image");
  const buttons = element("div", "screen-buttons");
  buttons.append(clip, all);
  const status = element("p", "screen-status");
  status.role = "status";
  const cancel = element("button", "", "Stop reading");
  stage.append(frame, element("small", "", "Drag over the party list to read just that area."), buttons);
  stage.hidden = cancel.hidden = true;
  pane.append(bar, stage, status, cancel);
  let url = "", image: File | undefined, request: AbortController | undefined;
  let crop: Crop | undefined;
  const reset = () => { crop = undefined; selection.hidden = clip.disabled = true; };
  function stop() {
    request?.abort();
    request = undefined;
    cancel.hidden = true;
    status.textContent = "";
  }
  cancel.onclick = () => { stop(); finish("", "Reading stopped. Paste or enter the list below."); };
  async function read() {
    if (!image) return;
    stop();
    start();
    const job = request = new AbortController();
    cancel.hidden = false;
    status.textContent = "Reading the team on this device…";
    try {
      const result = await tracker.api.recognizeTeam(image, { crop, signal: job.signal });
      if (job.signal.aborted) return;
      stop();
      finish(result, result ? "" : "No text found. Try a closer crop or enter the team below.");
    } catch (error) {
      if (job.signal.aborted) return;
      stop();
      finish("", (error as Error).message);
    }
  }
  function load(file?: File) {
    if (!file) return;
    stop();
    if (url) URL.revokeObjectURL(url);
    picture.removeAttribute("src");
    image = undefined;
    stage.hidden = true;
    reset();
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 12 * 1024 * 1024) {
      start();
      finish("", "Choose a PNG, JPEG or WebP up to 12 MB.");
      return;
    }
    image = file;
    picture.src = url = URL.createObjectURL(file);
    void read();
  }
  picture.onload = () => { stage.hidden = false; };
  clip.onclick = () => void read();
  all.onclick = () => { reset(); void read(); };
  pick.onchange = () => { load(pick.files?.[0]); pick.value = ""; };
  choose.onclick = () => pick.click();
  pane.ondragover = (e) => e.preventDefault();
  pane.ondrop = (e) => { e.preventDefault(); load(e.dataTransfer?.files[0]); };
  function paste(e: ClipboardEvent) {
    const file = e.clipboardData?.files[0];
    if (file) { e.preventDefault(); load(file); }
  }
  dialog.addEventListener("paste", paste);

  function point(e: PointerEvent) {
    const r = picture.getBoundingClientRect();
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) };
  }
  let origin: ReturnType<typeof point> | undefined;
  frame.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    frame.setPointerCapture(e.pointerId);
    origin = point(e);
    reset();
  };
  frame.onpointermove = (e) => {
    if (!origin || !e.isPrimary) return;
    const end = point(e);
    const x = Math.min(origin.x, end.x), y = Math.min(origin.y, end.y);
    const w = Math.abs(end.x - origin.x), h = Math.abs(end.y - origin.y);
    const px = (f: number) => Math.floor(f * picture.naturalWidth);
    const py = (f: number) => Math.floor(f * picture.naturalHeight);
    crop = { x: px(x), y: py(y), width: px(w), height: py(h) };
    clip.disabled = crop.width < 20 || crop.height < 10;
    selection.hidden = false;
    Object.assign(selection.style, { left: x * 100 + "%", top: y * 100 + "%", width: w * 100 + "%", height: h * 100 + "%" });
  };
  frame.onlostpointercapture = () => { origin = undefined; if (clip.disabled) reset(); };
  return {
    pane,
    dispose() {
      stop();
      dialog.removeEventListener("paste", paste);
      if (url) URL.revokeObjectURL(url);
      picture.removeAttribute("src");
    },
  };
}
