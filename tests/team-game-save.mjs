import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fixture, synced } from "./browser-fixture.mjs";
import { odysseyFixture, redFixture, seal, sectorAt } from "./cfru-fixture.mjs";
import { platinumFixture } from "./platinum-fixture.mjs";
import { gameFile, unovaSave } from "./gym-save.mjs";

const save = (name, as = name + ".sav") => ({
  name: as,
  mimeType: "application/octet-stream",
  buffer: gameFile(name),
});

test("an open Black run can import a save after its old scripts disappear", async (t) => {
  // A tab can outlive both the deployment and the service worker's previous cache.
  const p = await (await fixture(t, { serviceWorkers: "block" })).page();
  const id = await p.evaluate(() => window.nuzlocke.v1.create({
    game: "black", guided: true, trainer: { name: "RoC", id: "03613" }, starter: "Oshawott",
  }).run.id);
  await synced(p);
  const missing = [];
  await p.route("**/assets/*.js", (route) => {
    missing.push(new URL(route.request().url()).pathname);
    return route.fulfill({ status: 404, body: "File no longer available" });
  });

  const input = p.locator("#save-file");
  const file = save("black", "pokeblack.us.sav");
  await input.setInputFiles(file);
  await p.locator("#file-error[open], #game-save[open]").waitFor();
  assert.deepEqual(missing, []);
  const dialog = p.locator("#game-save");
  assert.ok(await dialog.getByRole("radio", { name: /Changes to/ }).isChecked());
  await dialog.getByLabel("Put every box in").selectOption("skip");
  await dialog.getByText("6 in party · 0 in boxes").waitFor();
  await dialog.getByRole("button", { name: "Update", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await synced(p);
  const team = () => p.evaluate(() => {
    const run = window.nuzlocke.v1.get();
    return [run.id, run.members.filter(m => m.slot).length];
  });
  assert.deepEqual(await team(), [id, 6]);
  await p.locator("#undo").click();
  await synced(p);
  assert.deepEqual(await team(), [id, 1]);

  const counts = await p.evaluate(async data => {
    const api = window.nuzlocke.v1;
    const bytes = Uint8Array.from(data);
    const boxes = await api.gameSaveBoxes(bytes);
    const update = await api.readSaveUpdate(bytes, { boxes });
    const review = await api.tracking.readSave(bytes, { boxes });
    return [update.command.added.length, review.command.added.length];
  }, [...file.buffer]);
  // The starter matches the saved Samurott, leaving five new party members.
  assert.deepEqual(counts, [5, 5]);
  assert.deepEqual(missing, []);
});

test("the Gym save preview and timeline show Brycen’s party on import, offline update and reload", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const dialog = p.locator("#game-save");
  const open = async (buffer) => {
    await p.locator("#save-file").setInputFiles({ name: "black.sav", mimeType: "application/octet-stream", buffer });
    await dialog.getByLabel("Put every box in").selectOption("skip");
    await dialog.getByText("6 in party · 0 in boxes").waitFor();
  };
  const submit = async (name) => {
    await dialog.getByRole("button", { name, exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
  };
  const note = dialog.getByText("The timeline will show this party against Brycen.");
  const gym = unovaSave();
  await open(gym);
  assert.equal(await note.count(), 1);
  await submit("Cancel");
  await open(unovaSave({ map: 113 }));
  assert.equal(await note.count(), 0);
  await submit("Import");
  await synced(p);
  await p.waitForFunction(() => window.nuzlocke.v1.get().game === "black");
  const id = await p.evaluate(() => window.nuzlocke.v1.get().id);
  const other = await f.page();
  const before = await p.evaluate(() => window.nuzlocke.v1.journal().entries.find((e) => e.step === "Brycen"));
  assert.ok(before && !before.team);
  const preview = await p.evaluate(async (data) => {
    const api = window.nuzlocke.v1;
    const bytes = Uint8Array.from(data);
    const boxes = await api.gameSaveBoxes(bytes);
    const update = await api.readSaveUpdate(bytes, { boxes });
    const tracked = await api.tracking.readSave(bytes, { boxes });
    return [update.command.teams[0], tracked.command.teams[0]];
  }, [...gym]);
  assert.equal(preview[0].win, before.id);
  assert.deepEqual(preview[1], preview[0]);
  await p.setViewportSize({ width: 375, height: 720 });
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await open(gym);
  await note.waitFor();
  await submit("Update");
  await p.getByText("Offline · saved here").waitFor();
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.journal().entries.find((e) => e.step === "Brycen").team), preview[0].team);
  await p.context().setOffline(false);
  await synced(p);
  await other.waitForFunction((id) => window.nuzlocke.v1.get(id).journal.some((e) => e.step === "Brycen" && e.team?.length === 6), id);
  await p.reload();
  await synced(p);
  await p.evaluate(() => window.nuzlocke.v1.resultView("timeline"));
  const history = p.locator("#result-history");
  const images = history.locator(".battle").filter({ hasText: "Brycen" }).locator(".winners img");
  await images.nth(5).waitFor();
  assert.equal(await history.locator(".winners").count(), 1);
  const party = await p.evaluate(() => window.nuzlocke.v1.get().members);
  assert.deepEqual(await images.evaluateAll((list) => list.map((img) => img.alt)), party.map((m) => m.name + " · " + m.species));
  assert.deepEqual(preview[0].team.map((m) => m.member), party.map((m) => m.id));
  assert.ok(await history.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await open(gym);
  await dialog.getByText("already matches the save").waitFor();
  assert.equal(await note.count(), 0);
  await submit("Cancel");
});

test("hidden stats default on, survive a hidden import and can be revealed without editing the run", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const dialog = p.locator("#game-save");
  const choice = dialog.getByRole("checkbox", { name: "Show hidden stats", exact: true });
  const open = async () => {
    await p.locator("#save-file").setInputFiles(save("ruby"));
    await dialog.waitFor();
  };
  const submit = async (name) => {
    await dialog.getByRole("button", { name, exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    await synced(p);
  };
  const pref = () => p.evaluate(() => window.nuzlocke.v1.showHiddenStats());
  const snapshot = () => p.evaluate(() => window.nuzlocke.v1.get());
  const field = (key) => p.locator(`#profile [name="${key}"]`);
  await open();
  assert.ok(await choice.isChecked());
  await choice.uncheck();
  await dialog.getByRole("combobox", { name: "Game", exact: true }).selectOption("Sapphire");
  assert.equal(await choice.isChecked(), false);
  await submit("Cancel");
  assert.equal(await pref(), true);

  await open();
  await choice.uncheck();
  await submit("Import");
  await p.reload();
  await synced(p);
  await p.getByRole("tab", { name: "Stats", exact: true }).click();
  assert.equal(await pref(), false);
  assert.equal(await field("HP Stat").inputValue(), "209");
  for (const key of ["HP IV", "Spe EV", "friendship"]) {
    assert.ok(await field(key).isHidden());
    assert.equal(await field(key).inputValue(), "");
  }
  const run = await snapshot();
  const d = run.members[0].details;
  assert.deepEqual([d["HP IV"], d["HP EV"], d.friendship], ["30", "49", "132"]);

  // Matching still sees the IVs. A display change alone never writes to the run.
  await open();
  assert.equal(await choice.isChecked(), false);
  await dialog.getByText("This run already matches the save.").waitFor();
  assert.ok(await dialog.getByRole("button", { name: "Update" }).isDisabled());
  const tab = await p.context().newPage();
  await tab.goto(p.url());
  await synced(tab);
  await tab.evaluate(() => window.nuzlocke.v1.showHiddenStats(true));
  await p.waitForFunction(() => document.querySelector("#game-save-stats-option input").checked);
  assert.ok(await dialog.getByRole("button", { name: "Update" }).isDisabled());
  await tab.close();
  await p.evaluate(() => window.nuzlocke.v1.showHiddenStats(false));
  assert.equal(await choice.isChecked(), false);
  await choice.check();
  await submit("Save preferences");
  assert.equal(await field("HP IV").inputValue(), "30");
  assert.equal(await field("HP EV").inputValue(), "49");
  assert.equal(await field("friendship").inputValue(), "132");
  assert.deepEqual(await snapshot(), run);

  await p.locator("#menu-button").click();
  await p.locator("#open-settings").click();
  const settings = p.locator("#settings");
  await settings.getByLabel("Show hidden stats").uncheck();
  await settings.getByRole("button", { name: "Save" }).click();
  assert.ok(await field("HP IV").isHidden());
  const other = await f.page();
  await other.evaluate((id) => window.nuzlocke.v1.open(id), run.id);
  await other.getByRole("tab", { name: "Stats", exact: true }).click();
  assert.equal(await other.getByLabel("HP IV", { exact: true }).inputValue(), "30");

  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  assert.equal(await p.evaluate(() => {
    try { window.nuzlocke.v1.showHiddenStats("false"); } catch (error) { return error.status; }
  }), 422);
  assert.equal(await pref(), false);
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.showHiddenStats(true)), true);
  assert.ok(await field("HP IV").isVisible());
  assert.deepEqual(await snapshot(), run);
});

test("hidden stat values stay out of bulk editing, analysis, image fields and the v1 text preview", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => window.nuzlocke.v1.showHiddenStats(false));
  await p.locator("#save-file").setInputFiles(save("ruby"));
  await p.locator("#game-save").getByRole("button", { name: "Import", exact: true }).click();
  await synced(p);
  await p.locator("#bulk-edit").click();
  const fields = await p.locator("#bulk-field option").evaluateAll((options) => options.map((o) => o.value));
  assert.ok(fields.includes("HP Stat"));
  assert.ok(!fields.some((k) => k === "friendship" || / (IV|EV)$/.test(k)));
  await p.keyboard.press("Escape");
  await p.locator("#analysis").click();
  const analysis = p.locator("#match-analysis");
  await analysis.locator(".stat-table").first().waitFor();
  assert.equal(await analysis.getByLabel("HP IV", { exact: true }).filter({ visible: true }).count(), 0);
  const hp = analysis.getByLabel("Your HP stat");
  assert.equal(await hp.inputValue(), "209");
  await p.keyboard.press("Escape");

  // A clipboard failure must not paste the hidden numbers into the editor.
  await p.locator("#add-pokemon").click();
  await p.locator("#open-showdown").click();
  await p.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(Error("denied")); });
  await p.locator("#copy-showdown").click();
  await p.locator("#showdown [role=alert]").waitFor();
  assert.equal(await p.locator("#showdown textarea").inputValue(), "");
  assert.match(await p.evaluate(() => window.nuzlocke.v1.writeTeam()), /IVs: 30 HP/);
  await p.keyboard.press("Escape");

  await p.locator("#menu-button").click();
  await p.locator("#export-v1").click();
  const out = p.locator("#v1-text");
  await out.getByText(/Copies and downloads still include hidden stats/).waitFor();
  assert.equal(await out.locator("textarea").inputValue(), "");
  const [download] = await Promise.all([p.waitForEvent("download"), out.getByText("Download nuzlocke.json").click()]);
  const saved = JSON.parse(readFileSync(await download.path(), "utf8"));
  assert.equal(saved.pokemon[0].extraData.ivs.hp, 30);

  // Compare the rendered PNGs, including a custom line that names the raw fields.
  const images = await p.evaluate(async () => {
    const api = window.nuzlocke.v1;
    const render = async (include) => new Uint8Array(await (await api.png({
      ...api.themes().current,
      fields: ["nickname", "level", "Stat", ...(include ? ["IV", "EV", "friendship"] : [])],
      detail: include ? "{HP IV}{friendship}" : "",
    })).arrayBuffer());
    const plain = await render(false);
    const same = (bytes) => plain.length === bytes.length && plain.every((byte, i) => byte === bytes[i]);
    const hidden = same(await render(true));
    api.showHiddenStats(true);
    return [hidden, same(await render(true))];
  });
  assert.deepEqual(images, [true, false]);
});

