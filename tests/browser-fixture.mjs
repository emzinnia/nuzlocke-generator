import { spawn } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { chromium } from "playwright";

export async function fixture(t, { quickCatch = false, engine = chromium, chromiumArgs = [], serviceWorkers = "allow" } = {}) {
  const dir = await mkdtemp(join(tmpdir(), "red-team-"));
  const path = join(dir, "test.sqlite");
  let url, child;
  const start = async () => {
    const port = url ? Number(new URL(url).port) : 0;
    child = spawn(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `
    import {preview} from "vite";
    const app=await preview({root:"src",preview:{host:"127.0.0.1",port:${port},strictPort:true}});
    process.send(app.httpServer.address().port);
  `,
      ],
      { env: { ...process.env, RUN_DB: path }, stdio: ["ignore", "ignore", "inherit", "ipc"] },
    );
    const [bound] = await Promise.race([
      once(child, "message"),
      once(child, "exit").then(([code]) => {
        throw Error("Preview exited: " + code);
      }),
    ]);
    url = "http://127.0.0.1:" + bound;
  };
  const stop = async () => {
    if (!child || child.exitCode !== null || child.signalCode) return;
    const exited = once(child, "exit");
    child.kill("SIGKILL");
    await exited;
  };
  let browser;
  t.after(async () => {
    await browser?.close();
    await stop();
    await rm(dir, { recursive: true, force: true });
  });
  await start();
  browser = await engine.launch(engine === chromium ? { channel: "chromium", args: chromiumArgs } : {});
  const page = async (delay = 0, intercept) => {
    const context = await browser.newContext({ serviceWorkers });
    const p = await context.newPage();
    p.setDefaultTimeout(6000);
    if (intercept) await p.routeWebSocket("**/sync", intercept);
    else if (delay)
      await p.routeWebSocket("**/sync", (socket) => {
        const server = socket.connectToServer();
        socket.onMessage((data) => setTimeout(() => server.send(data), delay));
        server.onMessage((data) => setTimeout(() => socket.send(data), delay));
      });
    await p.goto(url);
    await synced(p);
    await p.locator("canvas").waitFor();
    if (quickCatch) await p.evaluate(() => window.nuzlocke.v1.catchPrompt(false));
    return p;
  };
  return { start, stop, page, path };
}
export const synced = (p) => p.getByText("Synced", { exact: true }).waitFor();
