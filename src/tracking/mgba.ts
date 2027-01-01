import { ApiError } from "../api-input.ts";
import { gameName, hackOf, type GameChoice } from "../games.ts";
import type { Trainer } from "../trainer.ts";
import { decodeWindow } from "../rom/layout.mjs";
import { checkPlayer } from "./layout-source.ts";
import { compatible } from "./mgba-script.ts";
import type { LiveInfo } from "./sources.ts";

type Game = GameChoice & { trainer?: Trainer };
export function preset(run?: GameChoice) {
  return run && !run.customGame ? hackOf(run.game)?.liveInfo : undefined;
}
export function supportsMGBA(run: GameChoice) {
  return !!preset(run) || !run.customGame && compatible.some((game) => game === run.game);
}
export async function readMGBA(run: Game, input: unknown, profile?: unknown): Promise<LiveInfo> {
  if (profile !== undefined) {
    try {
      const { layout, frame, trainerId } = decodeWindow(input, profile);
      checkPlayer(run, trainerId);
      const label = layout.name + " · " + layout.version + (trainerId ? " · ID " + trainerId : " · Check trainer");
      return { frame, player: trainerId ?? "unknown", run: layout.code!, label };
    } catch (e) {
      if (e instanceof ApiError) throw e;
      throw new ApiError(e instanceof Error ? e.message : "Check the custom layout.", 422);
    }
  }
  const { decodeParty, decodeRadicalParty } = await import("./mgba-party.ts");
  let result;
  try { result = preset(run) ? decodeRadicalParty(input, run.game) : await decodeParty(input); }
  catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError("Waiting for stable party data.", 422);
  }
  const { frame, trainerId } = result;
  if (!supportsMGBA(run) || frame.game !== run.game)
    throw new ApiError("This game doesn’t match " + gameName(run) + ". Open the correct run.", 409);
  if (preset(run)) checkPlayer(run, trainerId);
  else if (run.trainer?.id && run.trainer.id !== trainerId)
    throw new ApiError("Different trainer ID. Open the correct run or switch saves.", 409);
  return { frame, run: frame.game, player: trainerId, label: gameName(run) + " · ID " + trainerId };
}
