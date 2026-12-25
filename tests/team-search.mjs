import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fixture } from "./browser-fixture.mjs";

test("searching the roster marks matches, steps through them and leaves the run alone", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const box = p.getByRole("searchbox", { name: "Search your Pokémon" });
  const count = p.locator("#roster-search output");
  const missed = () => p.locator("#picker button.miss").evaluateAll((all) => all.map((b) => b.dataset.member));
  const revision = await p.evaluate(() => window.nuzlocke.v1.get().revision);
  await box.fill("type:electric | type:flying");
  assert.equal(await count.textContent(), "3 of 6");
  assert.deepEqual((await missed()).sort(), ["bulbasaur", "geodude", "rattata"]);
  await box.press("Enter");
  const first = await p.locator("#name").inputValue();
  await box.press("Enter");
  assert.notEqual(await p.locator("#name").inputValue(), first);
  assert.equal(await box.evaluate((el) => el === document.activeElement), true);
  // Mistakes keep everyone visible.
  await box.fill("typ:electric");
  assert.match(await count.textContent(), /Try type/);
  assert.deepEqual(await missed(), []);
  // Edits keep the search current, and spreadsheet rows show matches only.
  await box.fill("level:77");
  assert.equal(await count.textContent(), "0 of 6");
  await p.evaluate(() => window.nuzlocke.v1.command({ action: "set", field: "level", member: "pidgey", value: 77 }));
  await p.waitForFunction(() => document.querySelector("#roster-search output").textContent === "1 of 6");
  await p.locator("#sheet").click();
  assert.equal(await p.locator("#sheet-dialog #picker button[data-member]:visible").count(), 1);
  // Escape clears the search before it closes the spreadsheet.
  await box.press("Escape");
  assert.equal(await box.inputValue(), "");
  assert.equal(await p.locator("#sheet-dialog").evaluate((d) => d.open), true);
  await p.locator("#sheet").click();
  await p.getByRole("button", { name: "Search help" }).click();
  // The help opens under the search, not in the middle of the window.
  const near = await p.evaluate(() => {
    const [a, b] = ["#roster-search", "#search-help"].map((s) => document.querySelector(s).getBoundingClientRect());
    return Math.abs(a.left - b.left) < 20 && b.top >= a.bottom && b.bottom <= innerHeight + 1;
  });
  assert.equal(near, true);
  await p.getByRole("button", { name: "type:water" }).click();
  assert.equal(await box.inputValue(), "type:water");
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.search("level:77").members), ["pidgey"]);
  assert(await p.evaluate(() => window.nuzlocke.v1.get().revision) >= revision);
  await p.locator("#menu-button").click();
  const saved = p.waitForEvent("download");
  await p.getByRole("button", { name: "Download as CSV" }).click();
  const file = await saved;
  assert.match(file.suggestedFilename(), /\.csv$/);
  const text = await readFile(await file.path(), "utf8");
  assert.equal(text, "\ufeff" + (await p.evaluate(() => window.nuzlocke.v1.csv())));
  assert.equal(text.trim().split("\r\n").length, 7);
  assert.deepEqual(errors, []);
});
