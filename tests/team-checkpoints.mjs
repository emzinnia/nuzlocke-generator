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

test("your own checkpoints drag between badges, move by keyboard and stay put for other tabs", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const other = await f.page();
  await p.evaluate(() => window.nuzlocke.v1.create({ title: "Order", game: "emerald", trainer: { checkpoints: "[ ] Rival\n[ ] Goal" } }));
  await p.waitForFunction(() => window.nuzlocke.v1.get().title === "Order");
  await p.getByRole("tab", { name: "Trainer" }).click();
  await p.getByRole("button", { name: "Edit checkpoints" }).click();
  const dialog = p.getByRole("dialog", { name: "Checkpoints" });
  const names = () => p.evaluate(() => window.nuzlocke.v1.checkpoints().checkpoints.map((c) => c.name));
  const at = async (name) => (await names()).indexOf(name);
  assert.equal(await dialog.getByRole("button", { name: /^Move / }).count(), 10);
  await dialog.getByRole("button", { name: "Move Rival", exact: true }).hover();
  await p.getByRole("tooltip").getByText("Drag, or use the arrow keys").waitFor();
  assert.equal(await p.locator("[title]").count(), 0);

  const drag = async (name, onto, drop = true) => {
    const grip = dialog.getByRole("button", { name: "Move " + name, exact: true });
    await grip.scrollIntoViewIfNeeded();
    const from = await grip.boundingBox();
    const to = await dialog.getByRole("listitem").filter({ hasText: onto }).boundingBox();
    await p.mouse.move(from.x + 10, from.y + 10);
    await p.mouse.down();
    await p.mouse.move(from.x + 10, to.y + 4, { steps: 8 });
    if (drop) await p.mouse.up();
  };
  await drag("Rival", "Heat Badge");
  assert.equal(await at("Rival"), 3);
  assert.equal(await p.locator("#checkpoint-strip img").nth(3).getAttribute("alt"), "Rival");
  // Escape puts it back and leaves the list open.
  await drag("Rival", "Stone Badge", false);
  assert.equal(await dialog.locator(".dragging").count(), 1);
  await p.keyboard.press("Escape");
  await p.mouse.up();
  assert.equal(await dialog.locator(".dragging, [data-drop]").count(), 0);
  assert.deepEqual([await at("Rival"), await dialog.isVisible()], [3, true]);

  const grip = dialog.getByRole("button", { name: "Move Goal", exact: true });
  await grip.focus();
  await p.keyboard.press("Home");
  await p.keyboard.press("ArrowDown");
  assert.equal(await at("Goal"), 1);
  assert(await grip.evaluate((el) => el === document.activeElement));
  assert.equal(await dialog.getByRole("status").textContent(), "Goal, 2 of 10");
  await dialog.getByRole("button", { name: "Close" }).click();
  await synced(p);
  const want = await names();
  const id = await p.evaluate(() => window.nuzlocke.v1.get().id);
  await other.waitForFunction(({ id, want }) => {
    const run = window.nuzlocke.v1.get(id);
    return run?.trainer?.checkpoints.split("\n").map((l) => l.slice(4)).join() === want.join();
  }, { id, want });
  await p.locator("#undo").click();
  await p.waitForFunction(() => window.nuzlocke.v1.checkpoints().checkpoints[0].name === "Goal");
});

test("a checkpoint takes an uploaded image, which reaches other tabs and comes back with undo", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const other = await f.page();
  await p.evaluate(() => window.nuzlocke.v1.create({ title: "Art", game: "emerald", trainer: { checkpoints: "[x] Rival" } }));
  await p.waitForFunction(() => window.nuzlocke.v1.get().title === "Art");
  await p.getByRole("tab", { name: "Trainer" }).click();
  await p.getByRole("button", { name: "Edit checkpoints" }).click();
  const dialog = p.getByRole("dialog", { name: "Checkpoints" });
  const pick = dialog.getByRole("button", { name: "Choose an icon for Rival" });
  await pick.click();
  for (const name of ["Your images", "Ribbons", "Badges", "Z-Crystals"]) await dialog.getByRole("group", { name }).waitFor();
  const file = dialog.locator("input[type=file]");
  await file.setInputFiles({ name: "notes.png", mimeType: "image/png", buffer: Buffer.from("not an image") });
  await dialog.getByRole("alert").getByText("couldn’t be read").waitFor();
  // A 350-pixel photo shrinks to fit.
  await file.setInputFiles(new URL("../src/img/pidgey.jpg", import.meta.url).pathname);
  await p.waitForFunction(() => window.nuzlocke.v1.get().trainer.pictures);
  const src = await p.evaluate(() => window.nuzlocke.v1.get().trainer.pictures.split(" | ")[1]);
  await pick.locator(`img[src="${src}"]`).waitFor();
  const size = await pick.locator("img").evaluate((i) => i.decode().then(() => [i.naturalWidth, i.naturalHeight]));
  assert.deepEqual(size, [96, 96]);
  const run = await p.evaluate(() => window.nuzlocke.v1.get());
  assert.equal(run.trainer.checkpoints, "[x] Rival | own/pidgey");
  await other.waitForFunction(({ id, trainer }) => window.nuzlocke.v1.get(id)?.trainer?.pictures === trainer.pictures, run);

  // The same image again isn't stored twice.
  await pick.click();
  await file.setInputFiles(new URL("../src/img/pidgey.jpg", import.meta.url).pathname);
  await file.waitFor({ state: "detached" });
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.get().trainer.pictures.split("\n").length), 1);
  await pick.click();
  await dialog.getByRole("button", { name: "Delete image Pidgey" }).click();
  await pick.locator(`img:not([src="${src}"])`).waitFor();
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.get().trainer.pictures), undefined);
  await dialog.getByRole("button", { name: "Close" }).click();
  await p.locator("#undo").click();
  await p.locator(`#checkpoint-strip img[alt^=Rival][src="${src}"]`).waitFor();
});
