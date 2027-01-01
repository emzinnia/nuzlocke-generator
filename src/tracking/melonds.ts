import { ApiError } from "../api-input.ts";
import { gameName, games, type GameChoice } from "../games.ts";
import type { Trainer } from "../trainer.ts";
import type { LiveInfo } from "./sources.ts";

export const melonPort = 47392;
export const arm9Port = 3333;
export const dsFormats = {
  diamond: "DP", pearl: "DP", platinum: "Platinum", heartgold: "HGSS", soulsilver: "HGSS",
  black: "BW", white: "BW", "black-2": "B2W2", "white-2": "B2W2",
} as const;
export type DSGame = keyof typeof dsFormats;
export function supportsMelonDS(run: GameChoice) {
  return !run.customGame && Object.hasOwn(dsFormats, run.game);
}

export async function melonDSBridge(run: GameChoice, port = melonPort, arm9 = arm9Port) {
  if (!supportsMelonDS(run)) throw new ApiError("Choose a supported Nintendo DS game.", 422);
  if (![port, arm9].every(n => Number.isInteger(n) && n >= 1024 && n <= 65535) || port === arm9)
    throw new ApiError("Choose different local and ARM9 ports between 1024 and 65535.", 422);
  const origin = location.origin;
  if (!/^https?:\/\//.test(origin) || new URL(origin).origin !== origin)
    throw new ApiError("Open the editor on this computer over HTTP or HTTPS.", 422);
  const token = crypto.randomUUID().replaceAll("-", "");
  const { default: source } = await import("./melonds-bridge.mjs?raw");
  const settings = { origin, token, port, arm9Port: arm9 };
  const script = source + "\nstart(" + JSON.stringify(settings) + ");\n";
  return { script, fileName: "nuzlocke-melonds.mjs", token, port, arm9Port: arm9 };
}

export async function readMelonDS(run: GameChoice & { trainer?: Trainer }, input: unknown): Promise<LiveInfo> {
  const { decodeMelonDS } = await import("./melonds-party.ts");
  const { frame, player, battle } = decodeMelonDS(input);
  if (!supportsMelonDS(run) || frame.game !== run.game)
    throw new ApiError("This game doesn’t match " + gameName(run) + ". Open the correct run.", 409);
  if (run.trainer?.id && run.trainer.id.padStart(5, "0") !== player)
    throw new ApiError("Different trainer ID. Open the correct run or switch saves.", 409);
  const label = games[run.game].name + " · ID " + player + (battle ? " · Battle HP" : " · Field party");
  return { frame, player, run: run.game, label };
}