test("Game Boy imports label DVs and stat experience, and backups share the same local choice", async (t) => {
  const p = await (await fixture(t)).page();
  const input = p.locator("#save-file");
  const dialog = p.locator("#game-save");
  await input.setInputFiles(save("yellow"));
  await dialog.getByText(/DVs and stat experience/).waitFor();
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await synced(p);
  await p.getByRole("tab", { name: "Stats", exact: true }).click();
  assert.equal(await p.getByLabel("HP DV", { exact: true }).inputValue(), "0");
  assert.equal(await p.getByLabel("HP Stat exp.", { exact: true }).inputValue(), "475");
  const bytes = await p.evaluate(() => [...window.nuzlocke.v1.exportRun()]);
  await input.setInputFiles({ name: "yellow.nuz", mimeType: "application/octet-stream", buffer: Buffer.from(bytes) });
  const portable = p.getByRole("dialog", { name: "Import Nuzlocke" });
  await portable.getByLabel("Show hidden stats").uncheck();
  await portable.getByRole("button", { name: "Import" }).click();
  await synced(p);
  assert.ok(await p.getByLabel("HP DV", { exact: true }).isHidden());
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.get().members[0].details["HP EV"]), "475");

  const text = await p.evaluate(async () => (await window.nuzlocke.v1.writeV1()).text);
  await input.setInputFiles({ name: "nuzlocke.json", mimeType: "application/json", buffer: Buffer.from(text) });
  const v1 = p.locator("#v1-import");
  const stats = v1.getByLabel("Show hidden stats");
  assert.equal(await stats.isChecked(), false);
  await stats.check();
  await v1.getByRole("button", { name: "Import 1 run" }).click();
  await synced(p);
  assert.equal(await p.getByLabel("HP DV", { exact: true }).inputValue(), "0");
  assert.equal(await p.getByLabel("HP Stat exp.", { exact: true }).inputValue(), "475");
});

