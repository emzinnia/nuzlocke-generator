// The HTTP and offline browser APIs both translate public input into ordinary editor changes.
import { changedRun, createRun, validChange, validCatchDetails, conflicts, maxRoster, type Change, type Create } from "./library.ts";
import { moveBase, movePatch } from "./moves.ts";
import { games, isGame, gameTitle, hackOf, validCustomGame, type Game, type GameChoice } from "./games.ts";
import { isUUID, team, type Run } from "./run.ts";
import { asFallen, carried, deathsOf, nextBoxes, travelers } from "./next-game.ts";
import { trainerIdentity } from "./trainer.ts";
import { applyPackage, packages } from "./rulesets.ts";
import { withWinningTeam, encounterStep, journeyFor, maxEntries, splitForm, type Entry } from "./journey.ts";
import { availableEvolutions, detailIssues, fixedGender, schemaFor, strictIssue, withGenderDefault } from "./game-schema.ts";
import { decodeSave, encodeSave, maxBytes, type Save } from "./save.ts";
import type { Place } from "./game-save.ts";
import { saveSummary, sourceBoxes } from "./save-summary.ts";
import { trackedEdit } from "./tracking/command.ts";
import { manualEvent } from "./tracking/events.ts";
import { valuesBase, type Update } from "./update.ts";
import type { RemoveMany } from "./roster-actions.ts";
import type { TrainerKey } from "./trainer.ts";
import { inverse, type Patch } from "./reverse.ts";
import { resizeBase } from "./party.ts";
import { isPartySize, maxPartySize, partyLimit, partyMembers, validName, wellFormed } from "./utils/pokemon.ts";
import { ApiError, object } from "./api-input.ts";
import { bulkEdit, bulkRemoval } from "./api-bulk.ts";

export { ApiError, object };
export { randomize } from "./randomize.ts";

export const streamActions = [
  "configure",
  "test",
  "live",
  "hold",
  "resume",
  "hide",
  "rotate",
] as const;

export const actions = {
  rename: ["title"],
  copy: ["title"],
  next: ["title", "game", "customGame", "strict", "starter", "starterProfile", "members"],
  delete: [],
  restore: [],
  game: ["game", "customGame", "strict"],
  rules: ["rules"],
  style: ["style"],
  package: ["name"],
  trainer: ["key", "value"],
  partySize: ["size", "boxId"],
  box: ["name", "boxId", "style", "assign"],
  add: ["species", "level", "destination", "name", "details"],
  set: ["member", "field", "value", "link"],
  moves: ["member", "moves"],
  duplicate: ["member"],
  track: ["base", "deaths", "battle", "boxes", "members", "added", "entries", "teams", "trainer"],
  event: ["event"],
  update: ["boxes", "members", "added", "entries", "catches", "teams", "trainer"],
  bulk: ["members", "values", "destination", "rows"],
  removeMany: ["members", "boxId"],
  remove: ["member", "boxId"],
  order: ["member", "boxId", "deathId", "before"],
  evolve: ["member", "species"],
  log: ["entry", "name", "details"],
  reverse: ["ref"],
} as const;

function checked<T extends Change>(change: T, run?: Run): T {
  if (!validChange(change))
    throw new ApiError(
      "Invalid " + ("action" in change ? change.action : change.field) + " parameters.",
      422,
    );
  const issue = run && strictIssue(run, change);
  if (issue) throw new ApiError(issue, 422);
  if (run && conflicts(run, change)) throw new ApiError("The change conflicts with this run.", 409);
  return change;
}

// A short fill request can fan out into thousands of edits. Both directions
// must fit one sync frame or the offline queue could never make progress.
function checkedBatch(run: Run, change: Update | RemoveMany) {
  const fits = (part: object) => {
    if (new TextEncoder().encode(JSON.stringify(part)).length > maxBytes)
      throw new ApiError("This edit or its undo exceeds 4 MiB. Select fewer Pokémon or fields.", 413);
  };
  fits(change);
  checked(change, run);
  const patch = inverse(run, changedRun(run, change), change);
  fits({ action: "reverse", id: change.id, runId: run.id, ref: change.id, patch });
  return change;
}

