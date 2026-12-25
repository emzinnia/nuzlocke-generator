import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, synced } from "./browser-fixture.mjs";

test("the image takes a size, a header color and a place for the trainer and rules", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const other = await f.page();
  const image = (page = p) => page.evaluate(async () => {
    const blob = await window.nuzlocke.v1.png();
    const { width, height } = await createImageBitmap(blob);
    const hash = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
    return { size: [width, height], hash: Array.from(new Uint8Array(hash)).join() };
  });
  const current = () => p.evaluate(() => window.nuzlocke.v1.themes().current);
  const plain = await image();
  await p.locator("#style-tab").click();
  const panel = p.locator("#style-panel");
  const size = panel.getByLabel("Image size");
  assert.equal(await size.inputValue(), "1440x1080");
  await size.selectOption("1080x1920");
  assert.deepEqual((await image()).size, [1080, 1920]);
  await size.selectOption("");
  const width = panel.getByLabel("Width");
  await width.fill("1200");
  await width.blur();
  assert.deepEqual((await image()).size, [1200, 1920]);
  // Out of range is left alone, and the box goes back.
  await width.fill("50");
  await width.blur();
  assert.equal(await width.inputValue(), "1200");
  assert.equal((await current()).width, 1200);
  await size.selectOption("1440x1080");
  assert.equal((await image()).hash, plain.hash, "back to the first image");

  assert.equal(await panel.getByLabel("Trainer and badges").isVisible(), false);
  const parts = p.locator("#image-sections");
  await parts.getByLabel("Badges").check();
  await parts.getByLabel("Rules").check();
  const seen = new Set([(await image()).hash]);
  const differs = async (what) => {
    const { hash } = await image();
    assert(!seen.has(hash), what);
    seen.add(hash);
  };
  await panel.getByLabel("Trainer and badges").selectOption("Left");
  await differs("left");
  await panel.getByLabel("Trainer and badges").selectOption("Right");
  await differs("right");
  await panel.getByLabel("Rules go").selectOption("Trainer");
  await differs("rules with the trainer");
  await panel.getByLabel("Run title").check();
  await differs("title");
  await panel.getByLabel("Color the header").check();
  await differs("header");
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.command({ action: "set", member: api.get().members.find((m) => m.slot === 1).id, field: "move1", value: "Surf" });
    api.setTheme({ ...api.themes().current, fields: ["nickname", "moves"] });
  });
  await differs("moves");
  await panel.getByLabel("Moves look like").selectOption("Colors");
  await differs("move colors");
  await synced(p);
  const mine = await image();
  await other.waitForFunction(() => window.nuzlocke.v1.get().style?.moves === "Colors");
  assert.equal((await image(other)).hash, mine.hash);
  await p.locator("header #undo").click();
  assert.equal((await current()).moves, "Line");
});
