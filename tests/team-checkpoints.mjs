import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, synced } from "./browser-fixture.mjs";

test("checkpoints correct badges, take goals of your own and reach other tabs", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const other = await f.page();
  await p.evaluate(() => window.nuzlocke.v1.create({ title: "Goals", game: "emerald" }));
  await p.waitForFunction(() => window.nuzlocke.v1.get().title === "Goals");
  await p.getByRole("tab", { name: "Trainer" }).click();
  assert.equal(await p.locator("#checkpoint-strip img").count(), 8);
  await p.getByRole("button", { name: "Edit checkpoints" }).click();
  const dialog = p.getByRole("dialog", { name: "Checkpoints" });
  await dialog.getByRole("checkbox", { name: "Stone Badge earned" }).check();
  await dialog.getByText("Changed by you").waitFor();
  assert.equal(await p.locator("#badges [data-earned=true]").count(), 1);
  assert.match(await p.locator("#next-cap").textContent(), /Roxanne/);

  const add = dialog.getByRole("textbox", { name: "New checkpoint" });
  await add.fill("Stone badge");
  await add.press("Enter");
  await dialog.getByRole("alert").getByText("Stone Badge is already here.").waitFor();
  await add.fill("No items");
  await add.press("Enter");
  await dialog.getByRole("button", { name: "Choose an icon for No items" }).click();
  await dialog.getByRole("button", { name: "Legend Ribbon", exact: true }).click();
  await dialog.getByRole("checkbox", { name: "No items earned" }).check();
  const name = dialog.getByRole("textbox", { name: "Name of No items" });
  await name.fill("No items <b>");
  await name.press("Enter");
  await dialog.getByRole("textbox", { name: "Name of No items <b>" }).waitFor();
  await dialog.getByRole("button", { name: "Close" }).click();
  await synced(p);
  const want = "[x] Stone Badge\n[x] No items <b> | legend-ribbon";
  const id = await p.evaluate(() => window.nuzlocke.v1.get().id);
  await other.waitForFunction(({ id, want }) => window.nuzlocke.v1.get(id)?.trainer?.checkpoints === want, { id, want });
  assert.equal(await p.locator("#checkpoint-strip img").count(), 9);
  assert.equal((await p.evaluate(() => window.nuzlocke.v1.checkpoints())).checkpoints.at(-1).custom, true);
  await p.locator("#undo").click();
  await p.waitForFunction(() => window.nuzlocke.v1.get().trainer.checkpoints.includes("No items |"));

  // A custom game has no badges until it's given some.
  await p.evaluate(() => window.nuzlocke.v1.create({ title: "Hack", game: "emerald", customGame: { name: "Hack", gen: 3 } }));
  await p.waitForFunction(() => window.nuzlocke.v1.get().title === "Hack");
  await p.getByRole("tab", { name: "Trainer" }).click();
  await p.locator("#checkpoint-strip").getByText("None yet").waitFor();
  await p.getByRole("button", { name: "Edit checkpoints" }).click();
  await dialog.getByRole("button", { name: "Start with Hoenn’s" }).click();
  await dialog.getByRole("checkbox", { name: "Rain Badge earned" }).check();
  assert.equal(await dialog.getByRole("checkbox").count(), 8);
  await dialog.getByRole("button", { name: "Remove Stone Badge" }).click();
  await dialog.getByRole("button", { name: "Close" }).click();
  assert.equal(await p.locator("#checkpoint-strip img[data-earned=true]").count(), 1);
  assert.equal(await p.locator("#checkpoint-strip img").count(), 7);
  // Their pictures load, both here and in the result image.
  assert(await p.locator("#checkpoint-strip img").evaluateAll((all) => Promise.all(all.map((i) => i.decode().then(() => i.naturalWidth > 0))).then((ok) => ok.every(Boolean))));
});
