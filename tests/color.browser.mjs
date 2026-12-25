import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./browser-fixture.mjs";

test("pick sprite, type and game colors, undo a gesture and isolate a Stream draft", async (t) => {
  const p = await (await fixture(t)).page();
  const picker = p.locator(".color-picker:popover-open");
  const accent = p.locator("#style-options [name=accent]");
  const current = () => p.evaluate(() => window.nuzlocke.v1.themes().current.accent);
  const palette = () =>
    picker.locator(".palette-shades button").evaluateAll((buttons) => buttons.map((b) => b.value));
  const initial = await current();
  await p.click("#style-tab");
  await accent.click();
  await picker.getByRole("button", { name: "Pikachu", exact: true }).click();
  const colors = await p.evaluate(() => window.nuzlocke.v1.spritePalette("Pikachu"));
  await picker.locator(".palette-shades button").first().waitFor();
  assert.deepEqual(await palette(), colors);
  await picker.locator(".palette-shades button").nth(2).click();
  assert.equal(await current(), colors[2]);
  await picker.getByLabel("Shiny colors").click();
  await picker.locator(".palette-shades button").first().waitFor();
  assert.deepEqual(
    await palette(),
    await p.evaluate(() => window.nuzlocke.v1.spritePalette("Pikachu", { shiny: "1" })),
  );
  await picker.getByLabel("Find Pokémon colors").fill("seedot");
  await picker.getByRole("option", { name: "Seedot" }).click();
  await picker.locator(".palette-shades button").first().waitFor();
  assert.deepEqual(
    await palette(),
    await p.evaluate(() => window.nuzlocke.v1.spritePalette("Seedot")),
  );
  await picker.getByText("Types", { exact: true }).click();
  const symbols = picker.locator(".types-grid img");
  assert.equal(await symbols.count(), 20);
  assert.ok(await symbols.evaluateAll((all) => all.every((img) => img.src)));
  await picker.getByRole("button", { name: "Fire", exact: true }).click();
  assert.equal(
    await current(),
    await p.evaluate(() => window.nuzlocke.v1.catalog().typeColors.Fire),
  );
  await picker.getByText("Games", { exact: true }).click();
  await picker.getByRole("button", { name: "Blue", exact: true }).click();
  assert.equal(
    await current(),
    await p.evaluate(() => window.nuzlocke.v1.catalog().games.blue.color),
  );
  await picker.getByLabel("Restore original color").click();
  assert.equal(await current(), initial);
  const hex = picker.getByLabel("Hex color");
  await hex.fill("#fa4261");
  await hex.press("Enter");
  assert.equal(await current(), "#fa4261");
  await p.click("#undo");
  assert.equal(await current(), initial);
  await p.click("#redo");
  assert.equal(await current(), "#fa4261");
  await p.click("#menu-button");
  await p.click("#open-stream");
  await p.click("#stream summary");
  const tile = p.locator("#stream [name=card]");
  await tile.click();
  await picker.locator(".palette-plane").click({ position: { x: 82, y: 50 } });
  await picker.getByLabel("Hue").press("ArrowRight");
  await hex.fill("#abc");
  await picker.getByText("Done").click();
  assert.equal(await tile.evaluate((b) => b.value), "#aabbcc");
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.themes().current.card), "#ffffff");
  assert.equal(await p.evaluate(async () => (await window.nuzlocke.v1.stream()).version), 0);
  await p.setViewportSize({ width: 375, height: 740 });
  await tile.click();
  const rect = await picker.boundingBox();
  assert.ok(
    rect.x >= 0 && rect.x + rect.width <= 375 && rect.y >= 0 && rect.y + rect.height <= 740,
  );
  await p.keyboard.press("Escape");
  await picker.waitFor({ state: "hidden" });
  assert.ok(await p.locator("#stream").isVisible());
});
