import { ApiError } from "./api-input.ts";
import { layouts, nextOutput } from "./stream.ts";
import { browserFrame, type Control, type Output } from "./stream-client.ts";
import { streamQueue } from "./stream-queue.ts";
import type { View } from "./sync.ts";

// Hosted owners can capture an ordinary local window. Only a rendered image
// goes in it. There is no hosted viewer URL, database record or bearer token.
export function streamWindow(current: () => View, changes: EventTarget) {
  const events = new EventTarget();
  let owner = "";
  let popup: Window | null = null;
  let img: HTMLImageElement | undefined;
  let source: ReturnType<typeof nextOutput> | undefined;
  let feed: ReturnType<typeof streamQueue> | undefined;
  let ticket = 0, revision = -1, lastAck = 0;
  let stalled = false, url = "";
  let image: string | null = null;

  function connected() {
    try {
      return !!popup && !popup.closed && !!img && popup.document === img.ownerDocument;
    } catch { return false; }
  }
  function display(next: string | null) {
    image = next;
    URL.revokeObjectURL(url);
    url = "";
    if (!img || !connected()) return;
    if (!next) {
      img.hidden = true;
      img.removeAttribute("src");
      return;
    }
    img.hidden = false;
    img.src = url = URL.createObjectURL(new Blob([next], { type: "image/svg+xml" }));
  }
  function stop() {
    ticket++;
    revision = -1;
    feed?.close();
    feed = undefined;
    lastAck = 0;
    stalled = false;
  }
  function close() {
    stop();
    display(null);
    if (connected()) popup?.close();
    popup = null;
    img = undefined;
    if (source && source.mode !== "hidden")
      source = { ...source, mode: "hidden", version: source.version + 1 };
  }
  function open(config: NonNullable<Output["config"]>) {
    if (!connected()) {
      const { width, height } = layouts[config.layout];
      const scale = Math.min(1, window.screen.availWidth * 0.85 / width, window.screen.availHeight * 0.85 / height);
      popup = window.open("", "_blank", "popup,width=" + Math.round(width * scale) + ",height=" + Math.round(height * scale));
      if (!popup) throw new ApiError("Allow pop-ups for this site and try again.", 409);
      popup.opener = null;
      const doc = popup.document;
      doc.title = "Nuzlocke · Stream";
      doc.body.style.cssText = "margin:0;overflow:hidden;display:grid;width:100vw;height:100vh;place-items:center";
      img = doc.createElement("img");
      img.alt = "";
      img.hidden = true;
      img.style.cssText = "width:100vw;height:100vh;object-fit:contain";
      img.onload = () => { lastAck = Date.now(); stalled = false; };
      img.onerror = () => { stalled = !!image; };
      doc.body.replaceChildren(img);
    }
    img!.ownerDocument.body.style.background = config.transparent ? "#00ff00" : config.theme.background;
  }
  async function paint() {
    const view = current();
    if (!source || !feed || (source.mode !== "live" && source.mode !== "test")) return;
    const sample = source.mode === "test";
    if (sample ? revision >= 0 : view.status !== "Synced" || view.confirmed.revision === revision) return;
    const request = ++ticket;
    revision = view.confirmed.revision;
    try {
      const frame = await browserFrame(view.confirmed, source.config, sample);
      if (ticket === request && connected()) feed.push(frame);
    } catch {
      if (ticket === request) { revision = -1; stalled = true; display(null); }
    }
  }
  function sync() {
    const view = current();
    if (!view || view.run.id !== owner || view.run.deleted) {
      close();
      source = undefined;
      owner = view?.run.id ?? "";
    } else if (popup && !connected()) close();
    else void paint();
  }
  changes.addEventListener("change", sync);
  window.addEventListener("pagehide", close);
  function requireRun(id: string) {
    sync();
    if (!owner || owner !== id || current().run.deleted) throw new ApiError("No active run.", 409);
  }
  function describe(preview: boolean): Output {
    return structuredClone({
      available: true, mode: source?.mode ?? "hidden", url: null, config: source?.config ?? null,
      version: source?.version ?? 0, connections: connected() ? 1 : 0,
      stalled, lastAck, ...(preview && { image }),
    });
  }
  return {
    events,
    async read(id: string, preview = false) {
      requireRun(id);
      return describe(preview);
    },
    async control(id: string, input: Control) {
      requireRun(id);
      const next = nextOutput(current().confirmed, source, structuredClone(input));
      if (next.mode === "live" && current().status !== "Synced") throw new ApiError("Wait for sync.", 409);
      if (next.mode === "live" || next.mode === "test") open(next.config);
      const held = feed?.held ?? null;
      stop();
      source = next;
      if (source.mode === "hidden") close();
      else if (source.mode === "held") display(held);
      else {
        display(null);
        feed = streamQueue(source.mode === "test" ? 0 : source.config.delay, display);
        await paint();
      }
      events.dispatchEvent(new Event("change"));
      return describe(false);
    },
  };
}
export type Capture = ReturnType<typeof streamWindow>;
