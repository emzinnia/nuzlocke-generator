import { ApiError } from "../api-input.ts";
import { gameName, type GameChoice } from "../games.ts";
import type { Trainer } from "../trainer.ts";
import { compatible, portDefault } from "./mgba-script.ts";
import type { LinkSettings, LiveInfo } from "./sources.ts";

type Game = GameChoice & { trainer?: Trainer };
export function supportsMGBA(run: GameChoice) {
  return !run.customGame && compatible.some((game) => game === run.game);
}
export async function readMGBA(run: Game, input: unknown): Promise<LiveInfo> {
  const { decodeParty } = await import("./mgba-party.ts");
  let result;
  try { result = await decodeParty(input); }
  catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError("Waiting for stable party data.", 422);
  }
  const { frame, trainerId } = result;
  if (!supportsMGBA(run) || frame.game !== run.game)
    throw new ApiError("This game doesn’t match " + gameName(run) + ". Open the correct run.", 409);
  if (run.trainer?.id && run.trainer.id !== trainerId)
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
      waiting("Waiting for a supported English game with a party. Resume play in mGBA.");
    } else {
      const size = Number(response.headers.get("content-length"));
      if (response.status !== 200 || !response.headers.get("content-type")?.includes("application/json") ||
          !Number.isInteger(size) || size < 1 || size > 2048)
        throw new ApiError("Check the mGBA script and local port.", 400);
      const data = await response.text();
      if (data === previous && data !== processed) {
        try {
          const info = await readMGBA(run, JSON.parse(data));
          if (signal.aborted) return;
          publish(info);
          processed = data;
          message = "";
        } catch (e) {
          if (signal.aborted) return;
          if (!(e instanceof ApiError) || e.status !== 422) throw e;
          waiting(e.message);
        }
      }
      previous = data;
    }
    if (!signal.aborted) await wait(signal);
  }
}
