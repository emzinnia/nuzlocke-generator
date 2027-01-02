import { matchGameBuild, rememberGameBuild, rememberedGameBuilds, forgetGameBuild } from "./rom/matches.ts";
import { inspectGameRom, scanLog, inspectRandomizer } from "./rom/integration.ts";
import { catchPrompt } from "./catch-dialog.ts";
import { showHiddenStats } from "./hidden-stats.ts";
import { showOptimalStrategy } from "./strategy-setting.ts";
import { runStats } from "./run-stats.ts";
import { runReport } from "./report/history.ts";
import { compareAttempts, otherAttempts } from "./report/attempts.ts";
import { gameProfile, previewGameProfile } from "./game-profiles/profile.ts";
import { partyMembers } from "./utils/pokemon.ts";
import { ApiError, command, convertGame, convertV1, importRun, newRun, object, parseGameSave, previewRun, randomize, readUpdate } from "./api.ts";
import { controlOutput, readOutput, streamPreview, type Control } from "./stream-client.ts";
import { invite, listShares, revoke, shareLink } from "./share-client.ts";
import type { Role } from "./sync.ts";
import { streamDefaults, type StreamConfig } from "./stream.ts";
import { spritePalette } from "./appearance.ts";
import { validDetails } from "./profile.ts";
import { romHack } from "./rom-hack-support.ts";
import { gameDefinition, previewDefinition } from "./game-definition.ts";
import { areas, catalog, checkpoints, guide, journal, moveOffers, ownTypes, readSheetSort, roster, search, spreadsheet, suggestedAbilities, suggestedMoves } from "./api-data.ts";
import type { locations } from "./locations.ts";
import type { Client, View } from "./sync.ts";
import type { Change } from "./library.ts";
import { checkpointZip, nextCheckpointName } from "./checkpoint-export.ts";
import { encodeSave } from "./save.ts";
import * as gameSave from "./game-save.ts";
import { gameSaveBoxes } from "./game-save-boxes.ts";
import { planUpdate } from "./save-update.ts";
import { readV1 } from "./v1-save.ts";
import { classic, isTheme, legacyTheme, presets } from "./themes/theme.ts";
import { timelinePng } from "./themes/timeline.ts";
import { timelineStyle } from "./themes/timeline-style.ts";
import { portraitPng, type preview, type ResultFace } from "./result.ts";
import type { editHistory } from "./edit-history.ts";
import type { manager } from "./manager.ts";
import type { themeSettings } from "./ui/theme.ts";
import type { stylePanel } from "./themes/panel.ts";
import type { navigation } from "./navigation.ts";
import type { sidebar } from "./sidebar.ts";
import type { peoplePanel } from "./people.ts";
import type { SoulLinks } from "./partner.ts";
import type { BackupPanel } from "./backup-panel.ts";
import { keepStorage, storageState } from "./backups.ts";

const loadGameSave = async () => gameSave;

type Editor = {
  guest: boolean;
  capture?: import("./stream-window.ts").Capture;
  tracking: import("./tracking/controller.ts").Tracker["api"];
  client: Client;
  current: () => View;
  keep: () => undefined | (() => void);
  changes: EventTarget;
  library: ReturnType<typeof manager>;
  picker: ReturnType<typeof locations>;
  style: ReturnType<typeof stylePanel>;
  result: ReturnType<typeof preview>;
  edits: ReturnType<typeof editHistory>;
  appearance: ReturnType<typeof themeSettings>;
  shortcuts: ReturnType<typeof import("./shortcuts.ts").shortcuts>;
  panels: Record<"details" | "timeline", ReturnType<typeof sidebar>>;
  viewport: ReturnType<typeof navigation>;
  people: ReturnType<typeof peoplePanel>;
  links: SoulLinks;
  backup: BackupPanel;
  // The run as drawn, with partners under their current nicknames.
  shown: () => View["run"];
};
declare global {
  interface Window {
    nuzlocke: { v1: ReturnType<typeof editorApi> };
  }
}

