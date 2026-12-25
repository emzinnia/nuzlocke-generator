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