export function fromSave(save: Save, title = save.title): Create {
  return {
    action: "create",
    id: crypto.randomUUID(),
    title: typeof title === "string" ? wellFormed(title) : title,
    game: (save.game ?? "red") as Run["game"],
    customGame: save.customGame,
    strict: save.strict,
    rules: save.rules,
    trainer: save.trainer,
    partySize: save.partySize,
    copy: {
      members: save.members.map(({ id, name, level, species, slot, box, details }) => ({
        id,
        name,
        level,
        species,
        slot,
        box,
        details,
      })),
      activity: save.activity,
      boxes: save.boxes?.map(({ id, name, style }) => ({ id, name, style })),
      journal: save.journal,
    },
  };
}
export function importRun(bytes: Uint8Array, title?: string) {
  let save: Save;
  try {
    save = decodeSave(bytes);
  } catch {
    throw new ApiError("Invalid or unsupported .nuz file.", 422);
  }
  return checked(fromSave(save, title));
}
export function previewRun(bytes: Uint8Array) {
  if (!(bytes instanceof Uint8Array)) throw new ApiError("Pass the save’s bytes.");
  return saveSummary(createRun(importRun(bytes)));
}
// Each run in a nuzlocke.json from the original generator, as a .nuz file ready to import.
// The caller supplies the reader, so nothing loads it until there's such a file.
export function convertV1(text: string, read: typeof import("./v1-save.ts").readV1) {
  let found: ReturnType<typeof read>;
  try {
    found = read(text);
  } catch (error) {
    throw new ApiError((error as Error).message, 422);
  }
  return {
    runs: found.runs.map(({ change, ...run }) => {
      const converted = createRun(change);
      return { ...run, preview: saveSummary(converted), file: encodeSave(converted) };
    }),
    skipped: found.skipped,
  };
}
export async function parseGameSave(bytes: Uint8Array, input: unknown, load: () => Promise<typeof import("./game-save.ts")>) {
  object(input, ["game", "fileName", "boxes"]);
  const { game, fileName = "", boxes = {} } = input;
  const { openGameSave, places } = await load();
  if (game !== undefined && !isGame(game)) throw new ApiError("Unknown game.", 422);
  if (typeof fileName !== "string") throw new ApiError("Supply the file name as text.", 422);
  if (!boxes || typeof boxes !== "object") throw new ApiError("Send boxes as an object.", 422);
  for (const [number, place] of Object.entries(boxes))
    if (!/^([1-9]|[12]\d|3[0-2])$/.test(number) || !(places as readonly unknown[]).includes(place))
      throw new ApiError("Send each box, 1 to 32, to " + places.join(", ") + ".", 422);
  let save;
  try {
    save = await openGameSave(bytes, { game: game as Game | undefined, fileName });
  } catch (error) {
    throw new ApiError((error as Error).message, 422);
  }
  return { save, boxes: boxes as Record<number, Place> };
}
// A save from the games themselves, as a .nuz file ready to import. `boxes` says where each
// PC box goes, by its number. The rest go to Boxed.
export async function convertGame(bytes: Uint8Array, input: unknown, load: () => Promise<typeof import("./game-save.ts")>) {
  const { save, boxes } = await parseGameSave(bytes, input, load);
  const { change, game: name, ...run } = save.read(boxes);
  const converted = createRun(change);
  return { ...run, game: save.game, trainer: change.trainer ?? {}, boxes: sourceBoxes(save), preview: saveSummary(converted, save.badgesRead), file: encodeSave(converted) };
}
// What a newer save changes in a run that's already here, and the command that does it.
export async function readUpdate(run: Run, bytes: Uint8Array, input: unknown, load: () => Promise<typeof import("./game-save.ts")>, plan: typeof import("./save-update.ts").planUpdate) {
  if (run.customGame) throw new ApiError("A custom game can’t be updated from a save.", 422);
  const { game } = (input ?? {}) as { game?: unknown };
  const { save, boxes } = await parseGameSave(bytes, { ...(input as object), game: game ?? run.game }, load);
  if (save.game !== run.game) throw new ApiError("This save is from another game than the run.", 422);
  if (save.importOnly) throw new ApiError(save.importOnly, 422);
  const { parts, ...summary } = plan(run, save.read(boxes).change);
  const { members, trainer, ...rest } = parts ?? {};
  // Bases come from the run when the command is sent.
  const command = parts && {
    action: "update" as const,
    ...rest,
    ...(members && { members: members.map(({ id, values }) => ({ id, values })) }),
    ...(trainer && { trainer: trainer.map(({ key, value }) => ({ key, value })) }),
  };
  return { ...summary, ...(save.warnings && { warnings: save.warnings }), ...(command && { command }) };
}
export function newRun(input: unknown) {
  object(input, ["title", "game", "customGame", "trainer", "rules", "starter", "starterProfile", "guided", "strict", "partySize"]);
  const { game = "red", customGame, starter, guided } = input;
  if (!isGame(game)) throw new ApiError("Unknown game.", 422);
  const choice = { game, customGame } as GameChoice;
  if (choice.customGame !== undefined && !validCustomGame(choice.customGame, game))
    throw new ApiError("Invalid custom game.", 422);
  const change = {
    action: "create",
    id: crypto.randomUUID(),
    ...choice,
    title: input.title === undefined ? gameTitle(game, choice.customGame) : input.title,
    strict: input.strict,
    trainer: input.trainer,
    partySize: input.partySize,
    rules: input.rules,
  } as Create;
  const defined = !!choice.customGame?.definition;
  if (customGame && !defined && starter !== undefined)
    throw new ApiError("Add custom starters with an add command.");
  if (guided !== undefined && (typeof guided !== "boolean" || (customGame && !defined)))
    throw new ApiError("Set guided to true or false for a built-in game.", 422);
  const { starters, encounters } = journeyFor(choice);
  const own = typeof starter === "string" && starters.includes(starter);
  // The older template roster stays the default where its own starters are named.
  const template = team.find((m) => m.species === starter);
  if (game === "red" || customGame || (guided ?? (own && !template))) {
    if (starter !== undefined && !own)
      throw new ApiError("Unknown " + (choice.customGame?.name ?? games[game].name) + " starter.", 422);
    const id = crypto.randomUUID();
    change.copy = { members: [], activity: [], journal: [] };
    if (own) {
      const [level] = encounters.Starter.Starter[starter];
      const { species, form } = splitForm(starter);
      change.copy.members.push({
        id,
        species,
        name: species,
        slot: 1,
        level,
        ...(form && { details: { form } }),
      });
      change.copy.journal = [
        { id, kind: "catch", step: "Starter", species: starter, level, method: "Starter" },
      ];
      if (hackOf(game)?.starterPair) {
        const partner = starters.find((name) => name !== starter)!;
        const step = "Starter partner";
        const [at] = encounters[step].Gift[partner];
        const second = crypto.randomUUID();
        change.copy.members.push({ id: second, species: partner, name: partner, level: at, slot: change.partySize === 1 ? 0 : 2 });
        change.copy.journal.push({ id: second, kind: "catch", step, species: partner, level: at, method: "Gift" });
      }
    }
  } else if (starter !== undefined) {
    if (!template) throw new ApiError("Unknown starter. See the catalog.", 422);
    change.starter = template.id;
  }
  if (input.starterProfile !== undefined) {
    const member = change.copy?.members[0];
    if (!member) throw new ApiError("Choose a guided starter first.", 422);
    object(input.starterProfile, ["name", "details"]);
    const { name, details } = input.starterProfile;
    if (name !== undefined) {
      if (!validName(name)) throw new ApiError("Invalid nickname.", 422);
      member.name = name;
    }
    if (details !== undefined) {
      if (!validCatchDetails(details)) throw new ApiError("Invalid starter details.", 422);
      member.details = { ...details, ...member.details };
      const issue = detailIssues(createRun(change), member.species!, member.level, member.details).issues[0];
      if (issue) throw new ApiError(issue, 422);
    }
  }
  if (change.strict && change.copy?.members.length) {
    const schema = schemaFor({ ...choice, strict: true });
    for (const member of change.copy.members) {
      const gender = fixedGender(schema, member.species!);
      if (gender && !member.details?.gender) (member.details ??= {}).gender = gender;
    }
  }
  return checked(change);
}

