import { ApiError, object } from "../api-input.ts";
import { isDead } from "../box.ts";
import { validCause, type Entry } from "../journey.ts";
import { deathFor, locationOf, type Run } from "../run.ts";
import { trackingBase, valuesBase, type Update, type UpdateParts } from "../update.ts";

export type Loss = { member: string; cause?: string; step?: string };

// A checked death always moves its Pokémon and writes a journal entry in the same edit.
// The plan for a save is neutral until the player makes that choice.
export function trackedEdit(run: Run, id: string, input: Record<string, unknown>, parts: UpdateParts): Update {
  if (typeof input.base !== "string") throw new ApiError("Supply the tracking preview’s base.", 422);
  if (input.base !== trackingBase(run)) throw new ApiError("The run changed. Review the latest changes first.", 409);
  const deaths = input.deaths === undefined ? [] : input.deaths;
  if (!Array.isArray(deaths)) throw new ApiError("Send deaths as a list.", 422);
  const update: Update = { action: "update", id, runId: run.id, tracking: input.base, ...structuredClone(parts) };
  if (update.entries?.some((e) => e.kind === "death" || (e.deaths !== undefined && (!Array.isArray(e.deaths) || e.deaths.length)) || e.causes))
    throw new ApiError("Send losses in deaths.", 422);
  const seen = new Set<string>();
  for (const loss of deaths) {
    object(loss, ["member", "cause", "step"]);
    const { member, cause, step } = loss;
    if (typeof member !== "string" || seen.has(member) || (cause !== undefined && !validCause(cause)))
      throw new ApiError("Check the Pokémon and the cause of death.", 422);
    seen.add(member);
    const current = run.members.find((m) => m.id === member);
    const added = update.added?.find((m) => m.id === member);
    if (!current && !added) throw new ApiError("Unknown Pokémon.", 404);
    if (deathFor(run, member) || (current && run.boxes.some((b) => b.id === locationOf(current) && isDead(b))))
      throw new ApiError("This death has already been recorded.", 409);
    let box = run.boxes.find(isDead) ?? update.boxes?.find(isDead);
    if (!box) {
      box = { id: crypto.randomUUID(), name: "Dead" };
      (update.boxes ??= []).push(box);
    }
    if (added) {
      added.slot = 0;
      if (box.id === "0") delete added.box;
      else added.box = box.id;
    } else {
      let row = update.members?.find((m) => m.id === member);
      if (!row) {
        row = { id: member, values: {}, base: "" };
        (update.members ??= []).push(row);
      }
      row.values.slot = box.id;
      row.base = valuesBase(run, member, row.values);
    }
    let entry: Entry;
    if (step !== undefined) {
      const battle = update.entries?.find((e) => e.step === step && (e.kind === "win" || e.kind === "loss"));
      if (!battle) throw new ApiError("Choose a battle in this update.", 422);
      entry = battle;
    } else {
      entry = { id: crypto.randomUUID(), kind: "death", step: "Dead", deaths: [] };
      (update.entries ??= []).push(entry);
    }
    (entry.deaths ??= []).push(member);
    if (cause) (entry.causes ??= {})[member] = String(cause);
  }
  return update;
}

// Public commands omit field versions. Like update, the server derives those from the reviewed run.
export function trackCommand(run: Run, parts: UpdateParts = {}, deaths: Loss[] = []) {
  const { members, trainer, ...rest } = parts;
  return {
    action: "track" as const, base: trackingBase(run), ...rest,
    ...(members && { members: members.map(({ id, values }) => ({ id, values })) }),
    ...(trainer && { trainer: trainer.map(({ key, value }) => ({ key, value })) }),
    deaths,
  };
}
