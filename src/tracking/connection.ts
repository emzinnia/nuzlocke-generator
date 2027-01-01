import { ApiError, object } from "../api-input.ts";
import type { GameChoice } from "../games.ts";
import { memoryLayout } from "../rom/layout.mjs";
import { followPaired } from "./paired.ts";
import { labels, pokelink, souldew, type LinkSettings, type LiveInfo } from "./sources.ts";

type Listener = { receive: (value: LiveInfo) => void; status: (message: string, reset?: boolean) => void };
const limit = 4 * 1024 * 1024;
export function linkOptions(input: unknown): LinkSettings {
  object(input, ["source", "port", "token", "run", "player", "layout"]);
  const { source, port, token, run, player } = input;
  const paired = source === "mgba" || source === "melonds";
  const valid = (x: unknown, n: number) => x === undefined || (typeof x === "string" && x.length > 0 && x.length <= n && !/[\x00-\x1f]/.test(x));
  if (typeof source !== "string" || !Object.hasOwn(labels, source) ||
      (port !== undefined && (!Number.isInteger(port) || Number(port) < 1024 || Number(port) > 65535)) ||
      !valid(player, 64) || !valid(token, 256) || !valid(run, 32) ||
      (source === "souldew" && ((player !== undefined && !/^p[1-4]$/.test(String(player))) ||
        (run !== undefined && !/^(current|[a-zA-Z0-9_-]{8})$/.test(String(run))))) ||
      (paired && (typeof token !== "string" || !/^[a-f0-9]{32}$/.test(token) || player !== undefined)) ||
      (source !== "souldew" && (run !== undefined || (!paired && token !== undefined))) ||
      (source !== "mgba" && input.layout !== undefined) ||
      (source === "custom" && (player !== undefined || port !== undefined)))
    throw new ApiError("Check the connection type, local port and player.", 422);
  return { ...input, ...(input.layout !== undefined && { layout: memoryLayout(input.layout) }) } as LinkSettings;
}

export async function streamEvents(stream: ReadableStream<Uint8Array>, receive: (event: string, data: unknown) => void) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      pending += decoder.decode(value, { stream: true });
      if (pending.length > limit) throw new ApiError("Game update too large.", 413);
      // Both LF and CRLF can fall across network chunk boundaries.
      const events = pending.split(/\r?\n\r?\n/);
      pending = events.pop()!;
      for (const block of events) {
        const lines = block.split(/\r?\n/);
        const event = lines.find((s) => s.startsWith("event:"))?.slice(6).trim() ?? "message";
        const data = lines.filter((s) => s.startsWith("data:")).map((s) => s.slice(5).trimStart()).join("\n");
        if (data && event === "state") receive(event, JSON.parse(data));
      }
    }
  } finally { await reader.cancel().catch(() => {}); }
}

// Same machine only. No tokens in URLs or third-party scripts. A reconnect
// must continue the same run and player, even when "current" changes.
export function connection(run: GameChoice, input: LinkSettings, { receive, status }: Listener) {
  const settings = linkOptions(input);
  if (settings.source === "custom") throw new ApiError("Send a local frame instead.", 422);
  let stopped = false;
  let retry = 0;
  let timer: number | undefined;
  let controller: AbortController | undefined;
  let identity: string | undefined;
  let protocol = 3;
  function publish(info: LiveInfo) {
    const key = JSON.stringify([info.run, info.player]);
    if (identity && key !== identity) throw new ApiError("Game or player changed. Reconnect to switch.", 409);
    identity = key;
    if (settings.source === "souldew") settings.run = info.run;
    settings.player = info.player;
    retry = 0;
    receive(info);
  }
  async function listen(signal: AbortSignal) {
    const api = "http://127.0.0.1:" + (settings.port ?? 47390) + "/api/v1/runs/";
    const response = await fetch(api + (settings.run ?? "current") + "/events?lang=en", {
      headers: { Accept: "text/event-stream", ...(settings.token && { Authorization: "Bearer " + settings.token }) },
      mode: "cors", credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer", signal,
    });
    if (response.status === 401 || response.status === 403) throw new ApiError("Check the token on souldew’s Stream page.", 403);
    if (response.status === 404) throw new ApiError("Open your run in souldew and reconnect.", 404);
    if (!response.ok || !response.body || !response.headers.get("content-type")?.includes("text/event-stream"))
      throw new Error("No event stream");
    await streamEvents(response.body, (_, data) => {
      if (!signal.aborted) publish(souldew(data, run, settings));
    });
  }
  // PokéLink classic sends ordinary JSON Socket.IO events over a WebSocket.
  // Subscribe only to the default namespace. Never evaluate a supplied client.
  function socket(signal: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
      const read = pokelink(run, settings);
      const ws = new WebSocket("ws://127.0.0.1:" + (settings.port ?? 3000) + "/socket.io/?EIO=" + protocol + "&transport=websocket");
      let ping: number | undefined;
      let timer = window.setTimeout(() => ws.close(), 10000);
      let opened = false;
      const close = () => ws.close();
      signal.addEventListener("abort", close, { once: true });
      ws.onmessage = ({ data }) => {
        if (signal.aborted || typeof data !== "string") return;
        if (data.length > limit) { ws.close(); return; }
        try {
          clearTimeout(timer);
          timer = window.setTimeout(close, 65000);
          if (data.startsWith("0")) {
            const hello = JSON.parse(data.slice(1));
            opened = true;
            if (protocol === 4) ws.send("40");
            else ping = window.setInterval(() => {
              if (ws.readyState === WebSocket.OPEN) ws.send("2");
            }, Math.max(1000, Math.min(Number(hello.pingInterval) || 20000, 30000)));
          } else if (data.startsWith("2")) ws.send("3" + data.slice(1));
          else if (data.startsWith("42[")) {
            const [event, payload] = JSON.parse(data.slice(2));
            const info = read(event, payload);
            if (info) publish(info);
          } else if (data === "1" || data === "41") ws.close();
        } catch (e) {
          if (e instanceof ApiError && e.status === 422) status(e.message);
          else { reject(e); ws.close(); }
        }
      };
      ws.onclose = () => {
        clearInterval(ping);
        clearTimeout(timer);
        signal.removeEventListener("abort", close);
        if (!opened) protocol = protocol === 3 ? 4 : 3;
        resolve();
      };
    });
  }
  async function start() {
    controller = new AbortController();
    const signal = controller.signal;
    try {
      if (settings.source === "souldew") await listen(signal);
      else if (settings.source === "mgba" || settings.source === "melonds") await followPaired(run, settings, signal, publish, status);
      else await socket(signal);
    } catch (e) {
      if (stopped) return;
      if (e instanceof ApiError && e.status !== 422) {
        status(e.message, true);
        return;
      }
    }
    if (stopped) return;
    const wait = Math.min(15, 2 ** Math.min(4, retry++));
    status("Check " + labels[settings.source] + " and local network access. Retrying in " + wait + "s…", true);
    timer = window.setTimeout(start, wait * 1000);
  }
  void start();
  return () => {
    stopped = true;
    clearTimeout(timer);
    controller?.abort();
  };
}