async function planTools(run: View["run"]) {
  const { loadEngine } = await import("./battle/engine.ts");
  await loadEngine(run.game);
  return import("./battle/kept-plans.ts");
}
function setupBoxesHeight() {
  const picker = document.getElementById("picker")!;
  const divider = document.getElementById("box-divider")!;
  const max = () => Math.max(80, Math.round(innerHeight * .75));
  let size: number | null = null;
  function update() {
    if (size === null) picker.style.removeProperty("--boxes-height");
    else picker.style.setProperty("--boxes-height", `${Math.min(size, max())}px`);
    divider.ariaValueMin = "80";
    divider.ariaValueMax = String(max());
    divider.ariaValueNow = String(picker.offsetHeight || size || 80);
  }
  function boxesHeight(value?: number | null) {
    if (value !== undefined) {
      if (value !== null && !Number.isFinite(value)) throw new ApiError("Invalid boxes height.");
      size = value === null ? null : Math.max(80, Math.min(max(), Math.round(value)));
      update();
    }
    return size === null ? null : Math.min(size, max());
  }
  divider.onpointerdown = (event) => {
    if (event.button || !event.isPrimary) return;
    divider.setPointerCapture(event.pointerId);
    divider.classList.add("resizing");
    const start = picker.offsetHeight - event.clientY;
    divider.onpointermove = (move) => {
      if (move.pointerId === event.pointerId) boxesHeight(start + move.clientY);
    };
  };
  divider.onlostpointercapture = () => {
    divider.onpointermove = null;
    divider.classList.remove("resizing");
  };
  divider.ondblclick = () => boxesHeight(null);
  divider.onkeydown = (event) => {
    if (event.key === "Enter") boxesHeight(null);
    else if (event.key === "ArrowUp" || event.key === "ArrowDown")
      boxesHeight(picker.offsetHeight + (event.key === "ArrowUp" ? -16 : 16));
    else return;
    event.preventDefault();
  };
  window.addEventListener("resize", update);
  new ResizeObserver(update).observe(picker);
  return boxesHeight;
}

