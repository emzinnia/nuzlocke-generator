import { games } from "../src/games.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { preview } from "vite";

test("a missing route after an upgrade keeps the newest offline editor with older tabs open", async (t) => {
  let mode = "legacy";
  const worker = await readFile("offline.js", "utf8");
  const server = await preview({
    configFile: false,
    preview: { host: "127.0.0.1", port: 0 },
    plugins: [
      {
        name: "simulate-preview-upgrade",
        configurePreviewServer(server) {
          server.middlewares.use((req, res, next) => {
            if (mode === "missing") return res.writeHead(404).end("No app registered");
            if (mode === "legacy" && req.url === "/offline.js") {
              res.setHeader("Content-Type", "text/javascript");
              return res.end(
                "const version='red-legacy', files=['/', '/assets/old-worker.js'];\n" + worker,
              );
            }
            if (mode === "legacy" && req.url === "/assets/old-worker.js")
              return res.end("old asset");
            if (mode === "legacy" && req.url === "/")
              return res.end("<title>Previous build</title><input id='draft'>");
            next();
          });
        },
      },
    ],
  });
  t.after(() => server.close());
  const origin = "http://127.0.0.1:" + server.httpServer.address().port;
  const browser = await chromium.launch({ channel: "chromium" });
  t.after(() => browser.close());
  const context = await browser.newContext();
  const old = await context.newPage();
  await old.goto(origin);
  await old.evaluate(async () => {
    await navigator.serviceWorker.register("/offline.js");
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise((done) =>
        navigator.serviceWorker.addEventListener("controllerchange", done, { once: true }),
      );
    window.previousController = navigator.serviceWorker.controller;
  });
  await old.locator("#draft").fill("Uncommitted");

  mode = "current";
  const current = await context.newPage();
  current.setDefaultTimeout(5000);
  await current.goto(origin);
  await current.locator("#game-version[data-game]").waitFor();
  await current.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    await registration.update();
  });
  await old.waitForFunction(
    () => navigator.serviceWorker.controller !== window.previousController,
    undefined,
    { timeout: 5000 },
  );
  mode = "missing";
  await current.reload();
  assert.equal(await current.locator("#menu-button").count(), 1);
  await current.locator("#game-version").click();
  assert.equal(await current.locator("#game-results button").count(), Object.keys(games).length);
  assert.equal(
    await old.evaluate(async () => (await fetch("/assets/old-worker.js")).text()),
    "old asset",
  );
  assert.equal(await old.locator("#draft").inputValue(), "Uncommitted");
});
