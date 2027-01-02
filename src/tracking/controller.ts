import { ApiError, command, object } from "../api.ts";
import { isDead } from "../box.ts";
import type { GameSave, Place } from "../game-save.ts";
import { archiveLimit, gameSaveName, type GameSaveArchive } from "../game-save-backups.ts";
import { gameSaveBoxes } from "../game-save-boxes.ts";
import { deathFor, locationOf } from "../run.ts";
import type { Client, View } from "../sync.ts";
import { trackingBase } from "../update.ts";
import { partyMembers } from "../utils/pokemon.ts";
import { connection, linkOptions } from "./connection.ts";
import { createScript } from "./mgba-script.ts";
import { preset, readMGBA, supportsMGBA } from "./mgba.ts";
import { melonDSBridge, readMelonDS, supportsMelonDS } from "./melonds.ts";
import { checkPlayer, layoutReview, readLayout, type Sample as LayoutSample } from "./layout-source.ts";
import { checkLayout, exampleLayout, exampleMemoryLayout, exampleSample } from "../rom/layout.mjs";
import { readScreen } from "./screen.ts";
import { matchChoices, type Choices } from "./matches.ts";
import { labels, type LinkSettings, type LiveInfo } from "./sources.ts";
import { liveReview, possibleWipe, readLive, rewound, validateFrame, type Frame } from "./frame.ts";
import type { Battle, Loss } from "./command.ts";
import type { Links } from "./review.ts";
import { boxChoices, readTrackedSave, reviewSave, trackedSave } from "./save.ts";