test("a save from the game becomes a run, with each PC box where it's sent", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const input = p.locator("#save-file");
  await input.setInputFiles(save("red"));
  const dialog = p.getByRole("dialog", { name: "Import a game save" });
  await dialog.getByText("6 in party · 161 in boxes").waitFor();
  assert.match(await dialog.locator(".save-trainer").innerText(), /RoC/);
  assert.equal(await dialog.locator(".save-badges img:not(.unearned)").count(), 8);
  assert.deepEqual(await dialog.locator(".save-slot strong").allTextContents(), ["Charizard", "Nidoking", "Pikachu", "Sandslash", "Blastoise", "Venusaur"]);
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
  assert.equal(await dialog.locator(".save-preview, .save-box-row").count(), 0);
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

test("a full PC stays browsable on mobile even when boxes are left out", async (t) => {
  const p = await (await fixture(t)).page();
  await p.setViewportSize({ width: 320, height: 568 });
  const file = save("black");
  const before = await p.evaluate(() => window.nuzlocke.v1.list());
  await p.locator("#save-file").setInputFiles(file);
  const dialog = p.locator("#game-save");
  await dialog.getByText("6 in party · 659 in boxes").waitFor();
  const preview = await p.evaluate(async (data) => {
    const api = window.nuzlocke.v1;
    const { file, boxes, preview } = await api.readGameSave(Uint8Array.from(data));
    return { boxes, preview, portable: api.previewRun(file) };
  }, [...file.buffer]);
  assert.deepEqual(preview.portable, preview.preview);
  assert.equal(await dialog.locator(".save-box-row").count(), 24);
  assert.deepEqual(await dialog.locator(".save-slot strong").allTextContents(), preview.preview.party.map((m) => m.name));
  await dialog.getByLabel("Put every box in").selectOption("skip");
  await dialog.getByText("6 in party · 0 in boxes").waitFor();
  const box = dialog.locator(".save-box").first();
  assert.equal(await box.locator(".save-more").innerText(), "+24");
  await box.locator("summary").press("Enter");
  await box.locator(".save-occupant").last().waitFor();
  assert.deepEqual(await box.locator(".save-occupant strong").allTextContents(), preview.boxes[0].members.map((m) => m.name));
  await p.waitForFunction(() => [...document.querySelectorAll("#game-save img")].every((img) => img.complete && img.naturalWidth > 0));
  assert.ok(await dialog.evaluate((d) => [d, ...d.querySelectorAll("ul, ol, .save-options")].every((el) => el.scrollWidth <= el.clientWidth)));
  const last = dialog.locator(".save-box").last();
  await last.locator("summary").click();
  await last.locator(".save-occupant").first().waitFor();
  assert.equal(await last.locator(".save-occupant").count(), 5);
  assert.ok(await last.locator(".save-occupant").first().evaluate((el) => {
    const box = el.closest("#game-save-boxes").getBoundingClientRect();
    return el.getBoundingClientRect().bottom <= box.bottom;
  }));
  assert.equal(await dialog.getByLabel("Box 24 goes to").inputValue(), "skip");
  await dialog.getByLabel("Box 24 goes to").selectOption("Dead");
  await dialog.getByText("6 in party · 5 in boxes").waitFor();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.list()), before);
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
  // A long list of additions has a compact preview and still allows inspecting every row.
  const changes = dialog.locator("#game-save-notes");
  assert.equal(await changes.locator(".save-new").count(), 6);
  await changes.getByText("21 more new Pokémon").click();
  await changes.locator(".save-new").nth(26).waitFor();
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
  await dialog.getByText("6 in party · 27 in boxes").waitFor();
  assert.match(await dialog.locator(".save-trainer").innerText(), /Noky/);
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
    api.command({ action: "set", member: a.id, field: "HP EV", value: "0" });
    api.command({ action: "set", member: a.id, field: "move1", value: "Splash" });
    api.command({ action: "set", member: b.id, field: "name", value: "Mine" });
    api.command({ action: "remove", member: c.id });
    return { ids: [a.id, b.id], gone: c.name, count: api.get().members.length };
  });
  await synced(p);
  await input.setInputFiles(save("ruby"));
  await dialog.getByText("Lv. 12 → 60").waitFor();
  await dialog.locator(".save-new").getByText(before.gone, { exact: true }).waitFor();
  assert.equal(await dialog.locator(".save-moves").innerText(), "Splash → Recover");
  const moves = await p.evaluate(async (data) => {
    const result = await window.nuzlocke.v1.readSaveUpdate(Uint8Array.from(data));
    return result.changed.find((c) => c.moves)?.moves;
  }, [...save("ruby").buffer]);
  assert.deepEqual(moves, { learned: ["Recover"], forgotten: ["Splash"] });
  await p.setViewportSize({ width: 375, height: 720 });
  await dialog.getByRole("button", { name: "Review", exact: true }).click();
  const back = dialog.getByRole("button", { name: "Back", exact: true });
  await back.waitFor();
  assert.ok(await dialog.locator(".save-moves").evaluate((el) => {
    const bounds = el.getBoundingClientRect();
    return bounds.top > 0 && bounds.bottom < document.querySelector("#game-save .form-actions").getBoundingClientRect().top;
  }));
  await back.click();
  assert.equal(await dialog.evaluate((d) => d.scrollTop), 0);
  await p.setViewportSize({ width: 1280, height: 900 });
  await dialog.getByLabel("Show hidden stats").uncheck();
  await dialog.getByRole("button", { name: "Update", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await synced(p);
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.showHiddenStats()), false);
  const read = (page) => page.evaluate((ids) => {
    const { members } = window.nuzlocke.v1.get();
    const first = members.find((m) => m.id === ids[0]);
    return [members.length, first.level, first.details["HP EV"], members.find((m) => m.id === ids[1]).name];
  }, before.ids);
  assert.deepEqual(await read(p), [before.count + 1, 60, "49", "Mine"]);
  await p.locator("#undo").click();
  await synced(p);
  assert.deepEqual(await read(p), [before.count, 12, "0", "Mine"]);
  await p.locator("#redo").click();
  await synced(p);
  await p.reload();
  await synced(p);
  assert.deepEqual(await read(p), [before.count + 1, 60, "49", "Mine"]);
  // Someone else on the server has it too.
  const id = await p.evaluate(() => window.nuzlocke.v1.get().id);
  await other.waitForFunction(({ id, ids }) => window.nuzlocke.v1.get(id).members.find((m) => m.id === ids[0]).level === 60, { id, ids: before.ids });

  await input.setInputFiles(save("ruby"));
  await dialog.getByRole("radio", { name: "A new run" }).check();
  await dialog.getByLabel("Title").fill("Second");
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await p.waitForFunction(() => window.nuzlocke.v1.get().title === "Second");
});

