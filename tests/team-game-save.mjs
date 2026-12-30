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
  await p.evaluate(() => window.nuzlocke.v1.resultView("timeline"));
  const history = p.locator("#result-history");
  await history.getByText("Boulder Badge", { exact: true }).waitFor();
  assert.equal(await history.locator(".battle.win").count(), 8);
  assert.equal(await history.locator(".battle.win .comment").count(), 0);
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.journal().entries.filter((e) => e.note === "Badge from your game save").length), 8);
  await p.evaluate(() => window.nuzlocke.v1.resultView("team"));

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

test("game saves remember PC destinations after import and update, with one-time overrides", async (t) => {
  const p = await (await fixture(t)).page();
  const dialog = p.locator("#game-save");
  const first = dialog.getByLabel("Box 1 goes to");
  const third = dialog.getByLabel("Box 3 goes to");
  const every = dialog.getByLabel("Put every box in");
  const remember = dialog.getByRole("checkbox", { name: "Remember box choices for Noky" });
  const open = async (name = "newer.sav") => {
    await p.locator("#save-file").setInputFiles(save("ruby", name));
    await dialog.waitFor();
  };
  const submit = async (name) => {
    await dialog.getByRole("button", { name, exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    await synced(p);
  };
  const values = async () => [await first.inputValue(), await third.inputValue()];
  await open("ruby.sav");
  assert.ok(await remember.isChecked());
  await third.selectOption("Dead");
  await submit("Import");
  await p.reload();
  await synced(p);
  await open();
  assert.deepEqual(await values(), ["Boxed", "Dead"]);
  await dialog.getByText("already matches the save").waitFor();
  await every.selectOption("skip");
  await submit("Cancel");
  await open();
  assert.deepEqual(await values(), ["Boxed", "Dead"]);
  await first.selectOption("own");
  await submit("Update");
  await open();
  assert.deepEqual(await values(), ["own", "Dead"]);

  // A one-off import leaves the remembered layout alone.
  await dialog.getByRole("radio", { name: "A new run" }).check();
  await every.selectOption("skip");
  await remember.uncheck();
  await submit("Import");
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.get().members.length), 6);
  await open();
  assert.deepEqual(await values(), ["own", "Dead"]);
  assert.ok(await remember.isChecked());
  await submit("Update");
  const before = await p.evaluate(() => window.nuzlocke.v1.get());
  const dead = before.boxes.find((b) => b.name === "Dead").id;
  assert.equal(before.members.filter((m) => m.box === dead).length, 3);

  // Reset defaults without moving existing Pokémon or making a new journal entry.
  await open();
  await every.selectOption("Boxed");
  await submit("Save box choices");
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.get()), before);
  await open();
  assert.deepEqual(await values(), ["Boxed", "Boxed"]);
  assert.ok(await dialog.getByRole("button", { name: "Update", exact: true }).isDisabled());
});

test("local game save defaults follow the trainer and game, and explicit API conversions stay independent", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const bytes = [...save("red").buffer];
  const boxes = (page, options = {}, data = bytes) => page.evaluate(([file, options]) =>
    window.nuzlocke.v1.gameSaveBoxes(Uint8Array.from(file), options), [data, options]);
  const original = await boxes(p);
  const changed = { ...original, 1: "Dead", 3: "Champs", 7: "own", 9: "skip" };
  assert.deepEqual(await boxes(p, { boxes: changed }), changed);
  assert.deepEqual(await boxes(await f.page()), original);
  assert.deepEqual(await boxes(p, { game: "blue" }), original);
  assert.deepEqual(await p.evaluate((file) => {
    const other = Uint8Array.from(file);
    other[0x2605] ^= 1; // A different trainer ID, with the same name.
    return window.nuzlocke.v1.gameSaveBoxes(other, { game: "red" });
  }, bytes), original);
  await assert.rejects(boxes(p, { boxes: { 1: "Boxed", 32: "skip" } }), /box in this save/);
  await assert.rejects(boxes(p, { boxes: { 2: "unknown" } }), /Send each box/);
  // PC 2 is temporarily empty. Changing another destination must leave it intact.
  const fewer = bytes.slice();
  fewer[0x4462] = 0;
  await boxes(p, { boxes: { 2: "own" } });
  const partial = await boxes(p, { boxes: { 9: "Boxed" } }, fewer);
  assert.equal(partial[2], undefined);
  assert.equal(partial[9], "Boxed");
  assert.deepEqual(await boxes(p), { ...changed, 2: "own", 9: "Boxed" });
  await boxes(p, { boxes: { 2: "Boxed", 9: "skip" } });
  await p.context().setOffline(true);
  assert.deepEqual(await boxes(p), changed);
  assert.equal(await p.evaluate(async (file) => (await window.nuzlocke.v1.readGameSave(Uint8Array.from(file))).boxed, bytes), 161);
  await p.locator("#save-file").setInputFiles(save("red", "later.srm"));
  const dialog = p.locator("#game-save");
  await dialog.waitFor();
  const first = dialog.getByLabel("Box 1 goes to");
  assert.equal(await first.inputValue(), "Dead");
  await dialog.getByLabel("Box 2 goes to").selectOption("own");
  await dialog.getByRole("combobox", { name: "Game", exact: true }).selectOption("blue");
  await dialog.getByText("161 in boxes").waitFor();
  assert.equal(await first.inputValue(), "Boxed");
  assert.equal(await dialog.getByLabel("Box 2 goes to").inputValue(), "own");
});

test("broken or unavailable box preferences never prevent a game import", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate((bytes) => window.nuzlocke.v1.gameSaveBoxes(Uint8Array.from(bytes), { boxes: { 1: "Dead" } }), [...save("ruby").buffer]);
  await p.evaluate(() => {
    const key = Object.keys(localStorage).find((key) => key.startsWith("nuzlocke-game-boxes-"));
    localStorage.setItem(key, "{broken");
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new DOMException("Full", "QuotaExceededError");
      write.call(this, name, value);
    };
  });
  await p.setViewportSize({ width: 320, height: 568 });
  await p.locator("#save-file").setInputFiles(save("ruby"));
  const dialog = p.locator("#game-save");
  const first = dialog.getByLabel("Box 1 goes to");
  assert.equal(await first.inputValue(), "Boxed");
  await first.selectOption("own");
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await p.getByText("Could not remember box choices in this browser.").waitFor();
  await synced(p);
  assert.ok(await p.evaluate(() => window.nuzlocke.v1.get().boxes.some((b) => b.name === "Box 1")));
});

test("a newer save updates the open run, as one step to undo", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const input = p.locator("#save-file");
  const dialog = p.getByRole("dialog", { name: "Import a game save" });
  await input.setInputFiles(save("ruby"));
  // Nothing open here is from Ruby, so it can only be a new run.
  await dialog.getByText("Noky · 6 in party").waitFor();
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