// The next game of a Generationlocke, as a run of its own. The chosen survivors move to its
// Champs box, any chosen fallen to its Dead box, and the rules come along. The finished run stays as it was.
export function nextRun(run: Run, input: unknown) {
  object(input, actions.next);
  const { members, ...options } = input;
  if (options.game === undefined) throw new ApiError("Choose the next game.", 422);
  const { champs, team: party, boxed, fallen, remembers } = travelers(run);
  const living = [...champs, ...party, ...boxed];
  const able = [...living, ...fallen];
  if (
    members !== undefined &&
    (!Array.isArray(members) ||
      new Set(members).size !== members.length ||
      !members.every((id) => able.some((m) => m.id === id)))
  )
    throw new ApiError("Choose Pokémon from this run, each once.", 422);
  const chosen = new Set(
    members ?? [...champs, ...party, ...(remembers ? fallen : [])].map((m) => m.id),
  );
  const winners = living.filter((m) => chosen.has(m.id));
  const lost = fallen.filter((m) => chosen.has(m.id));
  const trainer = trainerIdentity(run.trainer);
  const change = newRun({
    // Carry strict mode across when the next game has a roster.
    ...(run.strict && (!options.customGame || (options.customGame as GameChoice["customGame"])?.definition?.dex) && { strict: true }),
    partySize: run.partySize,
    ...options,
    ...(options.customGame === undefined && { guided: true }),
    ...(run.rules && { rules: structuredClone(run.rules) }),
    ...(trainer && { trainer }),
  });
  const copy = change.copy!;
  const homes = nextBoxes(run);
  copy.boxes = homes.boxes(lost.length > 0);
  copy.members.push(...winners.map((m) => carried(run, m, homes.champ(m))));
  if (lost.length) {
    copy.members.push(...lost.map((m) => asFallen(run, m, homes.lost(m))));
    const log = copy.journal ?? [];
    // Half the log stays free for the new game.
    copy.journal = [...deathsOf(run, lost, maxEntries / 2), ...log];
  }
  return checked(change);
}