test("Renegade Platinum prompts for an edition and imports it consistently offline", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  await p.setViewportSize({ width: 375, height: 800 });
  const dialog = p.locator("#game-save");
  // Let the service worker finish installing before taking this tab offline.
  await p.waitForFunction(() => !!navigator.serviceWorker.controller, undefined, { timeout: 20000 });
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await p.locator("#save-file").setInputFiles({
    name: "Renegade Platinum Classic.sav", mimeType: "application/octet-stream", buffer: Buffer.from(platinumFixture()),
  });
  const select = dialog.locator("#game-save-game");
  await dialog.waitFor();
  assert.equal(await select.inputValue(), "platinum");
  assert.match(await dialog.locator("#game-save-edition").innerText(), /Choose the edition/);
  assert.ok(await dialog.getByText("Renegade Platinum Complete", { exact: true }).count());
  const stats = dialog.getByLabel("Show hidden stats");
  await stats.uncheck();
  await select.selectOption("renegade-platinum-classic");
  await dialog.getByText("4 in party · 2 in boxes").waitFor();
  assert.equal(await stats.isChecked(), false);
  assert.ok(await select.evaluate((el) => el.offsetWidth > 260));
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await p.waitForFunction(() => window.nuzlocke.v1.get().game === "renegade-platinum-classic");
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.showHiddenStats()), false);
  const result = await p.evaluate(async (b64) => {
    const api = window.nuzlocke.v1;
    const bytes = Uint8Array.from(atob(b64), (value) => value.charCodeAt(0));
    const { game, preview } = await api.readGameSave(bytes, { game: api.get().game });
    const update = await api.readSaveUpdate(bytes);
    const review = await api.tracking.readSave(bytes);
    return [game, preview.party.length, !!update.command, review.hasChanges, api.get().members.length];
  }, Buffer.from(platinumFixture()).toString("base64"));
  assert.deepEqual(result, ["renegade-platinum-classic", 4, false, false, 6]);
  await p.context().setOffline(false);
  await synced(p);
  await p.reload();
  await synced(p);
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.get().game), result[0]);
});

