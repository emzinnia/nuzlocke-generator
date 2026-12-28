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

test("the area map shows each state, moves by keyboard and opens the timeline", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.evaluate(async () => {
    const { create, command } = window.nuzlocke.v1;
    await create({ game: "firered", title: "Map", guided: true });
    command({ action: "add", species: "Abra", level: 10, details: { met: "Route 24" } });
    command({ action: "add", species: "Zubat", level: 10, details: { met: "Mt. Moon", hidden: "1" } });
  });
  await p.getByRole("button", { name: "Areas", exact: true }).click();
  const dialog = p.getByRole("dialog", { name: "Encounter areas" });
  await dialog.getByRole("button", { name: "Map", exact: true }).click();
  const place = (name) => dialog.locator(`.place[aria-label^="${name} ·"]`);
  assert.equal(await place("Route 24").getAttribute("aria-label"), "Route 24 · Caught · Abra");
  assert.equal(await place("Mt. Moon").getAttribute("data-state"), "missed");
  await place("Mt. Moon").click();
  const detail = dialog.getByRole("region", { name: "Selected area" });
  assert.match(await detail.textContent(), /Mt\. MoonMissed.*Clefairy/);
  // Choosing a place redraws the map, and the keyboard stays where it was.
  await place("Mt. Moon").focus();
  await p.keyboard.press("ArrowRight");
  const next = await p.evaluate(() => document.activeElement.getAttribute("aria-label"));
  assert(next && !next.startsWith("Mt. Moon"), next);
  await p.keyboard.press("Enter");
  assert.equal(await p.evaluate(() => document.activeElement.getAttribute("aria-label")), next);
  assert.equal(await dialog.locator('.place[aria-pressed="true"]').getAttribute("aria-label"), next);
  // Areas out of the filter stay as landmarks.
  await dialog.getByLabel("Show areas").selectOption("used");
  assert.equal(await dialog.locator(".place[role=button]").count(), 2);
  await dialog.getByLabel("Show areas").selectOption("all");
  await dialog.getByRole("button", { name: "One to Three Island" }).click();
  await place("Berry Forest").click();
  await detail.getByRole("button", { name: "Hide Berry Forest" }).click();
  assert.equal(await place("Berry Forest").count(), 0);
  await dialog.getByRole("button", { name: "Kanto", exact: true }).click();
  await place("Viridian Forest").click();
  await detail.getByRole("button", { name: "Open in timeline Viridian Forest" }).click();
  assert.equal(await dialog.isVisible(), false);
  assert.equal(await p.locator("#stop").inputValue(), "Viridian Forest");
  // The choice of view lasts, and maps of regions name every place.
  await p.evaluate(() => window.nuzlocke.v1.create({ game: "scarlet", title: "List", guided: true }));
  await p.getByRole("button", { name: "Areas", exact: true }).click();
  await dialog.getByRole("button", { name: "Kitakami", exact: true }).click();
  assert.equal(await dialog.locator(".spot-name", { hasText: "Timeless Woods" }).count(), 1);
  await place("Timeless Woods").click();
  assert.match(await detail.textContent(), /Timeless WoodsOpen/);
  assert.deepEqual(errors, []);
});

test("Pinwheel clause gives the outside and inside separate encounters in the editor", async (t) => {
  const p = await (await fixture(t, { quickCatch: true })).page();
  await p.evaluate(() => window.nuzlocke.v1.create({ game: "black", guided: true, starter: "Oshawott" }));
  await synced(p);
  const stop = p.locator("#stop");
  const outside = "Pinwheel Forest (Outside)", inside = "Pinwheel Forest (Inside)";
  await stop.selectOption(outside);
  const catchButton = (name) => p.getByRole("button", { name: "Catch " + name, exact: true });
  assert.equal(await catchButton("Sewaddle").count(), 0);
  await catchButton("Tympole").click();
  await synced(p);
  assert.equal(await stop.inputValue(), "Lenora");
  await p.locator("#open-areas").click();
  const dialog = p.getByRole("dialog", { name: "Encounter areas" });
  await dialog.getByRole("button", { name: "Map", exact: true }).click();
  const place = (name) => dialog.locator('.place[aria-label^="' + name + ' ·"]');
  assert.equal(await place(outside).getAttribute("data-state"), "caught");
  assert.equal(await place(inside).getAttribute("data-state"), "open");
  await place(inside).click();
  await dialog.getByRole("button", { name: "Open in timeline " + inside }).click();
  assert.equal(await stop.inputValue(), inside);
  assert.equal(await catchButton("Tympole").count(), 0);
  await catchButton("Sewaddle").click();
  await synced(p);
  await p.reload();
  await synced(p);
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.areas().areas.filter(a => a.name.startsWith("Pinwheel")).map(a => a.state)), ["caught", "caught"]);
});
