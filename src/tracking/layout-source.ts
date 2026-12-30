import { ApiError } from "../api-input.ts";
import { decodeLayout, type LayoutSample } from "../rom/layout.mjs";
import type { Run } from "../run.ts";
import type { Trainer } from "../trainer.ts";
import { liveReview, validateFrame } from "./frame.ts";
import type { Choices } from "./matches.ts";
import type { Links } from "./review.ts";

export type Sample = Omit<LayoutSample, "fields">;
export function checkPlayer(run: { trainer?: Trainer }, trainerId?: string) {
  const id = run.trainer?.id;
  if (trainerId && id && id.replace(/^0+(?=.)/, "") !== trainerId.replace(/^0+(?=.)/, ""))
    throw new ApiError("Different trainer ID. Check the layout and open the correct run.", 409);
}
export function readLayout(run: Run, bytes: Uint8Array, layout: unknown) {
  const result = decodeLayout(bytes, layout);
  checkPlayer(run, result.trainerId);
  result.frame = validateFrame(run, result.frame);
  return result;
}
export function layoutReview(run: Run, sample: Sample, links: Links, choices?: Choices) {
  checkPlayer(run, sample.trainerId);
  // A custom field mapping cannot establish a death or battle team.
  // Require confirmation for each change even during a live session.
  const result = liveReview(run, sample.frame, links, undefined, choices);
  if (sample.frame.badges === undefined) result.preview.badgesRead = false;
  result.preview.warnings.push("Review the custom layout against the game before applying.");
  if (!sample.trainerId) result.preview.warnings.push("This layout has no trainer ID. Check the player.");
  return result;
}