test("Radical Red asks for the mode, previews all box groups offline and blocks updating from a backup", async t => {
  const p = await (await fixture(t)).page();
  await p.setViewportSize({ width: 375, height: 800 });
  const dialog = p.locator("#game-save");
  const game = "radical-red-hardcore";
  const choose = async b => {
    await p.locator("#save-file").setInputFiles({
      name: "Radical Red Normal.sav", mimeType: "application/octet-stream", buffer: Buffer.from(b),
    });
    await dialog.waitFor();
    assert.match(await dialog.locator("#game-save-edition").innerText(), /Choose the hack/);
    assert.ok(await dialog.getByRole("button", { name: "Import", exact: true }).isDisabled());
    await dialog.locator("#game-save-game").selectOption(game);
  };
  await p.waitForFunction(() => !!navigator.serviceWorker.controller);
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  const original = redFixture();
  await choose(original);
  await dialog.getByText("2 in party · 5 in boxes").waitFor();
  assert.match(await dialog.locator("#game-save-edition").innerText(), /20–22/);
  assert.match(await dialog.locator(".save-progress").innerText(), /unknown/);
  assert.ok(await dialog.evaluate(e => e.scrollWidth <= e.clientWidth + 1));
  await dialog.getByLabel("Box 25 goes to").selectOption("own");
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await p.waitForFunction(game => window.nuzlocke.v1.get()?.game === game, game);
  const parity = await p.evaluate(async b64 => {
    const api = window.nuzlocke.v1;
    const game = api.get().game;
    const b = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const boxes = await api.gameSaveBoxes(b, { game });
    const preview = await api.readGameSave(b, { game, boxes });
    const update = await api.readSaveUpdate(b, { boxes });
    const tracking = await api.tracking.readSave(b, { boxes });
    return [preview.game, preview.party, preview.boxed, boxes[25], update.command, tracking.hasChanges, tracking.party[0].hp];
  }, Buffer.from(original).toString("base64"));
  assert.deepEqual(parity, [game, 2, 5, "own", undefined, false, 20]);
  await p.context().setOffline(false);
  await synced(p);
  await p.reload();
  await synced(p);
  assert.deepEqual(await p.evaluate(() => {
    const r = window.nuzlocke.v1.get();
    return [r.game, r.members[0].species, r.members.at(-1).details.form, r.boxes.some(b => b.name === "Box 25")];
  }), [game, "Chillet", "Alolan", true]);
  const backup = redFixture();
  backup[sectorAt(4)] ^= 1;
  await choose(backup);
  await dialog.getByText("2 in party · 4 in boxes").waitFor();
  assert.match(await dialog.locator("#game-save-edition").innerText(), /incomplete/);
  assert.ok(await dialog.locator("#game-save-mode").isHidden());
  await dialog.getByRole("button", { name: "Cancel" }).click();
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.get().members[0].level), 12);
});

