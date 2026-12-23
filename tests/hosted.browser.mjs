// node --test tests/hosted.browser.mjs (builds its own hosted copy of the page)
import assert from "node:assert/strict";
import { test } from "node:test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { chromium } from "playwright";

async function hosted(t) {
  const dir = await mkdtemp(join(tmpdir(), "red-team-hosted-"));
  const out = join(dir, "dist");
  t.after(() => rm(dir, { recursive: true, force: true }));
  const build = spawn("npx", ["vite", "build", "src", "--outDir", out, "--emptyOutDir"], {
    env: { ...process.env, VITE_HOSTED: "1" },
    stdio: ["ignore", "ignore", "inherit"],
  });
  assert.equal((await once(build, "exit"))[0], 0);
  const child = spawn(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import {preview} from "vite";
    const app=await preview({root:"src",build:{outDir:${JSON.stringify(out)}},preview:{host:"127.0.0.1",port:0}});
    process.send(app.httpServer.address().port);
  `,
    ],
    {
      env: { ...process.env, HOSTED: "1", RUN_DB: join(dir, "test.sqlite"), DATABASE_URL: "" },
      stdio: ["ignore", "ignore", "inherit", "ipc"],
    },
  );
  t.after(() => child.kill("SIGKILL"));
  const [port] = await once(child, "message");
  const browser = await chromium.launch({ channel: "chromium" });
  t.after(() => browser.close());
  return { url: "http://127.0.0.1:" + port, browser };
}

test("a new hosted owner with no runs goes online and saves its first run", async (t) => {
  const { url, browser } = await hosted(t);
  const p = await (await browser.newContext()).newPage();
  p.setDefaultTimeout(10000);
  await p.goto(url);
  await p.waitForFunction(() => window.nuzlocke?.v1);
  await p.locator("#empty").waitFor();
  // With no runs, the header still reports the connection.
  await p.locator("#status", { hasText: /^Synced$/ }).waitFor();
  const { id } = await p.evaluate(() =>
    window.nuzlocke.v1.create({ title: "First run", starter: "Squirtle" }),
  );
  await p.getByText("Synced", { exact: true }).waitFor();
  const key = await p.evaluate(() => localStorage.getItem("nuzlocke-owner-key"));
  const response = await fetch(url + "/api/v1/runs", {
    headers: { Authorization: "Bearer " + key },
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(
    (body.runs ?? body).map((r) => r.id),
    [id],
  );
});
