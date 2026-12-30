import { ApiError } from "./api.ts";
import { artFor } from "./appearance.ts";
import { embed } from "./themes/portrait.ts";
import type { Run } from "./run.ts";
import { streamScore } from "./stream-progress.ts";
import {
  slots,
  picture,
  streamImage,
  validateStream,
  type StreamConfig,
  type StreamAction,
} from "./stream.ts";

export type Output = {
  available: boolean;
  mode: "live" | "test" | "held" | "hidden";
  url: string | null;
  config: StreamConfig | null;
  version: number;
  connections: number;
  stalled: boolean;
  lastAck: number;
  image?: string | null;
};
export type Control = {
  version: number;
  action: StreamAction;
  revision?: number;
  config?: StreamConfig;
};

export async function readOutput(id: string, preview = false): Promise<Output> {
  return request(id, preview);
}
export async function controlOutput(
  id: string,
  input: Control,
  key: string = crypto.randomUUID(),
): Promise<Output> {
  return request(id, false, input, key);
}
async function request(id: string, preview: boolean, input?: Control, key?: string) {
  const response = await fetch(
    "/api/v1/runs/" + encodeURIComponent(id) + "/stream" + (preview ? "?preview=1" : ""),
    {
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
      ...(input && key
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json", "Idempotency-Key": key },
            body: JSON.stringify(input),
          }
        : {}),
    },
  );
  const result = await response.json();
  if (!response.ok) throw new ApiError(result.error, response.status);
  return result;
}

export async function streamPreview(run: Run, config: StreamConfig, sample = false) {
  return (await browserFrame(run, config, sample)).image;
}

export async function browserFrame(run: Run, config: StreamConfig, sample = false) {
  const draft = validateStream(structuredClone(config));
  const members = slots(run, sample);
  const images = await Promise.all(
    members.map(async (m) => {
      if (!m) return null;
      const art = artFor(m.species, m.details);
      const frame = picture(art, draft.theme.art);
      const src = await embed(frame.src);
      return src ? { ...frame, src } : { src: await embed(art.icon), pixel: true };
    }),
  );
  const score = streamScore(run, draft, sample);
  return { image: streamImage(draft, members, images, score), events: score.events };
}