test("Odyssey imports a starter pair and Battle Bond offline and keeps Hard on reload", async t => {
  const p = await (await fixture(t)).page();
  await p.setViewportSize({ width: 375, height: 812 });
  await p.waitForFunction(() => !!navigator.serviceWorker.controller);
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  const dialog = p.locator("#game-save");
  const bytes = odysseyFixture();
  await p.locator("#save-file").setInputFiles({
    name: "Odyssey Picnic.sav", mimeType: "application/octet-stream", buffer: Buffer.from(bytes),
  });
  await dialog.waitFor();
  assert.match(await dialog.locator("#game-save-edition").innerText(), /Choose the hack/);
  const picker = dialog.locator("#game-save-game");
  assert.equal(await picker.locator('option[value="odyssey"]').innerText(), "Odyssey Normal");
  await picker.selectOption("odyssey-hard");
  await dialog.getByText("3 in party · 3 in boxes").waitFor();
  assert.match(await dialog.locator("#game-save-edition").innerText(), /gender and progress/);
  assert.ok(await dialog.evaluate(e => e.scrollWidth <= e.clientWidth + 1));
  await dialog.getByLabel("Box 14 goes to").selectOption("own");
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await p.waitForFunction(() => window.nuzlocke.v1.get()?.game === "odyssey-hard");
  const parity = await p.evaluate(async b64 => {
    const api = window.nuzlocke.v1;
    const game = api.get().game;
    const b = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const boxes = await api.gameSaveBoxes(b, { game });
    const preview = await api.readGameSave(b, { game, boxes });
    const update = await api.readSaveUpdate(b, { boxes });
    const tracking = await api.tracking.readSave(b, { boxes });
    return [preview.game, preview.party, preview.boxed, boxes[14], update.command, tracking.hasChanges,
      tracking.party[2].hp, api.roster().species.find(m => m.name === "Probopass").abilities];
  }, Buffer.from(bytes).toString("base64"));
  assert.deepEqual(parity, ["odyssey-hard", 3, 3, "own", undefined, false, 20, ["Sturdy", "Levitate"]]);
  await p.context().setOffline(false);
  await synced(p);
  await p.reload();
  await synced(p);
  assert.deepEqual(await p.evaluate(() => {
    const r = window.nuzlocke.v1.get();
    return [r.game, r.members[2].species, r.members[4].details.form, r.members[5].details.ability,
      r.boxes.some(b => b.name === "Box 14"), r.journal[1].step, r.journal.some(e => e.step === "Fibernia")];
  }), ["odyssey-hard", "Yggdreon", "Battle Bond", "Levitate", true, "Starter partner", false]);
});

