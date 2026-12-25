import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fixture, synced } from "./browser-fixture.mjs";

const save = (name, as = name + ".sav") => ({
  name: as,
  mimeType: "application/octet-stream",
  buffer: gunzipSync(readFileSync(new URL(`./game-saves/${name}.sav.gz`, import.meta.url))),
});

test("a save from the game becomes a run, with each PC box where it's sent", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const input = p.locator("#save-file");
  await input.setInputFiles(save("red"));
  const dialog = p.getByRole("dialog", { name: "Import a game save" });
  await dialog.getByText("RoC · 6 in party · 161 in boxes").waitFor();
  assert.equal(await dialog.getByRole("combobox", { name: "Game", exact: true }).inputValue(), "red");
  assert.equal(await dialog.getByLabel("Folder").isVisible(), false);
  // Red and Blue save alike, so the game can be changed without losing the boxes chosen.
  await dialog.getByLabel("Put every box in").selectOption("Leave out");
  await dialog.getByText("0 in boxes").waitFor();
  await dialog.getByLabel("Box 1 goes to").selectOption("Dead");
  await dialog.getByRole("combobox", { name: "Game", exact: true }).selectOption("Blue");
  await dialog.getByText("6 in party · 20 in boxes").waitFor();
  assert.equal(await dialog.getByLabel("Box 1 goes to").inputValue(), "Dead");
  // A game with another kind of save says so, and nothing can be imported.
  await dialog.getByRole("combobox", { name: "Game", exact: true }).selectOption("Emerald");
  await dialog.getByRole("alert").getByText("isn’t the right size for Emerald").waitFor();
  assert.equal(await dialog.getByRole("button", { name: "Import", exact: true }).isDisabled(), true);
  await dialog.getByRole("combobox", { name: "Game", exact: true }).selectOption("Blue");
  await dialog.getByLabel("Box 1 goes to").selectOption("Dead");
  await dialog.getByLabel("Title").fill("Cartridge");
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await p.waitForFunction(() => window.nuzlocke.v1.get().title === "Cartridge");
  await synced(p);
  await p.reload();
  await synced(p);
  const run = await p.evaluate(() => window.nuzlocke.v1.get());
  assert.equal(run.game, "blue");
  assert.equal(run.trainer.id, "03308");
  const dead = run.boxes.find((b) => b.name === "Dead").id;
  assert.equal(run.members.filter((m) => m.box === dead).length, 20);

  // An unreadable save still lets someone pick the game.
  await input.setInputFiles({ ...save("red"), buffer: Buffer.alloc(0x8000, 7) });
  await dialog.getByRole("alert").getByText("choose it").waitFor();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await dialog.waitFor({ state: "hidden" });

  await p.context().setOffline(true);
  const api = await p.evaluate(async (bytes) => {
    const found = await window.nuzlocke.v1.readGameSave(Uint8Array.from(bytes), { boxes: { 1: "own" } });
    const { run } = window.nuzlocke.v1.importRun(found.file, "From the API");
    return { game: run.game, boxes: run.boxes.map((b) => b.name) };
  }, [...save("ruby").buffer]);
  assert.deepEqual(api, { game: "ruby", boxes: ["Boxed", "Dead", "Box 1"] });
});

test("a newer save updates the open run, as one step to undo", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const input = p.locator("#save-file");
  const dialog = p.getByRole("dialog", { name: "Import a game save" });
  await input.setInputFiles(save("ruby"));
  // Nothing open here is from Ruby, so it can only be a new run.
  await dialog.getByText("Noky").waitFor();
  assert.equal(await dialog.getByRole("radio").first().isVisible(), false);
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await p.waitForFunction(() => window.nuzlocke.v1.get().game === "ruby");
  await synced(p);
  const other = await f.page();

  // The same trainer's save updates by default, and this one has nothing new.
  await input.setInputFiles(save("ruby"));
  await dialog.getByRole("radio", { name: "Changes to Pokémon Ruby" }).waitFor();
  assert.equal(await dialog.getByRole("radio", { name: "Changes to Pokémon Ruby" }).isChecked(), true);
  await dialog.getByText("already matches the save").waitFor();
  assert.equal(await dialog.getByRole("button", { name: "Update", exact: true }).isDisabled(), true);
  await dialog.getByRole("button", { name: "Cancel" }).click();

  const before = await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    const [a, b, c] = api.get().members;
    api.command({ action: "set", member: a.id, field: "level", value: 12 });
    api.command({ action: "set", member: b.id, field: "name", value: "Mine" });
    api.command({ action: "remove", member: c.id });
    return { ids: [a.id, b.id], gone: c.name, count: api.get().members.length };
  });
  await synced(p);
  await input.setInputFiles(save("ruby"));
  await dialog.getByText("Lv. 12 → 60").waitFor();
  await dialog.getByText("New: " + before.gone).waitFor();
  await dialog.getByRole("button", { name: "Update", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await synced(p);
  const read = (page) => page.evaluate((ids) => {
    const { members } = window.nuzlocke.v1.get();
    return [members.length, members.find((m) => m.id === ids[0]).level, members.find((m) => m.id === ids[1]).name];
  }, before.ids);
  assert.deepEqual(await read(p), [before.count + 1, 60, "Mine"]);
  await p.locator("#undo").click();
  await synced(p);
  assert.deepEqual(await read(p), [before.count, 12, "Mine"]);
  await p.locator("#redo").click();
  await synced(p);
  await p.reload();
  await synced(p);
  assert.deepEqual(await read(p), [before.count + 1, 60, "Mine"]);
  // Someone else on the server has it too.
  const id = await p.evaluate(() => window.nuzlocke.v1.get().id);
  await other.waitForFunction(({ id, ids }) => window.nuzlocke.v1.get(id).members.find((m) => m.id === ids[0]).level === 60, { id, ids: before.ids });

  await input.setInputFiles(save("ruby"));
  await dialog.getByRole("radio", { name: "A new run" }).check();
  await dialog.getByLabel("Title").fill("Second");
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await p.waitForFunction(() => window.nuzlocke.v1.get().title === "Second");
});
