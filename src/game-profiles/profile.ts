import { previewDefinition } from "../game-definition.ts";
import { maxDefinitionBytes } from "../definition-validation.ts";
import { newRun } from "../api.ts";
import { ApiError, object } from "../api-input.ts";
import { areasFor, maxArea } from "../areas.ts";
import { checkpointsFor, maxCheckpoint, readCheckpoints, writeCheckpoints } from "../checkpoints.ts";
import { maxMove, maxType, readMoveTypes, readTypes, writeMoveTypes, writeTypes } from "../custom-types.ts";
import { gameName, isGame, validCustomGame, type GameChoice } from "../games.ts";
import { createRun } from "../library.ts";
import { classicRules, validRules, type Rules } from "../rulesets.ts";
import { initial, type Run } from "../run.ts";
import { trainerFields, validTrainerField, type Trainer } from "../trainer.ts";
import { isPartySize, partyLimit, partySize, searchKey } from "../utils/pokemon.ts";

export const profileFormat = { format: "nuzlocke-game-profile", version: 1, maxBytes: 131072 + maxDefinitionBytes } as const;
const identity = { format: profileFormat.format, version: profileFormat.version };
type Check = { name: string; icon?: string };
type Options = Pick<Rules, "enabled" | "preset">;
export type GameProfile = GameChoice & typeof identity & {
  partySize: number;
  levelCap?: number;
  strict?: boolean;
  baseAreas: boolean;
  areas: string[];
  hiddenAreas: string[];
  checkpoints: Check[];
  types: ReturnType<typeof readTypes>;
  moves: ReturnType<typeof readMoveTypes>;
  rules: Options;
};

const fail = (message: string): never => { throw new ApiError(message, 422); };
function list(value: unknown, field: string): unknown[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 1024) return fail("Check the list of " + field + ".");
  return value;
}
function label(value: unknown, limit: number, field: string) {
  if (typeof value !== "string" || value !== value.trim() || value.length > limit ||
      !searchKey(value) || /[\x00-\x1f|\uD800-\uDFFF]/u.test(value))
    return fail("Check the " + field + " name. Use up to " + limit + " characters on one line.");
  return value;
}
function distinct(names: string[], field: string) {
  const seen = new Set<string>();
  for (const name of names) {
    const key = searchKey(name);
    if (seen.has(key)) return fail("Duplicate " + field + " · " + name);
    seen.add(key);
  }
  return seen;
}
function rules(value: unknown): Options {
  if (value === undefined) return { enabled: [...classicRules.enabled] };
  object(value, ["enabled", "preset"]);
  if (!validRules({ ...value, notes: "" } as Rules)) return fail("Choose known rules and clauses.");
  return structuredClone(value) as Options;
}
function baseList(choice: GameChoice) {
  return areasFor({ ...initial(), game: choice.game, customGame: choice.customGame, members: [] }).map((a) => a.name);
}

