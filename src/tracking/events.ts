import { ApiError, object } from "../api-input.ts";
import { areasFor } from "../areas.ts";
import { isDead } from "../box.ts";
import { checkpointsFor, withCheckpoint } from "../checkpoints.ts";
import { isGuided, splitForm, validEntry, type Entry } from "../journey.ts";
import type { Run } from "../run.ts";
import { trackingBase, type UpdateParts } from "../update.ts";
import { isLevel, openPartySlot, validName } from "../utils/pokemon.ts";
import { trackedEdit } from "./command.ts";

const fields = {
  catch: ["step", "species", "level", "name", "method", "note"],
  miss: ["step", "note"],
  battle: ["result", "step", "opponent", "team", "note", "deaths"],
  death: ["deaths"],
  checkpoint: ["name", "levelCap"],
  note: ["step", "note"],
} as const;

const text = (value: unknown, length: number): value is string =>
  typeof value === "string" && !!value && value.trim() === value && value.length <= length &&
  !/[\x00-\x1f\uD800-\uDFFF]/u.test(value);

// An event is a single guarded update, whether the player is using a supplied
// guide, a community area list, or an original game with no guide at all.
export function manualEvent(run: Run, id: string, input: unknown) {
  const kind = (input as { kind?: string })?.kind as keyof typeof fields;
  if (typeof kind !== "string" || !Object.hasOwn(fields, kind)) throw new ApiError("Choose an event.");
  object(input, ["kind", ...fields[kind]]);
  const { note, name, species, level, method = "Other", step = "Run", levelCap, deaths = [] } = input;
  if (!text(step, 100) || (note !== undefined && !text(note, 240))) throw new ApiError("Check the location and note.", 422);
  const base = trackingBase(run);
  const parts: UpdateParts = {};
  if (kind === "battle" || kind === "death") {
    if (!Array.isArray(deaths) || (kind === "death" && !deaths.length))
      throw new ApiError("Select at least one confirmed loss.", 422);
    for (const loss of deaths) {
      object(loss, ["member", "cause"]);
      if (!run.members.some((m) => m.slot && m.id === loss.member))
        throw new ApiError("Choose a Pokémon in your current party.", 422);
    }
    if (kind === "death") return trackedEdit(run, id, { base, deaths }, parts);
    const { result, opponent, team } = input;
    return trackedEdit(run, id, { base, deaths, battle: { result, opponent, step, team, note } }, parts);
  }
  const entry = { id: crypto.randomUUID(), step, ...(note && { note }) };
  if (kind === "checkpoint") {
    const mark = checkpointsFor(run).find((c) => c.custom && c.name === name);
    if (!mark) throw new ApiError("Choose one of your custom checkpoints.", 422);
    if (mark.earned) throw new ApiError("This checkpoint is already earned.", 409);
    parts.trainer = [{
      key: "checkpoints", value: withCheckpoint(run, mark.name, { earned: true }),
      base: run.trainerVersions?.checkpoints ?? "",
    }];
    if (levelCap !== undefined) {
      if (!isLevel(levelCap)) throw new ApiError("Choose a level cap from 1 to 255.", 422);
      parts.trainer.push({ key: "levelCap", value: String(levelCap), base: run.trainerVersions?.levelCap ?? "" });
    }
    parts.entries = [{ ...entry, kind: "note", note: "Reached " + mark.name + (levelCap ? " · Level cap " + levelCap : "") }];
  } else {
    const area = areasFor(run).find((a) => a.name === step && !a.hidden);
    if (kind === "note") {
      if (!note || (!area && step !== "Run")) throw new ApiError("Write a note and choose an area or the whole run.", 422);
      parts.entries = [{ ...entry, kind, note }];
    } else {
      if (!area || !input.step) throw new ApiError("Choose a visible encounter area.", 422);
      if (area.state !== "open") throw new ApiError("This area already has an encounter.", 409);
      if (kind === "miss") parts.entries = [{ ...entry, kind }];
      else {
        if (!validName(species) || !isLevel(level) || (name !== undefined && !validName(name)) || !text(method, 60))
          throw new ApiError("Check the species, level, nickname and method.", 422);
        const catchEntry: Entry = { ...entry, kind, species, level, method };
        if (run.strict && isGuided(run) && !area.custom && !validEntry(catchEntry, run))
          throw new ApiError("Choose an available species, method and level in the game timeline for this strict run.", 422);
        const slot = openPartySlot(run.members, run.partySize);
        let box = run.boxes.find((b) => !isDead(b));
        if (!slot && !box) {
          const id = crypto.randomUUID();
          parts.boxes = [{ id, name: "Boxed" }];
          box = { id, name: "Boxed", version: "" };
        }
        const mon = splitForm(species);
        parts.added = [{
          id: entry.id, name: name ?? mon.species, species: mon.species, level, slot,
          ...(!slot && box && box.id !== "0" && { box: box.id }),
          details: { met: step, metLevel: String(level), method, ...(mon.form && { form: mon.form }) },
        }];
        parts.entries = [catchEntry];
      }
    }
  }
  return trackedEdit(run, id, { base }, parts);
}
