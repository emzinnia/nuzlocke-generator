import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, synced } from "./browser-fixture.mjs";

test("the area list follows catches, filters, and shares added and hidden areas", async (t) => {
  const f = await fixture(t);
  const [p, other] = [await f.page(), await f.page()];
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.evaluate(() => window.nuzlocke.v1.command({ action: "add", species: "Abra", level: 10, details: { met: "Route 24" } }));
  // The button stays clear of the sidebar toggle in the same corner.
  const gap = await p.evaluate(() => {
    const [a, b] = ["#open-areas", '.panel-toggle[aria-controls="timeline"]'].map((s) => document.querySelector(s).getBoundingClientRect());
    return b.left - a.right;
  });
  assert(gap >= 4, String(gap));
  await p.getByRole("button", { name: "Areas", exact: true }).click();
  const dialog = p.getByRole("dialog", { name: "Encounter areas" });
  const rows = dialog.locator("li");
  const all = await rows.count();
  assert(all > 30);
  assert.equal(await rows.filter({ hasText: /^Route 24Caught/ }).count(), 1);
  await dialog.getByRole("button", { name: "Hide Route 1", exact: true }).click();
  assert.equal(await rows.count(), all - 1);
  await dialog.getByLabel("Add an area").fill("route 24");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  assert.match(await dialog.getByRole("alert").textContent(), /already here/);
  await dialog.getByLabel("Add an area").fill("Secret Grove");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  assert.equal(await rows.count(), all);
  await synced(p);
  await other.waitForFunction(() => window.nuzlocke.v1.areas().areas.some((a) => a.custom && a.name === "Secret Grove"));
  await dialog.getByLabel("Show areas").selectOption("hidden");
  await dialog.getByRole("button", { name: "Show Route 1", exact: true }).click();
  assert.equal(await rows.count(), 0);
  await dialog.getByLabel("Show areas").selectOption("used");
  await dialog.getByLabel("Order areas").selectOption("name");
  await dialog.getByRole("button", { name: "Go to Abra" }).click();
  assert.equal(await p.locator("#name").inputValue(), "Abra");
  assert.equal(await dialog.isVisible(), false);
  assert.deepEqual(errors, []);
});
