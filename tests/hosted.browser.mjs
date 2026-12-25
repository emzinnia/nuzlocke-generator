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

test("two hosted owners Soul Link, and a partner with no runs starts one", async (t) => {
  const { url, browser } = await hosted(t);
  const visit = async (name) => {
    const p = await (await browser.newContext()).newPage();
    p.setDefaultTimeout(10000);
    await p.goto(url);
    await p.locator("#status", { hasText: /^Synced$/ }).waitFor();
    if (name) await p.evaluate((name) => window.nuzlocke.v1.identity({ name, icon: "Eevee", shiny: false }), name);
    return p;
  };
  const [a, b, c] = await Promise.all([visit("Alex"), visit("Sam"), visit()]);
  const mine = await a.evaluate(() => window.nuzlocke.v1.create({ title: "Mine", starter: "Bulbasaur" }));
  await a.locator("#status", { hasText: /^Synced$/ }).waitFor();
  const invite = await a.evaluate(() => window.nuzlocke.v1.linkInvite());

  // Pasted into a tab that already has the app open.
  await b.evaluate((hash) => { location.hash = hash; }, new URL(invite.url).hash);
  await b.locator("#join-title").getByText("Mine").waitFor();
  assert.ok(await b.locator("#join-existing").isHidden(), "there is no run to choose yet");
  await b.locator("#join-new").click();
  await b.locator("#join").waitFor({ state: "hidden" });

  // Each sees the other by name, and neither gains the other's run.
  await a.locator("#partner-party h2").getByText("Sam’s party").waitFor();
  await b.locator("#partner-party h2").getByText("Alex’s party").waitFor();
  for (const p of [a, b]) {
    assert.equal(await p.evaluate(() => window.nuzlocke.v1.list().length), 1);
    await p.waitForFunction(() => window.nuzlocke.v1.sync().count === 2);
  }
  assert.equal(await b.locator("#partner-party button").count(), 1);

  // Changes arrive live, including after the partner's page reloads.
  await b.reload();
  await b.locator("#partner-party").waitFor();
  await a.evaluate((member) => window.nuzlocke.v1.command({ action: "set", member, field: "name", value: "Fern" }), mine.run.members[0].id);
  await b.waitForFunction(() => window.nuzlocke.v1.partner()?.run.members[0].name === "Fern");

  // Someone else can still use the link to watch.
  await c.goto("about:blank");
  await c.goto(invite.url);
  await c.locator("#join-watch").click();
  await c.waitForFunction(() => document.body.dataset.guest === "viewer");
  assert.equal(await c.evaluate(() => window.nuzlocke.v1.get().title), "Mine");
});
