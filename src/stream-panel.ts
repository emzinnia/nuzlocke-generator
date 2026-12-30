import { colorPicker } from "./ui/color-picker.ts";
import { ApiError } from "./api.ts";
import type { View } from "./sync.ts";
import {
  layouts,
  streamDefaults,
  streamTheme,
  type StreamAction,
  type StreamConfig,
} from "./stream.ts";
import { readOutput, controlOutput, streamPreview, type Output } from "./stream-client.ts";
import type { Capture } from "./stream-window.ts";
import { presets, fonts, type Theme } from "./themes/theme.ts";
import type { stylePanel } from "./themes/panel.ts";
import "./stream.css";

export function streamPanel(
  current: () => View,
  style: ReturnType<typeof stylePanel>,
  changes: EventTarget,
  capture?: Capture,
) {
  const get = <T extends HTMLElement = HTMLButtonElement>(id: string) =>
    document.getElementById(id) as T;
  const modal = get<HTMLDialogElement>("stream"),
    badge = get("stream-badge");
  const fields = get<HTMLFieldSetElement>("stream-fields");
  colorPicker(fields, () => current().run);
  const field = (name: string) =>
    fields.querySelector<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>("[name=" + name + "]")!;
  const base = field("base") as HTMLSelectElement;
  const stage = get("stream-stage"),
    img = stage.querySelector("img")!,
    caption = stage.querySelector("span")!;
  const message = get("stream-message"),
    live = get("stream-live"),
    copy = get("stream-copy"),
    rotate = get("stream-rotate");
  const buttons = Array.from(
    modal.querySelectorAll<HTMLButtonElement>('button[id^="stream-"]:not(#stream-close)'),
  );
  const source = capture ?? { read: readOutput, control: controlOutput };
  if (capture) {
    copy.hidden = true;
    get("stream-local").hidden = true;
    get("stream-window").hidden = false;
    get("stream-key").textContent = "Green screen";
  }
  for (const [key, { name }] of Object.entries(layouts))
    (field("layout") as HTMLSelectElement).add(new Option(name, key));
  for (const name of Object.keys(fonts)) (field("font") as HTMLSelectElement).add(new Option(name));
  let choices: Theme[] = [];
  let runId = "",
    state: Output | undefined,
    draft: StreamConfig,
    audience = false,
    busy = false,
    dirty = false;
  let request = 0,
    draw = 0,
    objectURL = "",
    lastImage: string | null = null;
  const modes = { hidden: "Hidden", held: "Held", live: "Live", test: "Test" };
  function setFields() {
    for (const [key, value] of Object.entries({ ...draft, ...draft.theme })) {
      if (key === "theme" || key === "design") continue;
      const el = field(key);
      if (key === "delay" && el instanceof HTMLSelectElement && !Array.from(el.options).some((o) => o.value === String(value)))
        el.add(new Option(value + " seconds", String(value)));
      if (el instanceof HTMLInputElement && el.type === "checkbox") el.checked = Boolean(value);
      else el.value = String(value);
    }
  }
  function customOption() {
    if (!base.querySelector('[value="custom"]')) {
      const option = new Option("Custom", "custom");
      option.disabled = true;
      base.add(option);
    }
    base.value = "custom";
  }
  function reset() {
    choices = [style.current, ...presets, ...style.library.map((s) => s.theme)];
    base.replaceChildren(
      new Option("Image theme", "0"),
      ...presets.map((t, i) => new Option(t.design, String(i + 1))),
      ...style.library.map((s, i) => new Option(s.name, String(i + presets.length + 1))),
    );
    const match = choices.findIndex(
      (t) => JSON.stringify(streamTheme(t)) === JSON.stringify(draft.theme),
    );
    if (match < 0) customOption();
    else base.value = String(match);
    setFields();
  }
  function status() {
    const mode = state?.mode ?? "hidden";
    badge.hidden = mode === "hidden";
    badge.dataset.mode = mode;
    badge.textContent = modes[mode];
    badge.ariaLabel = "Stream · " + modes[mode];
    if (!modal.open || !runId) return;
    const ok = !!state?.available && !busy;
    const saved = current().status === "Synced";
    const health = !state?.available
      ? "Source unavailable"
      : state.stalled
        ? "Frame stalled"
        : !state.connections
          ? capture ? "Window closed" : "No source connected"
          : capture ? (state.lastAck ? "Window open" : "Waiting for frame")
          : state.connections +
            " connected" +
            (state.lastAck ? " · Frame received" : " · Waiting for frame");
    get("stream-health").textContent = state
      ? modes[mode] + " · " + health
      : "Source status unknown";
    get("stream-title").textContent = current().run.title;
    get("draft").setAttribute("aria-pressed", String(!audience));
    get("audience").setAttribute("aria-pressed", String(audience));
    get("audience").disabled = !ok;
    fields.disabled = audience || busy;
    for (const b of buttons) b.disabled = !ok;
    rotate.hidden = !state?.url;
    get("stream-hide").hidden = mode === "hidden";
    get("stream-hold").hidden = mode !== "live";
    get("stream-test").hidden = mode === "live" || mode === "held" || audience;
    live.textContent = mode === "held" ? "Resume" : mode === "live" ? "Apply changes" : "Go live";
    live.hidden = mode === "live" && (!dirty || audience);
    live.disabled = !ok || !saved;
    if (audience && (mode === "test" || mode === "hidden")) live.textContent = "Review draft";
    if (!saved && state?.available) get("stream-health").textContent += " · Waiting for sync";
  }
  async function preview() {
    const ticket = ++draw;
    const layout = layouts[((audience && state?.config) || draft).layout];
    stage.classList.toggle("tall", layout.columns !== 6);
    get("stream-size").textContent = layout.width + " × " + layout.height + " px";
    const image = audience ? (state?.image ?? null) : await streamPreview(current().run, draft);
    if (ticket !== draw || !modal.open) return;
    caption.textContent = !image
      ? (state?.mode === "live" && state.config?.delay ? "Waiting for delayed frame" : "Source hidden")
      : !audience && !image.includes('class="score"') && !current().run.members.some((m) => m.slot && !m.details?.hidden)
        ? "Empty party"
        : "";
    if (image === lastImage) return;
    lastImage = image;
    URL.revokeObjectURL(objectURL);
    img.hidden = !image;
    if (image)
      img.src = objectURL = URL.createObjectURL(new Blob([image], { type: "image/svg+xml" }));
  }
  function accept(next: Output) {
    const changed = next.version !== state?.version;
    state = next;
    if (modal.open && changed && !dirty) {
      draft = structuredClone({ ...streamDefaults(style.current), ...state.config });
      reset();
    }
    status();
    if (modal.open && (audience ? "image" in next : changed)) void preview();
  }
  async function refresh() {
    if (busy || !runId) return;
    const ticket = ++request;
    try {
      const next = await source.read(runId, modal.open && audience);
      if (ticket === request) accept(next);
    } catch {
      if (ticket !== request) return;
      state = undefined;
      if (audience) {
        audience = false;
        void preview();
      }
      status();
    }
  }
  function sync() {
    const run = current()?.run;
    const id = run && !run.deleted ? run.id : "";
    get("open-stream").disabled = !id;
    if (runId !== id) {
      modal.close();
      request++;
      runId = id;
      state = undefined;
      busy = false;
      void refresh();
    } else if (modal.open) {
      if (!audience) void preview();
      else void refresh();
    }
    status();
  }
  changes.addEventListener("change", sync);
  capture?.events.addEventListener("change", () => void refresh());
  sync();
  window.setInterval(() => {
    if (modal.open || (!document.hidden && state?.mode !== "hidden")) void refresh();
  }, 2500);
  window.addEventListener("focus", () => void refresh());
  function background(btn: HTMLButtonElement) {
    stage.dataset.bg = btn.dataset.bg;
    for (const b of backdrops) b.setAttribute("aria-pressed", String(b === btn));
  }
  const backdrops = modal.querySelectorAll<HTMLButtonElement>("button[data-bg]");
  for (const b of backdrops) b.onclick = () => background(b);
  background(backdrops[0]);
  get("open-stream").onclick = badge.onclick = () => {
    get("menu").hidePopover();
    dirty = audience = false;
    message.textContent = "";
    draft = structuredClone({ ...streamDefaults(style.current), ...state?.config });
    reset();
    modal.showModal();
    status();
    void preview();
    void refresh();
  };
  get("stream-close").onclick = () => modal.close();
  modal.onclose = () => {
    draw++;
    URL.revokeObjectURL(objectURL);
    img.hidden = true;
    lastImage = null;
    if (state) delete state.image;
  };
  get("draft").onclick = () => {
    audience = false;
    status();
    void preview();
  };
  function showAudience() {
    audience = true;
    draw++;
    img.hidden = true;
    lastImage = null;
    caption.textContent = "Loading audience view…";
  }
  get("audience").onclick = () => {
    showAudience();
    status();
    void refresh();
  };
  fields.oninput = (event) => {
    const el = event.target as HTMLInputElement | HTMLSelectElement | HTMLButtonElement;
    if (el === base) {
      if (el.value === "custom") return;
      draft.theme = streamTheme(choices[Number(el.value)]);
      reset();
    } else if (el instanceof HTMLInputElement && el.type === "checkbox")
      Object.assign(draft, { [el.name]: el.checked });
    else if (el.name === "delay") draft.delay = Number(el.value);
    else if (el.name === "layout") draft.layout = el.value as StreamConfig["layout"];
    else {
      Object.assign(draft.theme, { [el.name]: el.type === "range" ? Number(el.value) : el.value });
      customOption();
    }
    dirty = true;
    message.textContent = "";
    status();
    void preview();
  };
  async function apply(action: StreamAction) {
    if (!state || busy) return;
    const ticket = ++request;
    busy = true;
    message.textContent = "";
    status();
    const configure = ["configure", "live", "test"].includes(action);
    try {
      const next = await source.control(runId, {
        version: state.version,
        action,
        revision: current().confirmed.revision,
        ...(configure ? { config: draft } : {}),
      });
      if (ticket !== request) return;
      if (configure) dirty = false;
      if (action === "test" || action === "hold") showAudience();
      else audience = false;
      accept(next);
      if (action === "rotate")
        message.textContent = "Old URL disabled. Copy the new URL to reconnect.";
      return next;
    } catch (error) {
      if (ticket === request)
        message.textContent =
          error instanceof ApiError
            ? error.message
            : "Could not confirm the change. Check the source status.";
    } finally {
      if (ticket === request) {
        busy = false;
        status();
        void refresh();
        if (!audience) void preview();
      }
    }
  }
  copy.onclick = async () => {
    const saveDraft = !state?.url || (state.mode === "hidden" && dirty && !audience);
    const url = saveDraft ? (await apply("configure"))?.url : state?.url;
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      message.textContent = "OBS URL copied.";
    } catch {
      window.prompt("Copy the private OBS URL", url);
    }
  };
  live.onclick = () => {
    if (audience && state?.mode !== "held") get("draft").click();
    else void apply(state?.mode === "held" ? "resume" : "live");
  };
  get("stream-test").onclick = () => void apply("test");
  get("stream-hide").onclick = () => void apply("hide");
  get("stream-hold").onclick = () => void apply("hold");
  rotate.onclick = () => {
    if (confirm("Hide the source and disable its current URL?")) void apply("rotate");
  };
}