test("strict exclusions keep hidden stats private until revealed in the save review", async t => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ game: "radical-red", strict: true, guided: true });
    api.command({ action: "add", species: "Chillet", level: 6 });
    api.showHiddenStats(false);
  });
  await synced(p);
  const bytes = redFixture({ pc: false, count: 1 });
  const base = sectorAt(1);
  bytes[base + 56 + 56] = 254; // HP EV exceeds the per-stat maximum.
  seal(bytes, base, 1);
  const dialog = p.locator("#game-save");
  await p.locator("#save-file").setInputFiles({
    name: "party.sav", mimeType: "application/octet-stream", buffer: Buffer.from(bytes),
  });
  await dialog.waitFor();
  await dialog.locator("#game-save-game").selectOption("radical-red");
  await dialog.locator('[name="save-mode"][value="update"]').check();
  const stats = dialog.getByLabel("Show hidden stats");
  const hidden = dialog.getByText("HP EV · Hidden", { exact: true });
  await hidden.waitFor();
  assert.doesNotMatch(await dialog.locator("#game-save-notes").innerText(), /254/);
  await stats.check();
  await dialog.getByText("HP EV · 254", { exact: true }).waitFor();
  await stats.uncheck();
  await hidden.waitFor();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  assert.deepEqual(await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    return [api.get().members[0].level, api.showHiddenStats()];
  }), [6, false]);
});
