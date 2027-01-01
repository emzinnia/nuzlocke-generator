import { ApiError } from "../api-input.ts";
import type { GameChoice } from "../games.ts";
import { melonPort, readMelonDS } from "./melonds.ts";
import { preset, readMGBA } from "./mgba.ts";
import { portDefault } from "./mgba-script.ts";
import type { LinkSettings, LiveInfo } from "./sources.ts";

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
export async function followPaired(run: GameChoice, settings: LinkSettings, signal: AbortSignal,
  publish: (info: LiveInfo) => void, status: (message: string, reset?: boolean) => void) {
  const ds = settings.source === "melonds";
  const port = settings.port ?? (ds ? melonPort : portDefault);
  const url = "http://127.0.0.1:" + port + "/v1/party";
  const layout = settings.layout;
  // At most two 6 × 236 byte Gen IV parties, each with one retry, in hex.
  const maxLength = ds ? 12288 : layout ? 2 * layout.bytes + 256 : 2048;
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
    if (response.status === 403) throw new ApiError(ds
      ? "Check the pairing code. Run the melonDS reader downloaded from this site."
      : "Check the pairing code and load the script from this site in mGBA.", 403);
    if (response.status === 503) {
      if (ds) {
        const size = Number(response.headers.get("content-length"));
        const reason = size > 0 && size <= 64 && (await response.json()).waiting;
        if (signal.aborted) return;
        waiting(reason === "game" ? "Waiting for a supported English DS game." :
          reason === "party" ? "Waiting for a complete party. Load your save and resume play." :
          "Reader connected. Check the melonDS ARM9 port, enable the GDB stub and resume play.");
      } else waiting(layout ? "Waiting for GBA game " + layout.code + ". Check the game and resume play in mGBA." :
        preset(run) ? "Waiting for English Radical Red 4.1. Check the version and resume play with a party." :
        "Waiting for a supported English game with a party. Resume play in mGBA.");
    } else {
      const size = Number(response.headers.get("content-length"));
      if (response.status !== 200 || !response.headers.get("content-type")?.includes("application/json") ||
          !Number.isInteger(size) || size < 1 || size > maxLength)
        throw new ApiError(ds ? "Check the melonDS reader and local port." : "Check the mGBA script and local port.", 400);
      const data = await response.text();
      if (signal.aborted) return;
      try {
        // Compare mapped observations, ignoring unrelated counters and the
        // DS clock. A ticking timer must not prevent two stable HP samples.
        const info = ds ? await readMelonDS(run, JSON.parse(data)) :
          layout ? await readMGBA(run, JSON.parse(data), layout) : undefined;
        const key = info ? JSON.stringify([info.player, info.label, { ...info.frame, time: undefined }]) : data;
        const update = ds ? key + info?.frame.time : key;
        if (key === previous && update !== processed) {
          const sample = info ?? await readMGBA(run, JSON.parse(data));
          if (signal.aborted) return;
          publish(sample);
          processed = update;
          message = "";
        }
        previous = key;
      } catch (e) {
        if (signal.aborted) return;
        if (e instanceof SyntaxError) waiting("Waiting for a complete reading from " + (ds ? "melonDS." : "mGBA."));
        else if (e instanceof ApiError && e.status === 422) waiting(e.message);
        else throw e;
      }
    }
    if (!signal.aborted) await wait(signal);
  }
}