export function command(
  run: Run,
  input: unknown,
  reversal?: (id: string) => Patch | undefined,
): Change {
  const action = (input as { action?: unknown })?.action;
  if (typeof action !== "string" || !Object.hasOwn(actions, action))
    throw new ApiError("Unknown command.");
  const kind = action as keyof typeof actions;
  object(input, ["action", ...actions[kind]]);
  const id = crypto.randomUUID(),
    runId = run.id;
  if (run.deleted && !["restore", "reverse", "copy"].includes(action))
    throw new ApiError("Restore this run before editing.", 409);
  function member(key: unknown) {
    const m = run.members.find((m) => m.id === key);
    if (!m) throw new ApiError("Unknown Pokémon.", 404);
    return m;
  }
  const submit = (data: object) => withGenderDefault(run, checked({ ...input, id, runId, ...data } as Change, run));
  switch (kind) {
    case "copy":
      return checked(
        fromSave(run, input.title === undefined ? run.title : (input.title as string)),
      );
    case "next": {
      const { action: _, ...options } = input;
      return nextRun(run, options);
    }
    case "rename":
      return submit({ base: run.titleVersion });
    case "game":
      return submit({ base: run.gameVersion });
    case "package": {
      const pack = packages.find((p) => p.name === input.name);
      if (!pack) throw new ApiError("Unknown ruleset package.", 422);
      return checked(
        {
          action: "rules",
          id,
          runId,
          rules: applyPackage(pack, run.rules),
          base: run.rulesVersion ?? "",
        },
        run,
      );
    }
    case "rules":
      return submit({ base: run.rulesVersion ?? "" });
    case "style":
      return submit({});
    case "trainer":
      if (typeof input.key !== "string") throw new ApiError("Expected a trainer field.");
      return submit({
        base: run.trainerVersions?.[input.key as TrainerKey] ?? "",
      });
    case "delete":
    case "restore":
      if (run.deleted === (kind === "delete"))
        throw new ApiError("Run is already in that state.", 409);
      return submit({});
    case "partySize": {
      const { size, boxId } = input;
      if (!isPartySize(size)) throw new ApiError("Choose a party size from 1 to " + maxPartySize + ".", 422);
      if (size === partyLimit(run)) throw new ApiError("Party size is unchanged.", 409);
      const overflow = partyMembers(run.members).length > size;
      if (overflow && boxId === undefined) throw new ApiError("Choose a box for the remaining Pokémon.", 422);
      if (!overflow && boxId !== undefined) throw new ApiError("Everyone fits. Omit boxId.", 422);
      if (boxId !== undefined && !run.boxes.some((b) => b.id === boxId)) throw new ApiError("Unknown box.", 404);
      return submit({ base: resizeBase(run, size, boxId as string | undefined) });
    }
    case "add": {
      const destination = input.destination === undefined ? "party" : input.destination;
      if (destination !== "party" && !run.boxes.some((b) => b.id === destination))
        throw new ApiError("Unknown destination box.", 404);
      if (run.members.length >= maxRoster) throw new ApiError("Roster full.", 409);
      return submit({ destination });
    }
    case "box": {
      const box = run.boxes.find((b) => b.id === input.boxId);
      if (input.boxId !== undefined && !box) throw new ApiError("Unknown box.", 404);
      const assign = input.assign === undefined ? undefined : member(input.assign);
      return submit({
        base: box?.version ?? "",
        assign: assign && { member: assign.id, base: assign.versions.slot },
      });
    }
    case "set":
    case "evolve": {
      const m = member(input.member);
      const field = kind === "evolve" ? "species" : input.field;
      if (typeof field !== "string") throw new ApiError("Expected a field name.");
      if (field === "number") throw new ApiError("Dex number follows species.", 422);
      let value = input.value;
      if (field === "slot" && typeof value === "number" && value > partyLimit(run))
        throw new ApiError("That slot exceeds the party size.", 422);
      if (kind === "evolve") {
        const possible = availableEvolutions(run, m);
        value = input.species === undefined && possible.length === 1 ? possible[0] : input.species;
        if (!possible.includes(value as string))
          throw new ApiError("Choose a valid evolution. Use set for a custom species.", 422);
      }
      const edit = {
        id,
        runId,
        member: m.id,
        field,
        value,
        base: m.versions[field as keyof typeof m.versions] ?? "",
        ...(input.link !== undefined && { link: input.link }),
      };
      return withGenderDefault(run, checked(edit as Change, run));
    }
    case "bulk":
      return checkedBatch(run, bulkEdit(run, input, id));
    case "event":
      return checkedBatch(run, manualEvent(run, id, input.event));
    case "removeMany":
      return checkedBatch(run, bulkRemoval(run, input, id));
    case "track":
    case "update": {
      const list = (value: unknown) => {
        if (value === undefined) return [];
        if (!Array.isArray(value) || !value.every((x) => x && typeof x === "object")) throw new ApiError("Send each part of an update as a list.", 422);
        return value as Record<string, unknown>[];
      };
      const members = list(input.members).map(({ id: key, values, ...rest }) => {
        object(rest, []);
        if (!values || typeof values !== "object") throw new ApiError("Supply each Pokémon's values.", 422);
        return { id: member(key).id, values, base: valuesBase(run, key as string, values) };
      });
      const trainer = list(input.trainer).map(({ key, value, ...rest }) => {
        object(rest, []);
        return { key, value, base: run.trainerVersions?.[key as TrainerKey] ?? "" };
      });
      if (kind === "track") {
        const parts = {
          ...(members.length && { members }), ...(trainer.length && { trainer }),
          ...(input.boxes !== undefined && { boxes: list(input.boxes) }),
          ...(input.added !== undefined && { added: list(input.added) }),
          ...(input.entries !== undefined && { entries: list(input.entries) }),
          ...(input.teams !== undefined && { teams: list(input.teams) }),
        };
        return checkedBatch(run, trackedEdit(run, id, input, parts as Update));
      }
      return submit({ ...(input.members !== undefined && { members }), ...(input.trainer !== undefined && { trainer }) });
    }
    case "duplicate":
      if (run.members.length >= maxRoster) throw new ApiError("Roster full.", 409);
      return submit({ member: member(input.member).id });
    case "remove":
    case "order": {
      if (kind === "order" && input.deathId !== undefined) {
        if (input.member !== undefined || input.boxId !== undefined)
          throw new ApiError("Supply only one of member, boxId or deathId.");
        const log = run.journal ?? [];
        const index = log.findIndex((e) => e.id === input.deathId);
        if (index < 0) throw new ApiError("Unknown journal entry.", 404);
        return submit({ before: input.before ?? null, base: log[index + 1]?.id ?? "" });
      }
      if ((input.member === undefined) === (input.boxId === undefined))
        throw new ApiError("Give a member or a boxId.");
      const before = kind === "order" && { before: input.before ?? null };
      if (input.member !== undefined)
        return submit({ ...before, base: member(input.member).versions.slot });
      const box = run.boxes.find((b) => b.id === input.boxId);
      if (!box) throw new ApiError("Unknown box.", 404);
      if (box.id === "0") throw new ApiError("The first box stays first.", 422);
      return submit({ ...before, base: box.version });
    }
    case "moves": {
      const m = member(input.member);
      const list = input.moves;
      if (
        !Array.isArray(list) ||
        !list.every((v) => typeof v === "string" && v.length && v === v.trim())
      )
        throw new ApiError("Expected a list of move names.");
      const values = movePatch(m.details, list);
      if (!Object.keys(values).length) throw new ApiError("Moves are unchanged.", 409);
      return checked(
        { action: "moves", id, runId, member: m.id, values, base: moveBase(m, values) },
        run,
      );
    }
    case "log": {
      const entry = input.entry as Omit<Entry, "id">;
      if (!entry || typeof entry !== "object" || "id" in entry)
        throw new ApiError("Supply an entry without an ID.");
      const step = entry.step === "Pinwheel Forest" ? encounterStep(journeyFor(run), entry) : entry.step;
      if ("team" in entry) throw new ApiError("The winning team is recorded automatically.", 422);
      return submit({
        entry: withWinningTeam(run, { ...entry, step, id }),
        ...(run.customGame?.definition && { gameVersion: run.gameVersion }),
      });
    }
    case "reverse": {
      if (!reversal) throw new ApiError("Use undo or redo in the local editor.");
      const ref = input.ref;
      if (!isUUID(ref)) throw new ApiError("Expected an edit ID.");
      const patch = reversal(ref);
      if (!patch) throw new ApiError("Edit is unavailable or already reversed.", 409);
      return checked({ action: "reverse", id, runId, ref, patch }, run);
    }
  }
}
