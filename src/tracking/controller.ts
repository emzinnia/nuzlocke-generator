import { ApiError, command, object } from "../api.ts";
import type { GameSave, Place } from "../game-save.ts";
import type { Client, View } from "../sync.ts";
import { trackingBase } from "../update.ts";
import type { Loss } from "./command.ts";
import type { Links } from "./review.ts";
import type { reviewSave } from "./save.ts";

type FileSource = { getFile(): Promise<File> };
type Options = { automatic: boolean; deaths: "review" | "manual" };
type Reading = ReturnType<typeof reviewSave>;
type Source = {
  run: string; game: string; version: string; handle?: FileSource; file: string;
  bytes?: Uint8Array; writing?: Uint8Array; save?: GameSave; reading?: Reading;
  boxes: Record<number, Place>; links: Links; ignored: Set<string>;
  lastBase?: string; lastRead?: number; applied: number; losses: number;
};
const equal = (a: Uint8Array, b?: Uint8Array) => b && a.length === b.length && !a.some((x, i) => x !== b[i]);
const errorText = (e: unknown) => e instanceof ApiError ? e.message : "Can’t read the save. Check file access or reconnect it.";
const maxSize = 0x80000 + 4095;
export function gameTracker(current: () => View | undefined, client: Client, changes: EventTarget, guest: boolean) {
  let source: Source | undefined;
  let options: Options = { automatic: true, deaths: "review" };
  let timer: number | undefined;
  let busy = false;
  let paused = false;
  let error = "";
  let pending: string | undefined;
  let epoch = 0;
  const updates = new EventTarget();
  const notify = () => updates.dispatchEvent(new Event("change"));
  function view() {
    const v = current();
    if (guest) throw new ApiError("Only the owner can connect a game.", 403);
    if (!v || v.run.deleted) throw new ApiError("Open a run first.", 409);
    return v;
  }
  function state() {
    const s = source;
    const stale = !!s?.reading && !!pending && s.reading.preview.command.base !== trackingBase(view().run);
    return structuredClone({
      connected: !!s, watching: !!s?.handle, paused, busy, error, options,
      ...(s && {
        run: s.run, file: s.file, trainer: s.save?.trainer, trainerId: s.save?.trainerId, lastRead: s.lastRead,
        applied: s.applied, losses: s.losses, boxes: s.boxes, pc: s.save?.boxes, party: s.reading?.preview.party,
      }),
      ...(s?.reading && pending && { pending: { id: pending, stale, ...s.reading.preview } }),
    });
  }
  function stop() {
    ++epoch;
    clearInterval(timer);
    source = undefined;
    paused = busy = false;
    pending = undefined;
    error = "";
    notify();
  }
  function compatible(s: Source) {
    const run = current()?.run;
    return run && !run.deleted && run.id === s.run && run.game === s.game && run.gameVersion === s.version;
  }
  changes.addEventListener("change", () => {
    if (!source) return;
    if (!compatible(source)) return stop();
    if (pending && source.reading?.preview.command.base !== trackingBase(view().run)) notify();
  });
  function configure(input: Partial<Options>) {
    object(input, ["automatic", "deaths"]);
    const next = { ...options, ...input };
    if (typeof next.automatic !== "boolean" || !["review", "manual"].includes(next.deaths))
      throw new ApiError("Choose how to track changes and deaths.", 422);
    options = next;
    notify();
    return state();
  }
  function needSource() {
    if (!source || !compatible(source)) throw new ApiError("Connect a save first.", 409);
    return source;
  }
  function accept(id: string, deaths: Loss[] = []) {
    const s = needSource();
    if (!s.reading || !pending || pending !== id) throw new ApiError("Review the current update.", 409);
    const v = view();
    if (v.conflict) throw new ApiError("Resolve the pending conflict first.", 409);
    const { preview, links } = s.reading;
    if (preview.command.base !== trackingBase(v.run)) throw new ApiError("The run changed. Refresh the review first.", 409);
    if (!Array.isArray(deaths) || deaths.some((loss) => !preview.candidates.some((c) => c.member === loss?.member)))
      throw new ApiError("Only confirm deaths shown in this review.", 422);
    let editId: string | undefined;
    if (preview.hasChanges || deaths.length) {
      const edit = command(v.run, { ...preview.command, deaths });
      if (!client.change(edit)) throw new ApiError("Couldn’t queue this update.", 409);
      editId = edit.id;
      s.applied++;
      s.losses += deaths.length;
    }
    s.lastBase = trackingBase(view().run);
    s.links = links;
    pending = undefined;
    error = "";
    notify();
    return { id: editId, ...state() };
  }
  function offer(s: Source, reading: Reading, force: boolean) {
    const { preview } = reading;
    const evidence = new Set(preview.candidates.map((c) => c.member));
    for (const id of s.ignored) if (!evidence.has(id)) s.ignored.delete(id);
    preview.candidates = options.deaths === "manual" ? [] : preview.candidates.filter((c) => !s.ignored.has(c.member));
    s.reading = reading;
    if (!force && !preview.hasChanges && !preview.candidates.length) {
      s.links = reading.links;
      return;
    }
    if (s.lastBase && s.lastBase !== preview.command.base)
      preview.warnings.push("Your run was edited since the last sync. Check the changes before applying.");
    pending = crypto.randomUUID();
    if (!force && options.automatic && !preview.candidates.length && !preview.warnings.length && !view().conflict)
      accept(pending);
  }
  async function reviewAgain(boxes?: Record<number, Place>, remember = false) {
    const s = needSource();
    if (!s.save || busy) throw new ApiError("Wait for the file to finish loading.", 409);
    const save = s.save;
    const [{ reviewSave, boxChoices }, { gameSaveBoxes }] = await Promise.all([import("./save.ts"), import("../game-save-boxes.ts")]);
    if (s !== source || !compatible(s) || s.save !== save) throw new ApiError("The source changed.", 409);
    if (boxes !== undefined) {
      const next = { ...s.boxes, ...boxChoices(boxes) };
      if (remember) gameSaveBoxes(save, boxes);
      s.boxes = next;
      s.ignored.clear();
    }
    offer(s, reviewSave(view().run, save, s.boxes, s.links), true);
    error = "";
    notify();
    return state();
  }
  async function check(provided?: Uint8Array, manual = true) {
    const s = needSource();
    if (busy || pending || paused) return state();
    const before = s.bytes;
    const issue = error;
    const token = ++epoch;
    const valid = () => token === epoch && s === source && compatible(s);
    busy = true;
    if (manual) notify();
    try {
      let bytes = provided;
      if (!bytes) {
        if (!s.handle) throw new ApiError("Choose a newer save to check again.", 409);
        const file = await s.handle.getFile();
        if (!valid()) return;
        if (file.size > maxSize) throw new ApiError("This file is too large for a game save.", 422);
        s.file = file.name;
        bytes = new Uint8Array(await file.arrayBuffer());
      }
      if (!valid()) return;
      if (equal(bytes, s.bytes)) {
        s.writing = undefined;
        if (error) { error = ""; notify(); }
        return;
      }
      // Emulators can rewrite the same file in several passes, even without
      // changing the file size or timestamp. Require two stable background reads.
      if (!manual && !equal(bytes, s.writing)) {
        s.writing = bytes;
        return;
      }
      const [{ trackedSave, reviewSave }, { gameSaveBoxes }] = await Promise.all([import("./save.ts"), import("../game-save-boxes.ts")]);
      if (!valid()) return;
      const save = await trackedSave(view().run, bytes);
      if (!valid()) return;
      if (s.save && (save.trainerId !== s.save.trainerId || save.trainer !== s.save.trainer))
        throw new ApiError("The trainer changed. Disconnect before switching saves.", 409);
      const boxes = { ...gameSaveBoxes(save), ...s.boxes };
      const first = !s.save;
      const reading = reviewSave(view().run, save, boxes, s.links);
      Object.assign(s, { save, bytes, boxes, writing: undefined, lastRead: Date.now() });
      error = "";
      offer(s, reading, first || !s.handle);
      notify();
    } catch (e) {
      if (valid()) {
        const message = errorText(e);
        if (error !== message) { error = message; notify(); }
        if (manual) throw new ApiError(message, e instanceof ApiError ? e.status : 409);
      }
    } finally {
      if (valid()) {
        busy = false;
        if (manual || issue !== error || s.bytes !== before) notify();
      }
    }
  }
  async function connect(input: FileSource | Uint8Array, fileName = "Game save") {
    const { run } = view();
    if (input instanceof Uint8Array && input.length > maxSize) throw new ApiError("This file is too large for a game save.", 422);
    const bytes = input instanceof Uint8Array ? new Uint8Array(input) : undefined;
    if (!bytes && typeof (input as FileSource)?.getFile !== "function") throw new ApiError("Choose a file or a read-only file handle.", 422);
    if (typeof fileName !== "string") throw new ApiError("Choose a valid game save.", 422);
    if (source && pending) throw new ApiError("Finish or skip the current review before connecting another save.", 409);
    const last = bytes && !source?.handle && source && compatible(source) ? source : undefined;
    stop();
    source = last ?? { run: run.id, game: run.game, version: run.gameVersion, boxes: {}, links: new Map(), ignored: new Set(), applied: 0, losses: 0, file: fileName };
    if (bytes) source.file = fileName;
    else {
      source.handle = input as FileSource;
      timer = window.setInterval(() => {
        if (!busy && !paused && !pending && source?.handle) void check(undefined, false);
      }, 1500);
    }
    await check(bytes);
    return state();
  }
  return {
    current, updates, reading: () => source?.reading,
    api: {
      state, connect, configure, refresh: reviewAgain,
      check: async () => { await check(); return state(); },
      apply(id: string, deaths: Loss[] = []) {
        const s = needSource();
        const candidates = s.reading?.preview.candidates ?? [];
        const result = accept(id, deaths);
        for (const c of candidates) if (!deaths.some((d) => d.member === c.member)) s.ignored.add(c.member);
        return result;
      },
      skip(id: string) {
        needSource();
        if (!pending || id !== pending) throw new ApiError("Review the current update.", 409);
        pending = undefined;
        error = "";
        notify();
        return state();
      },
      pause(value = true) {
        needSource();
        if (typeof value !== "boolean") throw new ApiError("Supply true or false.", 422);
        paused = value;
        ++epoch;
        busy = false;
        notify();
        return state();
      },
      disconnect() { stop(); return state(); },
      readSave: async (bytes: Uint8Array, options: object = {}) => {
        const run = view().run;
        if (!(bytes instanceof Uint8Array)) throw new ApiError("Pass the save’s bytes.");
        const copy = new Uint8Array(bytes);
        const input = structuredClone(options);
        const { readTrackedSave } = await import("./save.ts");
        return structuredClone(await readTrackedSave(run, copy, input));
      },
    },
  };
}
export type Tracker = ReturnType<typeof gameTracker>;