export function editorApi({
  guest,
  capture,
  tracking,
  client,
  current,
  keep,
  changes,
  library,
  picker,
  style,
  result,
  edits,
  appearance,
  shortcuts,
  panels,
  viewport,
  people,
  links,
  backup,
  shown,
}: Editor) {
  const run = () => current().run;
  function lookup(id: string) {
    const view = library.views.get(id);
    if (!view) throw new ApiError("Unknown run.", 404);
    return view;
  }
  function attemptsLibrary() {
    if (guest) throw new ApiError("Only the owner can compare attempts.", 403);
    return Array.from(library.views.values(), (v) => v.run);
  }
  function attemptSelection(others?: string[]) {
    const available = new Set(otherAttempts(run(), attemptsLibrary()).map((r) => r.id));
    const key = "nuzlocke-attempts-v1/" + run().id;
    if (others === undefined) {
      try {
        const ids = JSON.parse(localStorage.getItem(key) ?? "[]");
        if (Array.isArray(ids)) return [...new Set<string>(ids.filter((id) => available.has(id)))];
      } catch { /* Unavailable or corrupted preferences should not hide the report. */ }
      return [];
    }
    if (!Array.isArray(others) || new Set(others).size !== others.length || others.some((id) => !available.has(id)))
      throw new ApiError("Select one copy per attempt of this game.", 422);
    try {
      if (others.length) localStorage.setItem(key, JSON.stringify(others));
      else localStorage.removeItem(key);
    } catch { throw new ApiError("Could not save the selection in this browser.", 507); }
    return [...others];
  }
  // Only detached snapshots cross the API boundary, in either direction.
  function apply(edit: Change) {
    if (!client.change(structuredClone(edit)))
      throw new ApiError("Could not queue the change.", 409);
    if ("action" in edit && edit.action === "create") library.choose(edit.id);
    return { id: edit.id, run: structuredClone(run()) };
  }
  function history(dir: "undo" | "redo") {
    if (!edits.available(dir)) return false;
    edits.step(dir);
    return true;
  }
  function asTheme(input: unknown) {
    const value =
      typeof input === "string"
        ? (presets.find((p) => p.design === input) ??
          style.library.find((s) => s.name === input)?.theme ??
          legacyTheme(input))
        : input;
    if (!isTheme(value)) throw new ApiError("Unknown or invalid theme.", 422);
    return structuredClone({ ...classic, ...value });
  }
  return {
    tracking,
    list: () =>
      Array.from(
        library.views.values(),
        ({ run: { id, title, game, strict, revision, deleted }, status }) => ({
          id,
          title,
          game,
          ...(strict && { strict }),
          revision,
          deleted,
          status,
        }),
      ),
    folders: () => structuredClone(library.folders.all),
    createFolder: library.folders.create,
    renameFolder: library.folders.rename,
    deleteFolder: library.folders.remove,
    moveRun: (id: string, folderId: string | null) => library.folders.move(id, folderId),
    get: (id = run().id) => structuredClone(lookup(id).run),
    open(id: string) {
      lookup(id);
      library.choose(id);
      return structuredClone(run());
    },
    randomize,
    create: (input: unknown = {}) => apply(newRun(input)),
    command(input: unknown) {
      if (current().conflict) throw new ApiError("Resolve the pending conflict first.", 409);
      return apply(command(run(), input));
    },
    undo: () => history("undo"),
    redo: () => history("redo"),
    save: () => client.save(run().id),
    sync() {
      const { status, count, people, conflict, confirmed } = current();
      return structuredClone({ status, count, people, conflict, canKeep: !!keep(), confirmed });
    },
    resolve(id: string, decision: "mine" | "theirs") {
      const { conflict } = current();
      if (!conflict || conflict.id !== id) throw new ApiError("Conflict changed.", 409);
      const retry = keep();
      if (decision === "mine" && retry) retry();
      else if (decision === "theirs") client.resolve(run().id, id, false, "");
      else throw new ApiError("Unavailable conflict resolution.");
    },
    retry: () => client.retry(),
    subscribe(listener: () => void) {
      changes.addEventListener("change", listener);
      return () => changes.removeEventListener("change", listener);
    },
    previewRun,
    importRun: (bytes: Uint8Array, title?: string) => apply(importRun(bytes, title)),
    // Import each run's `file` with importRun. Nothing is created here.
    async readV1(text: string) {
      if (typeof text !== "string") throw new ApiError("Pass the text of nuzlocke.json.");
      return convertV1(text, readV1);
    },
    // The open run as nuzlocke.json text for the original generator, with notes on what stays behind.
    async writeV1() {
      return (await import("./v1-write.ts")).writeV1(run());
    },
    async gameSaveBoxes(bytes: Uint8Array, options: object = {}) {
      if (!(bytes instanceof Uint8Array)) throw new ApiError("Pass the save’s bytes.");
      const { save, boxes } = await parseGameSave(bytes, options, loadGameSave);
      return gameSaveBoxes(save, boxes);
    },
    // A compatible game save, including explicitly selected hacks. Import its `file` with importRun. Nothing is created here.
    readGameSave: async (bytes: Uint8Array, options: object = {}) => {
      if (!(bytes instanceof Uint8Array)) throw new ApiError("Pass the save’s bytes.");
      return convertGame(bytes, options, loadGameSave);
    },
    // What a newer save changes in the open run. Pass its `command` to command. Nothing changes here.
    readSaveUpdate: async (bytes: Uint8Array, options: object = {}) => {
      if (!(bytes instanceof Uint8Array)) throw new ApiError("Pass the save’s bytes.");
      return readUpdate(run(), bytes, options, loadGameSave, planUpdate);
    },
    // Sets from Showdown text, each ready to pass to an add command. Nothing is added here.
    async readTeam(text: string) {
      if (typeof text !== "string") throw new ApiError("Pass the text of a team.");
      return (await import("./showdown.ts")).readTeam(text, run());
    },
    async writeTeam() {
      return (await import("./showdown.ts")).writeTeam(partyMembers(run().members));
    },
    search: (query: string) => search(run(), query),
    areas: (options?: unknown) => areas(run(), options),
    checkpoints: () => checkpoints(run()),
    customTypes: () => ownTypes(run()),
    stats: () => runStats(run()),
    runReport: () => runReport(run()),
    compareAttempts: (others = attemptSelection()) => compareAttempts(run(), attemptsLibrary(), { others }),
    attemptSelection,
    romHack: (id = run().id) => structuredClone(romHack(lookup(id).run)),
    gameProfile(id = current()?.run.id) { return gameProfile(lookup(id).run); },
    previewGameProfile,
    csv: async () => (await import("./csv.ts")).rosterCsv(run()),
    exportRun: () => encodeSave(run()),
    nextCheckpointName: () => nextCheckpointName(run().id),
    checkpointZip: (name: string) => checkpointZip(name, run(), shown(), style.current, links.duo(run())),
    // Restore points kept in this browser, newest first.
    backupGameSave: backup.gameFiles.backup,
    gameSaveBackups: backup.gameFiles.list,
    readGameSaveBackup: backup.gameFiles.read,
    deleteGameSaveBackup: backup.gameFiles.remove,
    backups: (id?: string) => backup.store.list(id),
    backup: async (id = run().id) => structuredClone((await backup.store.now(lookup(id))) ?? null),
    async readBackup(id: string) {
      const found = await backup.store.read(id);
      if (!found) throw new ApiError("Unknown backup.", 404);
      return found.bytes;
    },
    async restoreBackup(id: string, title?: string) {
      const copy = await backup.restore(id, title);
      return { id: copy, run: structuredClone(lookup(copy).run) };
    },
    storage: storageState,
    keepStorage,
    catalog: () => structuredClone(catalog()),
    previewGameDefinition: previewDefinition,
    readGameRom: inspectGameRom,
    scanRandomizerLog: scanLog,
    readRandomizerLog: inspectRandomizer,
    matchGameBuild, rememberGameBuild, rememberedGameBuilds, forgetGameBuild,
    gameDefinition: () => gameDefinition(run()),
    learnedMoves: (input: unknown) => moveOffers(run(), input),
    catchAbilities: (input: unknown) => suggestedAbilities(run(), input),
    catchMoves: (input: unknown) => suggestedMoves(run(), input),
    catchPrompt(enabled?: boolean) {
      if (enabled !== undefined && typeof enabled !== "boolean") throw new ApiError("Expected a boolean.", 422);
      return catchPrompt(enabled);
    },
    showHiddenStats(enabled?: boolean) {
      if (enabled !== undefined && typeof enabled !== "boolean") throw new ApiError("Expected a boolean.", 422);
      return showHiddenStats(enabled);
    },
    showOptimalStrategy(enabled?: boolean) {
      if (enabled !== undefined && typeof enabled !== "boolean") throw new ApiError("Expected a boolean.", 422);
      return showOptimalStrategy(enabled);
    },
    roster: () => structuredClone(roster(run())),
    spreadsheet(options?: unknown) {
      if (options !== undefined) picker.sheet.setSort(readSheetSort(options));
      return spreadsheet(run(), picker.sheet.sort);
    },
    guide: () => structuredClone(guide(run())),
    journal: () => structuredClone(journal(run())),
    async types(input: unknown = {}) {
      const snapshot = run();
      const { types, ready } = await import("./api-analysis.ts");
      await ready(snapshot);
      return types(snapshot, input);
    },
    async typeChart(gen?: number) {
      const snapshot = run();
      const { chart, runChart } = await import("./api-analysis.ts");
      return gen === undefined ? runChart(snapshot) : chart(gen);
    },
    async analysis(input: unknown) {
      const snapshot = run();
      const { analysis, ready } = await import("./api-analysis.ts");
      await ready(snapshot, input);
      return structuredClone(await analysis(snapshot, input));
    },
    // Fight plans kept in this browser, by step. They aren't part of the run.
    async fightPlans(step: string) {
      const snapshot = run();
      const { keptPlans, planRoster } = await planTools(snapshot);
      return keptPlans(snapshot.id, step, planRoster(snapshot));
    },
    async keepFightPlans(step: string, plans: unknown) {
      if (typeof step !== "string" || !step || step.length > 200) throw new ApiError("Expected a step.", 422);
      const snapshot = run();
      const { checkPlans, keepPlans, planRoster } = await planTools(snapshot);
      keepPlans(snapshot.id, step, checkPlans(plans, planRoster(snapshot)));
    },
    spritePalette(name: string, details: unknown = {}) {
      if (typeof name !== "string" || !name || !validDetails(details))
        throw new ApiError("Invalid sprite options.", 422);
      return spritePalette(name, details);
    },
    streamConfig: (theme: unknown = style.current) => streamDefaults(asTheme(theme)),
    streamPreview: (config: StreamConfig = streamDefaults(style.current), sample = false) =>
      streamPreview(run(), config, sample),
    stream: (preview = false) => readOutput(run().id, preview),
    async capture(preview = false) {
      if (!capture) throw new ApiError("Capture windows require a hosted owner.", 403);
      return capture.read(current()?.run.id, preview);
    },
    async controlCapture(input: Control) {
      if (!capture) throw new ApiError("Capture windows require a hosted owner.", 403);
      return capture.control(current()?.run.id, input);
    },
    // Owner only: these call the local HTTP API for the active run.
    access: () => listShares(run().id),
    async invite(role: Role, label?: string, key?: string) {
      if (role !== "editor" && role !== "viewer") throw new ApiError("Role must be editor or viewer.");
      const result = await invite(run().id, role, label, key);
      return { ...result, url: shareLink(result.secret) };
    },
    // The Soul Link partner of the open run, live or last seen, or null.
    partner: () => structuredClone(links.describe(run()) ?? null),
    linkInvite: () => links.invite(),
    linkJoin: (secret: string) => links.join(secret),
    resolvePrompt(id: string, decision: "accept" | "ignore" = "accept") {
      if (decision !== "accept" && decision !== "ignore") throw new ApiError("Unknown decision.");
      const done = decision === "accept" ? links.answer(id) : links.ignore(run(), id);
      if (!done) throw new ApiError("This prompt is gone or can't be resolved this way.", 409);
      return structuredClone(run());
    },
    matchLoss(member: string) {
      if (!links.match(member)) throw new ApiError("No loss to match for this Pokémon.", 409);
      return structuredClone(run());
    },
    revoke: (share: string, key?: string) => revoke(run().id, share, key),
    controlStream: (input: Control, key?: string) => controlOutput(run().id, input, key),
    themes: () => structuredClone({ current: style.current, presets, saved: style.library }),
    setTheme(input: unknown) {
      const theme = asTheme(input);
      // Built-in team presets leave the timeline alone, just like the Style panel.
      style.apply(presets.some((p) => p.design === input) ? { ...theme, ...timelineStyle(style.current) } : theme);
    },
    saveTheme(name: string) {
      if (typeof name !== "string" || !name.trim() || name.trim().length > 40)
        throw new ApiError("Invalid theme name.");
      return style.saveTheme(name.trim());
    },
    deleteTheme: (name: string) => style.removeTheme(name),
    resultView(face?: ResultFace) {
      if (face !== undefined) {
        if (face !== "team" && face !== "timeline") throw new ApiError("Unknown result view.");
        result.flip(face);
      }
      return result.face;
    },
    timelinePng: (theme: unknown = style.current) => timelinePng({ ...shown(), style: asTheme(theme) }),
    png: (theme: unknown = style.current) => portraitPng(shown(), asTheme(theme), links.duo(run())),
    // How this person appears to others on a shared run. Kept in this browser.
    identity(next?: unknown) {
      if (next !== undefined && !people.set(next)) throw new ApiError("Invalid identity.", 422);
      return people.identity;
    },
    // Keyboard shortcuts on this device. Pass { next: "X", search: "" } to change or turn off some
    // and put the rest back, or {} to reset them all.
    shortcuts(keys?: unknown) {
      if (keys !== undefined) shortcuts.set(keys);
      return shortcuts.list();
    },
    appearance(mode?: string) {
      if (mode !== undefined) {
        if (!["light", "dark", "system"].includes(mode)) throw new ApiError("Unknown appearance.");
        appearance.save(mode);
      }
      return appearance.current;
    },
    boxesHeight: setupBoxesHeight(),
    panel(name: keyof typeof panels, options: unknown = {}) {
      if (!Object.hasOwn(panels, name)) throw new ApiError("Unknown sidebar.");
      object(options, ["collapsed", "size"]);
      const { collapsed, size } = options;
      if (
        (size !== undefined && (typeof size !== "number" || !Number.isFinite(size))) ||
        (collapsed !== undefined && typeof collapsed !== "boolean")
      )
        throw new ApiError("Invalid sidebar options.");
      const panel = panels[name];
      if (size !== undefined) panel.setSize(size);
      if (collapsed !== undefined) panel.collapse(collapsed);
      return panel.state;
    },
    viewport: () => viewport.state,
    zoom(percent: number) {
      if (!Number.isFinite(percent)) throw new ApiError("Expected a zoom percentage.");
      viewport.change(percent);
    },
    pan(x: number, y: number) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw new ApiError("Expected pixel offsets.");
      viewport.pan(x, y);
    },
    fit: () => viewport.fit(),
  };
}
