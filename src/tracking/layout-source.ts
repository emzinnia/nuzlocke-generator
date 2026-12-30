import { ApiError } from "../api-input.ts";
import { decodeLayout, type LayoutSample } from "../rom/layout.mjs";
import type { Run } from "../run.ts";
import { liveReview, validateFrame } from "./frame.ts";
import type { Choices } from "./matches.ts";
import type { Links } from "./review.ts";

export type Sample = Omit<LayoutSample, "fields">;
function player(run: Run, trainerId?: string) {
  const id = run.trainer?.id;
  if (trainerId && id && id.replace(/^0+(?=.)/, "") !== trainerId)
    throw new ApiError("Different trainer ID. Check the layout and open the correct run.", 409);
}
export function readLayout(run: Run, bytes: Uint8Array, layout: unknown) {
  const result = decodeLayout(bytes, layout);
  player(run, result.trainerId);
  result.frame = validateFrame(run, result.frame);
  return result;
}
export function layoutReview(run: Run, sample: Sample, links: Links, choices?: Choices) {
  player(run, sample.trainerId);
  // Two manual samples do not establish that a faint occurred. Do not
  // manufacture a previous frame, even when the party appears unchanged.
  const result = liveReview(run, sample.frame, links, undefined, choices);
  if (sample.frame.badges === undefined) result.preview.badgesRead = false;
  result.preview.warnings.push("Review the custom layout against the game before applying.");
  if (!sample.trainerId) result.preview.warnings.push("This layout has no trainer ID. Check the player.");
  return result;
}
