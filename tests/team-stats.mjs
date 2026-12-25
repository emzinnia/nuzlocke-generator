import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, synced } from "./browser-fixture.mjs";

test("run stats follow edits, and custom stats reach other tabs, undo and the image", async (t) => {
  const f = await fixture(t);
  const [p, other] = [await f.page(), await f.page()];
  await p.getByRole("tab", { name: "Trainer" }).click();
  const stats = p.locator("#run-stats");
  assert.match(await stats.textContent(), /Average level.*Common types/);
  const cap = p.locator("#trainer-levelCap");
  await cap.fill("abc");
  await cap.press("Enter");
  assert.match(await p.locator("#trainer-error").textContent(), /1 to 255/);
  assert.equal(await cap.inputValue(), "");
  await cap.fill("8");
  await cap.press("Enter");
  await stats.getByText(/Mabel \(10\), Rocky \(9\)/).waitFor();
  const own = p.getByRole("textbox", { name: "Your stats" });
  await own.fill("Wipes: 2\nFavorite: <Pip>");
  await own.blur();
  await synced(p);
  await other.waitForFunction(() => window.nuzlocke.v1.stats().custom.length === 2);
  await p.getByRole("tab", { name: "Style" }).click();
  await p.locator("#image-sections").getByLabel("Record").check();
  const hash = () => p.evaluate(async () => {
    const png = await (await window.nuzlocke.v1.png()).arrayBuffer();
    return [...new Uint8Array(await crypto.subtle.digest("SHA-256", png))].join();
  });
  // Stats sit in Record, and one with markup in it still draws.
  const withStats = await hash();
  await p.evaluate(() => window.nuzlocke.v1.command({ action: "trainer", key: "stats", value: "" }));
  assert.notEqual(await hash(), withStats);
  await p.locator("header #undo").click();
  await p.waitForFunction(() => window.nuzlocke.v1.stats().custom.length === 2);
  assert.equal(await hash(), withStats);
});