// Profiles are data, never reader scripts or copies of a save. Materialize
// normal create options so the full editor, API and offline validations agree.
export function previewGameProfile(input: unknown) {
  if (input && typeof input === "object" && "format" in input && input.format === "nuzlocke.game")
    input = { ...identity, ...previewDefinition(input).choice };
  object(input, ["format", "version", "game", "customGame", "strict", "partySize", "levelCap",
    "baseAreas", "areas", "hiddenAreas", "checkpoints", "types", "moves", "rules"]);
  if (input.format !== identity.format || input.version !== identity.version)
    return fail("Choose a version 1 Nuzlocke game profile.");
  const { game, customGame, strict, partySize: size = partySize, levelCap, baseAreas = true } = input;
  if (!isGame(game)) return fail("Choose a listed base game.");
  const choice: GameChoice = { game };
  if (customGame !== undefined) {
    object(customGame, ["name", "gen", "definition"]);
    const custom = structuredClone(customGame) as GameChoice["customGame"];
    if (!custom || !validCustomGame(custom, game)) return fail("Check the game file, name and roster generation.");
    choice.customGame = custom;
  }
  if (typeof baseAreas !== "boolean" || (strict !== undefined && typeof strict !== "boolean") || (strict && customGame && !choice.customGame?.definition?.dex))
    return fail("Check the area and strict mode options. Strict mode needs a listed game or a game file with a Pokédex.");
  if (!isPartySize(size)) return fail("Choose a party size from 1 to 30.");
  if (levelCap !== undefined && (typeof levelCap !== "number" || !Number.isInteger(levelCap) || levelCap < 1 || levelCap > 255))
    return fail("Choose a level cap from 1 to 255 or leave it blank.");
  const areas = list(input.areas, "areas").map((s) => label(s, maxArea, "area"));
  const hiddenAreas = list(input.hiddenAreas, "hidden areas").map((s) => label(s, maxArea, "hidden area"));
  const included = distinct(areas, "area");
  distinct(hiddenAreas, "hidden area");
  const checkpoints = list(input.checkpoints, "checkpoints").map((c) => {
    object(c, ["name", "icon"]);
    const name = label(c.name, maxCheckpoint, "checkpoint");
    if (/^\[([ x-]?)\]/i.test(name)) return fail("Leave progress marks out of checkpoint names.");
    if (c.icon === undefined) return { name };
    if (typeof c.icon !== "string" || c.icon.length > 100 || !/^[\w-]+(\/[\w-]+)?$/.test(c.icon))
      return fail("Choose a built-in checkpoint icon name.");
    return { name, icon: c.icon };
  });
  distinct(checkpoints.map((c) => c.name), "checkpoint");
  const types = list(input.types, "types").map((t) => {
    object(t, ["name", "color"]);
    const name = label(t.name, maxType, "type");
    if (typeof t.color !== "string" || !/^#[\da-f]{6}$/i.test(t.color)) return fail("Use a six-digit hex type color.");
    return { name, color: t.color.toLowerCase() };
  });
  const moves = list(input.moves, "moves").map((m) => {
    object(m, ["name", "type"]);
    return { name: label(m.name, maxMove, "move"), type: label(m.type, maxType, "type") };
  });
  distinct(types.map((t) => t.name), "type");
  distinct(moves.map((m) => m.name), "move");
  const profile: GameProfile = {
    ...identity, ...choice, partySize: size, ...(strict && { strict }), ...(levelCap && { levelCap }),
    baseAreas, areas, hiddenAreas, checkpoints, types, moves, rules: rules(input.rules),
  };
  const trainer: Trainer = {};
  function put(field: keyof Trainer, value: string) {
    if (!value) return;
    if (!validTrainerField(field, value))
      return fail(trainerFields[field][0] + " can use up to " + trainerFields[field][1] + " characters.");
    trainer[field] = value;
  }
  const base = baseList(choice);
  const excluded = new Map(hiddenAreas.map((a) => [searchKey(a), a]));
  if (!baseAreas)
    for (const a of base) if (!included.has(searchKey(a))) excluded.set(searchKey(a), a);
  put("areas", areas.join("\n"));
  put("hiddenAreas", [...excluded.values()].join("\n"));
  if (levelCap) put("levelCap", String(levelCap));
  put("checkpoints", writeCheckpoints(checkpoints.map((c) => ({ ...c, earned: false }))));
  put("types", writeTypes(types));
  put("moveTypes", writeMoveTypes(moves));
  if (readCheckpoints(trainer).length !== checkpoints.length || readTypes(trainer).length !== types.length ||
      readMoveTypes(trainer).length !== moves.length) return fail("Check for duplicate or invalid names.");
  const create = {
    ...structuredClone(choice), ...(choice.customGame ? {} : { guided: true }), ...(strict && { strict }),
    partySize: size, rules: { ...structuredClone(profile.rules), notes: "" },
    ...(Object.keys(trainer).length && { trainer }),
  };
  const run = createRun(newRun(create));
  const marks = checkpointsFor(run);
  if (marks.filter((c) => c.custom).length !== checkpoints.length)
    return fail("Leave the game’s automatic badges out of the checkpoint list.");
  const visible = areasFor(run).filter((a) => !a.hidden).map((a) => a.name);
  return { profile, create, name: gameName(choice), areas: visible, checkpoints: marks.map((m) => m.name) };
}

const lines = (s?: string) => (s ?? "").split("\n").map((s) => s.trim()).filter(Boolean);
// Allowlist setup fields. Even a customized rule's wording or a checkpoint
// picture may contain personal information and must never follow the template.
export function gameProfile(run: Run): GameProfile {
  const { trainer, game, customGame, strict, rules: { enabled, preset } = classicRules } = run;
  const hidden = lines(trainer?.hiddenAreas);
  const keys = new Set(hidden.map(searchKey));
  const base = baseList(run);
  const baseAreas = !base.length || !base.every((a) => keys.has(searchKey(a)));
  const builtIn = new Set(base.map(searchKey));
  const added = new Set(lines(trainer?.areas).map(searchKey));
  return previewGameProfile({
    ...identity, game, ...(customGame && { customGame }), ...(strict && { strict }),
    partySize: partyLimit(run), ...(trainer?.levelCap && { levelCap: Number(trainer.levelCap) }),
    baseAreas, areas: lines(trainer?.areas), hiddenAreas: baseAreas ? hidden : hidden.filter((a) => !builtIn.has(searchKey(a)) || added.has(searchKey(a))),
    checkpoints: checkpointsFor(run).filter((c) => c.custom).map(({ name, icon }) => ({ name, ...(icon && { icon }) })),
    types: readTypes(trainer), moves: readMoveTypes(trainer), rules: { enabled, ...(preset && { preset }) },
  }).profile;
}
