import { ApiError } from "../api-input.ts";
import { gameName, hackOf, type GameChoice } from "../games.ts";
import type { Trainer } from "../trainer.ts";
import { decodeWindow } from "../rom/layout.mjs";
import { checkPlayer } from "./layout-source.ts";
import { compatible, portDefault } from "./mgba-script.ts";
import type { LinkSettings, LiveInfo } from "./sources.ts";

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

function wait(signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    };
    const timer = window.setTimeout(finish, 300);
    signal.addEventListener("abort", finish, { once: true });
  });
}

// One in-flight read. Two equal samples keep a rearrangement, a half-loaded
// save or an in-progress memory update from looking like a real loss.
export async function followMGBA(run: Game, settings: LinkSettings, signal: AbortSignal,
  publish: (info: LiveInfo) => void, status: (message: string, reset?: boolean) => void) {
  const url = "http://127.0.0.1:" + (settings.port ?? portDefault) + "/v1/party";
  const layout = settings.layout;
  const maxLength = layout ? 2 * layout.bytes + 256 : 2048;
  let previous = "";
  let processed = "";
  let message = "";
  function waiting(text: string) {
    previous = processed = "";
    if (message !== text) status(text, true);
    message = text;
  }
  while (!signal.aborted) {
    const response = await fetch(url, {
      headers: { Authorization: "Bearer " + settings.token },
      mode: "cors", credentials: "omit", cache: "no-store", redirect: "error",
      referrerPolicy: "no-referrer", signal: AbortSignal.any([signal, AbortSignal.timeout(4500)]),
    });
    if (signal.aborted) return;
    if (response.status === 403) throw new ApiError("Check the pairing code and load the script from this site in mGBA.", 403);
    if (response.status === 503) {
      waiting(layout ? "Waiting for GBA game " + layout.code + ". Check the game and resume play in mGBA." :
        preset(run) ? "Waiting for English Radical Red 4.1. Check the version and resume play with a party." :
        "Waiting for a supported English game with a party. Resume play in mGBA.");
    } else {
      const size = Number(response.headers.get("content-length"));
      if (response.status !== 200 || !response.headers.get("content-type")?.includes("application/json") ||
          !Number.isInteger(size) || size < 1 || size > maxLength)
        throw new ApiError("Check the mGBA script and local port.", 400);
      const data = await response.text();
      if (signal.aborted) return;
      try {
        // A window can contain unrelated counters that change every frame.
        // Compare just the mapped observations, never unrelated RAM.
        const info = layout ? await readMGBA(run, JSON.parse(data), layout) : undefined;
        const key = info ? JSON.stringify([info.player, info.frame]) : data;
        if (key === previous && key !== processed) {
          const sample = info ?? await readMGBA(run, JSON.parse(data));
          if (signal.aborted) return;
          publish(sample);
          processed = key;
          message = "";
        }
        previous = key;
      } catch (e) {
        if (signal.aborted) return;
        if (e instanceof SyntaxError) waiting("Waiting for a complete reading from mGBA.");
        else if (e instanceof ApiError && e.status === 422) waiting(e.message);
        else throw e;
      }
    }
    if (!signal.aborted) await wait(signal);
  }
}