type FileSource = { getFile(): Promise<File> };
type Options = { automatic: boolean; deaths: "review" | "manual" | "automatic" };
type Reading = ReturnType<typeof reviewSave>;
type Sample = LiveInfo & { resumed: boolean };
type Live = {
  preset?: "radical-red-4.1"; settings: LinkSettings; close?: () => void; active?: Sample; previous?: Frame; resumed: boolean;
  queued: Sample[]; skipped?: string; network: string;
};
type Source = {
  live?: Live;
  layout?: LayoutSample;
  run: string; game: string; version: string; handle?: FileSource; file: string;
  bytes?: Uint8Array; writing?: Uint8Array; save?: GameSave; reading?: Reading;
  backupId?: string | null;
  boxes: Record<number, Place>; links: Links; ignored: Set<string>;
  lastBase?: string; lastRead?: number; hpBase?: string; applied: number;
  losses: Map<string, { entry: string; active: boolean }>;
};
const equal = (a: Uint8Array, b?: Uint8Array) => b && a.length === b.length && !a.some((x, i) => x !== b[i]);
const errorText = (e: unknown) => e instanceof ApiError ? e.message : "Can’t read the save. Check file access or reconnect it.";
const maxSize = 0x80000 + 4095;
export function gameTracker(current: () => View | undefined, client: Client, changes: EventTarget, guest: boolean, archive?: GameSaveArchive) {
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
        run: s.run, file: s.file, trainer: s.save?.trainer, trainerId: s.save?.trainerId ?? s.layout?.trainerId, ...(s.layout && { layout: true }), lastRead: s.lastRead,
        applied: s.applied, losses: [...s.losses.values()].filter(d => d.active).length,
        ...(s.backupId !== undefined && { backupId: s.backupId }),
        boxes: s.boxes, pc: s.save?.boxes, party: s.reading?.preview.party,
      }),
      ...(s?.live && { live: {
        ...(s.live.settings.layout && { layout: true }),
        ...(s.live.preset && { preset: s.live.preset }),
        source: s.live.settings.source, label: s.live.active?.label, player: s.live.active?.player,
        run: s.live.active?.run, location: s.live.active?.frame.location, opponent: s.live.active?.frame.opponent,
        badges: s.live.active?.frame.badges, time: s.live.active?.frame.time, wipe: s.live.active?.frame.wipe,
        offline: s.live.active?.offline, queued: s.live.queued.length, network: s.live.network,
      } }),
      ...(s?.reading && pending && { pending: { id: pending, stale, ...s.reading.preview } }),
    });
  }
  function stop() {
    ++epoch;
    clearInterval(timer);
    source?.live?.close?.();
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
  // A one-time forecast starts with the whole reviewed party. Silently
  // defaulting a missing or fainted member to full HP can change a switch.
  function analysisHP() {
    const s = source;
    if (!s || !compatible(s) || guest) return;
    const { run, conflict } = view();
    const live = s.live;
    if (paused) return { reason: "Resume tracking to copy HP." };
    if (error || live?.network || live?.resumed || live?.active?.offline || !s.reading)
      return { reason: "Waiting for a game reading." };
    if (pending || live?.queued.length || conflict || !s.hpBase || s.hpBase !== trackingBase(run))
      return { reason: "Review the party in Connect game first." };
    const { party, identities } = s.reading.preview;
    if (identities.some(m => m.slot && m.check)) return { reason: "Check the party matches in Connect game." };
    const members = partyMembers(run.members).filter(m => !m.details?.egg);
    if (!members.length) return;
    const health: Record<string, { hp: number }> = {};
    for (const m of members) {
      const row = party.find(p => p.member === m.id);
      if (!row || row.fallen || row.species !== m.species || row.level !== m.level)
        return { reason: "The tracked party doesn’t match this run." };
      const { hp, maxHp } = row;
      if (hp === 0) return { reason: "A party member has 0 HP. Check the party first." };
      if (!hp || !maxHp || maxHp !== Number(m.details?.["HP Stat"]))
        return { reason: "The game and run need matching HP stats." };
      health[m.id] = { hp: hp * 100 / maxHp };
    }
    return { conditions: { party: health } };
  }
  changes.addEventListener("change", () => {
    if (!source) return;
    if (!compatible(source)) return stop();
    const { run } = view();
    let changed = false;
    // A different tab, Undo or Redo can change the journal while the
    // source is paused or sending the very same party over and over.
    for (const [member, loss] of source.losses) {
      const active = deathFor(run, member)?.id === loss.entry;
      if (loss.active === active) continue;
      loss.active = active;
      if (!active && source.reading?.evidence.has(member)) source.ignored.add(member);
      changed = true;
    }
    for (const slot of source.reading?.preview.party ?? []) {
      const old = run.members.find(m => m.id === slot.member);
      const fallen = !!old && (!!deathFor(run, slot.member) || run.boxes.some(b => b.id === locationOf(old) && isDead(b)));
      if (fallen === slot.fallen) continue;
      slot.fallen = fallen;
      changed = true;
    }
    if (changed || (pending && source.reading?.preview.command.base !== trackingBase(run))) notify();
  });
  function configure(input: Partial<Options>) {
    object(input, ["automatic", "deaths"]);
    const next = { ...options, ...input };
    if (typeof next.automatic !== "boolean" || !["review", "manual", "automatic"].includes(next.deaths))
      throw new ApiError("Choose how to track changes and deaths.", 422);
    options = next;
    notify();
    return state();
  }
  function needSource() {
    if (!source || !compatible(source)) throw new ApiError("Connect a save first.", 409);
    return source;
  }
  function accept(id: string, deaths: Loss[] = [], battle?: Battle) {
    const s = needSource();
    checkReview(s, id);
    const v = view();
    if (v.conflict) throw new ApiError("Resolve the pending conflict first.", 409);
    const { preview, links } = s.reading;
    if (!Array.isArray(deaths) || deaths.some((loss) => !preview.candidates.some((c) => c.member === loss?.member)))
      throw new ApiError("Only confirm deaths shown in this review.", 422);
    let editId: string | undefined;
    if (preview.hasChanges || deaths.length || battle !== undefined) {
      const edit = command(v.run, { ...preview.command, deaths, ...(battle !== undefined && { battle }) });
      if (!client.change(edit)) throw new ApiError("Couldn’t queue this update.", 409);
      editId = edit.id;
      s.applied++;
      for (const { member } of deaths) {
        const entry = deathFor(view().run, member);
        if (entry) s.losses.set(member, { entry: entry.id, active: true });
      }
      for (const m of preview.party) if (deaths.some((loss) => loss.member === m.member)) m.fallen = true;
    }
    s.lastBase = trackingBase(view().run);
    s.hpBase = s.lastBase;
    if (s.live) s.live.skipped = undefined;
    s.links = links;
    pending = undefined;
    error = "";
    notify();
    drain(s);
    return { id: editId, ...state() };
  }
  function offer(s: Source, reading: Reading, force: boolean) {
    const { preview } = reading;
    force ||= !s.lastBase;
    for (const id of s.ignored) if (!reading.evidence.has(id)) s.ignored.delete(id);
    preview.candidates = options.deaths === "manual" ? [] : preview.candidates.filter((c) => !s.ignored.has(c.member));
    s.reading = reading;
    if (!force && !preview.hasChanges && !preview.candidates.length && !preview.identities.some((r) => r.check)) {
      s.hpBase = preview.command.base;
      s.links = reading.links;
      return;
    }
    if (s.lastBase && s.lastBase !== preview.command.base)
      preview.warnings.push("Your run was edited since the last sync. Check the changes before applying.");
    pending = crypto.randomUUID();
    const safe = s.live && options.deaths === "automatic" && preview.candidates.every((c) => c.confirmed);
    if (!force && options.automatic && (!preview.candidates.length || safe) && !preview.warnings.length && !view().conflict)
      accept(pending, preview.candidates.map(({ member, cause }) => ({ member, ...(cause && { cause }) })));
  }
  function checkReview(s: Source, id: string): asserts s is Source & { reading: Reading } {
    if (s !== source || !s.reading || !pending || id !== pending)
      throw new ApiError("Review the current update.", 409);
    if (s.reading.preview.command.base !== trackingBase(view().run))
      throw new ApiError("The run changed. Refresh the review first.", 409);
    if (s.live?.settings.source === "melonds") checkPlayer(view().run, s.live.active?.player);
  }
  async function reviewAgain(boxes?: Record<number, Place>, remember = false, matches?: { id: string; choices: Choices }) {
    const s = needSource();
    if (matches) checkReview(s, matches.id);
    if (s.layout) {
      offer(s, layoutReview(view().run, s.layout, s.links, matches?.choices), true);
      notify();
      return state();
    }
    if (s.live?.active) {
      const { active, previous } = s.live;
      offer(s, previewLive(s, active, previous, matches?.choices), true);
      error = "";
      notify();
      return state();
    }
    if (!s.save || busy) throw new ApiError("Wait for the file to finish loading.", 409);
    const save = s.save;
    if (boxes !== undefined) {
      const next = { ...s.boxes, ...boxChoices(boxes) };
      if (remember) gameSaveBoxes(save, boxes);
      s.boxes = next;
      s.ignored.clear();
    }
    offer(s, reviewSave(view().run, save, s.boxes, s.links, matches?.choices), true);
    error = "";
    notify();
    return state();
  }
  async function keepFile(s: Source, bytes: Uint8Array, save?: GameSave, reading?: Reading) {
    if (!archive) return;
    try {
      const name = s.file === "Game save" ? "Game save.sav" : s.file;
      const point = save && reading
        ? await archive.add(bytes, name, save, reading.change)
        : await archive.backup(bytes, name);
      s.backupId = point.id;
    } catch {
      s.backupId = null;
    }
  }
  async function check(provided?: Uint8Array, manual = true) {
    const s = needSource();
    if (s.live) throw new ApiError("This source sends live updates.", 409);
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
        const selecting = manual && !s.save;
        if (file.size > (selecting ? archiveLimit : maxSize)) throw new ApiError("This file is too large for a game save.", 422);
        s.file = file.name;
        bytes = new Uint8Array(await file.arrayBuffer());
      }
      if (!valid()) return;
      if (equal(bytes, s.bytes)) {
        // An explicit repeat selection is a new upload. Polling an unchanged file isn't.
        if (provided) await keepFile(s, bytes, s.save, s.reading);
        if (!valid()) return;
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
      let save: GameSave, boxes: Record<number, Place>, reading: Reading;
      try {
        save = await trackedSave(view().run, bytes);
        if (!valid()) return;
        if (s.save && (save.trainerId !== s.save.trainerId || save.trainer !== s.save.trainer))
          throw new ApiError("The trainer changed. Disconnect before switching saves.", 409);
        boxes = { ...gameSaveBoxes(save), ...s.boxes };
        reading = reviewSave(view().run, save, boxes, s.links);
      } catch (problem) {
        // Preserve a manually selected file even if the game or trainer doesn't match.
        // Never collect partial writes while watching an emulator.
        if (valid() && (provided || (manual && !s.save))) await keepFile(s, bytes);
        throw problem;
      }
      const first = !s.save;
      await keepFile(s, bytes, save, reading);
      if (!valid()) return;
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
    if (input instanceof Uint8Array && input.length > archiveLimit) throw new ApiError("This file is too large for a game save.", 422);
    const bytes = input instanceof Uint8Array ? new Uint8Array(input) : undefined;
    if (!bytes && typeof (input as FileSource)?.getFile !== "function") throw new ApiError("Choose a file or a read-only file handle.", 422);
    if (typeof fileName !== "string") throw new ApiError("Choose a valid game save.", 422);
    if (source && pending) throw new ApiError("Finish or skip the current review before connecting another save.", 409);
    const last = bytes && !source?.handle && !source?.live && !source?.layout && source && compatible(source) ? source : undefined;
    stop();
    source = last ?? { run: run.id, game: run.game, version: run.gameVersion, boxes: {}, links: new Map(), ignored: new Set(), applied: 0, losses: new Map(), file: fileName };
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
  // Layouts also accept generic memory samples. Only keep actual save file selections.
  async function keepSample(bytes: Uint8Array, name: string) {
    if (!archive || !gameSaveName.test(name)) return;
    return archive.backup(bytes, name).then(point => point.id, () => null);
  }
  function connectLayout(bytes: Uint8Array, layout?: unknown, backupId?: string | null) {
    const { run } = view();
    if (pending || paused || busy) throw new ApiError("Finish the current review and resume tracking first.", 409);
    const last = source;
    if (last && (!last.layout || layout !== undefined || !compatible(last)))
      throw new ApiError("Disconnect before switching layouts.", 409);
    const decoded = readLayout(run, bytes, last?.layout?.layout ?? layout);
    const { frame, trainerId } = decoded;
    if (last?.layout && last.layout.trainerId !== trainerId)
      throw new ApiError("The trainer changed. Disconnect before switching saves.", 409);
    const sample = { frame, trainerId, layout: decoded.layout };
    const s: Source = last ?? {
      run: run.id, game: run.game, version: run.gameVersion, file: sample.layout.name + " · " + sample.layout.version,
      boxes: {}, links: new Map(), ignored: new Set(), applied: 0, losses: new Map(),
    };
    const reading = layoutReview(run, sample, s.links);
    // Keep the last good observation intact on a bad address or a stale file.
    source = s;
    s.layout = sample;
    s.backupId = backupId;
    s.lastRead = Date.now();
    error = "";
    offer(s, reading, !last);
    notify();
    return state();
  }
  function fingerprint(frame: Frame) {
    // Coalesce ordinary HP changes while a review is open. Keep transitions to
    // and from zero, evolution, new party members, badges and battle changes.
    return JSON.stringify({ ...frame, time: undefined, party: frame.party.map(({ hp, maxHp: _, ...m }) => ({ ...m, fainted: hp === 0 })) });
  }
  function receive(s: Source, info: LiveInfo) {
    const live = s.live;
    if (!live || paused || source !== s || !compatible(s)) return;
    // A break belongs to the first reading after it, even when older
    // readings are still waiting behind a review. Replaying the queue
    // must not use up the break or claim the source has reconnected.
    const sample: Sample = { ...info, resumed: live.resumed, frame: validateFrame(view().run, info.frame) };
    live.resumed = false;
    const changed = !!live.network || !!error;
    live.network = "";
    error = "";
    // Keep second-level precision for detecting rewinds, without treating
    // the DS clock alone as another edit waiting behind the current review.
    const latest = live.queued.at(-1) ?? live.active;
    if (live.settings.source === "melonds" && latest && !sample.resumed && !changed &&
        latest.label === sample.label && !rewound(latest.frame, sample.frame) &&
        JSON.stringify({ ...latest.frame, time: sample.frame.time }) === JSON.stringify(sample.frame)) {
      const minute = latest.frame.time?.slice(0, -3);
      latest.frame.time = sample.frame.time;
      if (latest === live.active) {
        s.lastRead = Date.now();
        if (minute !== sample.frame.time?.slice(0, -3)) notify();
      }
      return;
    }
    if (pending || live.queued.length) {
      const queue = live.queued;
      const last = queue.at(-1);
      if (last && !sample.resumed && last.offline === sample.offline && !rewound(last.frame, sample.frame) &&
          fingerprint(last.frame) === fingerprint(sample.frame)) {
        sample.resumed = last.resumed;
        queue[queue.length - 1] = sample;
        if (changed) notify();
        return;
      }
      if (queue.length < 64) queue.push(sample);
      else {
        live.close?.();
        paused = true;
        error = "Tracking paused after 64 waiting changes. Finish reviewing before resuming.";
      }
      notify();
      return;
    }
    present(s, sample);
  }
  function previewLive(s: Source, info: Sample, previous?: Frame, choices?: Choices) {
    if (s.live?.settings.source === "melonds") checkPlayer(view().run, info.player);
    const layout = s.live?.settings.layout;
    const reading = layout
      ? layoutReview(view().run, { frame: info.frame, trainerId: layout.trainer ? info.player : undefined, layout }, s.links, choices)
      : liveReview(view().run, info.frame, s.links, s.live?.preset ? undefined : previous, choices);
    if (s.live?.preset) {
      checkPlayer(view().run, info.player);
      reading.preview.badgesRead = false;
      reading.preview.warnings.push("Experimental Radical Red 4.1 reader. Check the mode and party. Set badges manually.");
    }
    if (info.offline) reading.preview.warnings.push("The source is showing its last known party. Check it against the game.");
    else if (info.resumed) reading.preview.warnings.push("Reconnected. Check what changed while tracking was paused.");
    return reading;
  }
  function present(s: Source, info: Sample) {
    const live = s.live!;
    const first = !live.active;
    if (live.settings.layout?.trainer) checkPlayer(view().run, info.player);
    if (live.preset || live.settings.source === "melonds") checkPlayer(view().run, info.player);
    // Keep a Pokémon’s key as a live party row acquires an encounter record
    // or moves into a box with only the area left to identify it.
    if (live.settings.source === "souldew" && live.active) {
      const before = [...live.active.frame.party, ...(live.active.frame.bench ?? [])];
      const after = [...info.frame.party, ...(info.frame.bench ?? [])];
      for (const m of after) {
        if (!m.area || after.filter((other) => other.area === m.area).length !== 1) continue;
        const matches = before.filter((other) => other.area === m.area && other.species === m.species && other.name === m.name);
        if (matches.length !== 1 || ![m.key, matches[0].key].some((k) => k.startsWith("area-"))) continue;
        if (!after.some((other) => other !== m && other.key === matches[0].key)) m.key = matches[0].key;
      }
    }
    if (live.active?.offline && !info.offline) info.resumed = true;
    const previous = info.resumed || info.offline ? undefined : live.active?.frame;
    live.active = info;
    live.previous = previous;
    s.lastRead = Date.now();
    if (previous && JSON.stringify(previous) === JSON.stringify(info.frame) && s.reading) {
      notify();
      return;
    }
    const reading = previewLive(s, info, previous);
    if (!info.resumed && live.skipped && live.skipped === fingerprint(info.frame)) { notify(); return; }
    live.skipped = undefined;
    offer(s, reading, first || rewound(previous, info.frame) ||
      (info.resumed && !!reading.preview.candidates.length) ||
      (possibleWipe(info.frame) && (!previous || !possibleWipe(previous))));
    notify();
  }
  function drain(s: Source) {
    if (!s.live?.queued.length) return;
    queueMicrotask(() => {
      if (s !== source || paused || pending || !s.live) return;
      const info = s.live.queued.shift();
      if (!info) return;
      try { present(s, info); }
      catch (e) { error = errorText(e); notify(); }
      if (!pending) drain(s);
    });
  }
  function listen(s: Source) {
    const live = s.live!;
    if (live.settings.source === "custom") return;
    live.network = "Waiting for game data…";
    live.close = connection(view().run, live.settings, {
      receive(info) {
        if (s !== source || paused) return;
        const pinned = live.active;
        if (pinned && (pinned.run !== info.run || pinned.player !== info.player))
          throw new ApiError("Source changed. Reconnect to switch runs.", 409);
        try { receive(s, info); }
        catch (e) { live.resumed = true; error = errorText(e); notify(); }
      },
      status(message, reset) {
        if (s !== source || paused) return;
        live.network = message;
        if (reset) live.resumed = true;
        notify();
      },
    });
  }
  function startLive(input: LinkSettings) {
    const { run } = view();
    const settings = linkOptions(input);
    if (pending) throw new ApiError("Finish the current review first.", 409);
    if (settings.source === "mgba" && !settings.layout && !supportsMGBA(run)) throw new ApiError("Choose a supported GB, GBC or GBA game.", 422);
    if (settings.source === "melonds" && !supportsMelonDS(run)) throw new ApiError("Choose a supported Nintendo DS game.", 422);
    stop();
    source = {
      run: run.id, game: run.game, version: run.gameVersion, file: labels[settings.source],
      boxes: {}, links: new Map(), ignored: new Set(), applied: 0, losses: new Map(),
      live: {
        settings, resumed: false, queued: [], network: "",
        ...(settings.source === "mgba" && !settings.layout && { preset: preset(run)?.adapter }),
      },
    };
    listen(source);
    notify();
    return state();
  }
  function push(frame: Frame) {
    const s = needSource();
    if (!s.live || s.live.settings.source !== "custom") throw new ApiError("Start a local app connection first.", 409);
    if (paused) throw new ApiError("Resume tracking before sending updates.", 409);
    receive(s, { frame: structuredClone(frame), run: s.run, player: "p1", label: "Local app" });
    return state();
  }
  return {
    current, updates, reading: () => source?.reading, keepSample, connectLayout,
    api: {
      state, connect, configure, startLive, push, analysisHP,
      checkLayout, exampleLayout, exampleMemoryLayout, exampleSample,
      connectLayout: (bytes: Uint8Array, layout?: unknown) => connectLayout(bytes, layout),
      currentLayout: () => structuredClone(source?.layout?.layout ?? source?.live?.settings.layout),
      readLayout: (bytes: Uint8Array, layout: unknown) => readLayout(view().run, bytes, layout),
      refresh: (boxes?: Record<number, Place>, remember = false) => reviewAgain(boxes, remember),
      rematch: async (id: string, choices: Choices) => reviewAgain(undefined, false, { id, choices: matchChoices(choices) }),
      mgbaScript: (port?: number, layout?: unknown) => createScript(location.origin, port, layout, preset(current()?.run)?.adapter),
      melonDSBridge: (port?: number, arm9Port?: number) => melonDSBridge(view().run, port, arm9Port),
      readMelonDS: async (packet: unknown) => {
        const run = view().run;
        const info = await readMelonDS(run, structuredClone(packet));
        return { ...info, frame: validateFrame(run, info.frame) };
      },
      readMGBA: async (packet: unknown, layout?: unknown) => {
        const run = view().run;
        const info = await readMGBA(run, structuredClone(packet), layout);
        return { ...info, frame: validateFrame(run, info.frame) };
      },
      readLive: (input: unknown) => structuredClone(readLive(view().run, input)),
      readTeamScreen: (input: unknown) => structuredClone(readScreen(view().run, input)),
      recognizeTeam: async (image: Blob, options?: import("./team-image.ts").ImageOptions) => {
        view();
        return (await import("./team-image.ts")).recognizeTeam(image, options);
      },
      subscribe(listener: (s: ReturnType<typeof state>) => void) {
        const fn = () => listener(state());
        updates.addEventListener("change", fn);
        return () => updates.removeEventListener("change", fn);
      },
      check: async () => { await check(); return state(); },
      apply(id: string, deaths: Loss[] = [], battle?: Battle) {
        const s = needSource();
        const candidates = s.reading?.preview.candidates ?? [];
        const result = accept(id, deaths, battle);
        for (const c of candidates) if (!deaths.some((d) => d.member === c.member)) s.ignored.add(c.member);
        return result;
      },
      skip(id: string) {
        const s = needSource();
        if (!pending || id !== pending) throw new ApiError("Review the current update.", 409);
        if (s.live?.active) s.live.skipped = fingerprint(s.live.active.frame);
        s.hpBase = undefined;
        pending = undefined;
        drain(s);
        error = "";
        notify();
        return state();
      },
      pause(value = true) {
        const s = needSource();
        if (typeof value !== "boolean") throw new ApiError("Supply true or false.", 422);
        if (paused === value) return state();
        paused = value;
        if (s.live) {
          if (paused) s.live.close?.();
          else { s.live.resumed = true; listen(s); drain(s); }
        }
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
        return structuredClone(await readTrackedSave(run, copy, input));
      },
    },
  };
}
export type Tracker = ReturnType<typeof gameTracker>;
