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
  let child, browser;
  // The service worker can still be fetching assets when the assertion
  // finishes. Close the browser and server before removing their files.
  t.after(async () => {
    try {
      await browser?.close();
    } finally {
      if (child && child.exitCode === null && child.signalCode === null) {
        const stopped = once(child, "exit");
        child.kill("SIGKILL");
        await stopped;
      }
      await rm(dir, { recursive: true, force: true });
    }
  });
  const build = spawn("npx", ["vite", "build", "src", "--outDir", out, "--emptyOutDir"], {
    env: { ...process.env, VITE_HOSTED: "1" },
    stdio: ["ignore", "ignore", "inherit"],
  });
  assert.equal((await once(build, "exit"))[0], 0);
  child = spawn(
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
  const [port] = await once(child, "message");
  browser = await chromium.launch({ channel: "chromium" });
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
  // A comparison offers only this owner's compatible attempts. Asking for
  // another owner's run explicitly has the same response as a missing ID.
  const other = await (await browser.newContext()).newPage();
  await other.goto(url);
  await other.locator("#status", { hasText: /^Synced$/ }).waitFor();
  const foreign = await other.evaluate(() => window.nuzlocke.v1.create({ title: "Private", starter: "Squirtle" }).id);
  await other.locator("#status", { hasText: /^Synced$/ }).waitFor();
  const compare = (others) => fetch(url + "/api/v1/runs/" + id + "/attempts", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
    body: JSON.stringify({ others }),
  });
  assert.deepEqual((await (await compare([])).json()).choices, []);
  assert.equal((await compare([foreign])).status, 404);
  assert.equal((await compare([crypto.randomUUID()])).status, 404);
  const screen = (run) => fetch(url + "/api/v1/runs/" + run + "/team-screen", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
    body: JSON.stringify({ text: "Squirtle Lv. 9 FNT" }),
  });
  const draft = await (await screen(id)).json();
  assert.equal(draft.rows[0].possibleLoss, true);
  assert.equal(draft.rows[0].member, (await p.evaluate(() => window.nuzlocke.v1.get())).members[0].id);
  assert.equal((await screen(foreign)).status, 404);
});

test("hosted owners can capture a local window without publishing a URL or leaking drafts", async (t) => {
  const { url, browser } = await hosted(t);
  const p = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  p.setDefaultTimeout(10000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(url);
  const online = () => p.locator("#status", { hasText: /^Synced$/ }).waitFor();
  await online();
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.capture().catch((e) => e.status)), 409);
  await p.evaluate(() => window.nuzlocke.v1.create({ title: "QA private", game: "emerald", guided: true, starter: "Treecko" }));
  await online();
  await p.click("#menu-button");
  await p.click("#open-stream");
  const modal = p.locator("#stream");
  await modal.getByText("OBS Window Capture").waitFor();
  assert(await p.locator("#stream-copy").isHidden());
  for (const name of ["badges", "cap", "deaths", "catches", "memorial", "alerts"])
    await modal.locator('[name="' + name + '"]').check();
  const [popup] = await Promise.all([p.waitForEvent("popup"), p.click("#stream-test")]);
  await popup.waitForFunction(() => document.querySelector("img")?.naturalWidth === 1920);
  assert.equal(await popup.evaluate(() => window.opener === null), true);
  const state = () => p.evaluate(() => window.nuzlocke.v1.capture(true));
  async function waitForCapture(value) {
    const until = Date.now() + 10000;
    while (Date.now() < until) {
      const { mode, image } = await state();
      if (mode === value || image?.includes(">" + value + "<")) return;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.fail("No capture frame for " + value);
  }
  assert.match((await state()).image, /Caterpie/);
  await p.click("#draft");
  await p.click("#stream-live");
  await waitForCapture("0/8");
  assert.equal((await state()).url, null);
  assert.doesNotMatch((await state()).image, /Caterpie|QA private/);
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.controlCapture({ action: "hold", version: 1 }).catch((e) => e.status)), 409);
  await p.evaluate(() => window.nuzlocke.v1.command({ action: "log", entry: { kind: "win", step: "Roxanne", deaths: [] } }));
  await online();
  await waitForCapture("Stone Badge earned");
  await p.click("#stream-hold");
  await waitForCapture("held");
  const frozen = (await state()).image;
  assert.match(frozen, /1\/8/);
  assert.doesNotMatch(frozen, /Stone Badge earned/);
  await p.evaluate(() => window.nuzlocke.v1.undo());
  await online();
  assert.equal((await state()).image, frozen);
  await p.click("#stream-live");
  await waitForCapture("0/8");
  await p.click("#stream-close");
  await p.evaluate(() => window.nuzlocke.v1.create({ title: "Second" }));
  await online();
  await waitForCapture("hidden");
  assert.equal(popup.isClosed(), true);
  assert.deepEqual(errors, []);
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
  await c.waitForFunction(() => window.nuzlocke?.v1.get().title === "Mine");
});
