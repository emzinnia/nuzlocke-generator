import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fixture, synced } from "./browser-fixture.mjs";
import { gameFile, unovaSave } from "./gym-save.mjs";

const list = (p) => p.evaluate(() => window.nuzlocke.v1.gameSaveBackups());
const upload = (name, buffer) => ({ name, buffer, mimeType: "application/octet-stream" });
async function show(p) {
  await p.locator("#menu-button").click();
  await p.locator("#open-backups").click();
  await p.locator("#show-game-backups").click();
}
const rows = (p) => p.locator("#game-backup-list > li");
async function download(p, row, name, bytes) {
  const [file] = await Promise.all([
    p.waitForEvent("download"),
    row.getByRole("button", { name: /^Download / }).click(),
  ]);
  assert.equal(file.suggestedFilename(), name);
  assert.deepEqual(await readFile(await file.path()), bytes);
}

test("game backups keep each upload under the same name, including cancelled previews and emulator footers, offline", async t => {
  const f = await fixture(t);
  const p = await f.page();
  const errors = [];
  p.on("pageerror", e => errors.push(e.message));
  const original = await p.evaluate(() => window.nuzlocke.v1.get().revision);
  const name = "Pokémon-Black-" + "castelia".repeat(10) + ".SAV";
  const first = Buffer.concat([unovaSave({ badges: 3 }), Buffer.from([0, 255, 128, 3])]);
  const second = Buffer.concat([unovaSave({ badges: 7 }), Buffer.from([99, 30, 21, 0])]);
  const dialog = p.locator("#game-save");
  await p.locator("#menu-button").click();
  await p.locator("#new-run").click();
  await p.locator("#start-from-save input").setInputFiles(upload(name, first));
  await dialog.getByText(/Original saved in this browser/).waitFor();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await p.locator("#save-file").setInputFiles(upload(name, second));
  await dialog.getByText(/Original saved in this browser/).waitFor();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  const points = await list(p);
  assert.equal(points.length, 2);
  assert.notEqual(points[0].id, points[1].id);
  assert.ok(points[0].at >= points[1].at);
  assert.deepEqual(points.map(b => [b.fileName, b.size, b.game, b.trainer, b.trainerId, b.time, b.badges]), [
    [name, second.length, "black", "RoC", "03613", "55:56:26", 3],
    [name, first.length, "black", "RoC", "03613", "55:56:26", 2],
  ]);
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.get().revision), original);
  const other = await f.page();
  assert.deepEqual(await list(other), [], "the server and other profiles never receive originals");
  await p.waitForFunction(() => !!navigator.serviceWorker.controller);
  await p.context().setOffline(true);
  await p.reload();
  await p.getByText("Offline", { exact: true }).waitFor();
  await show(p);
  await rows(p).nth(1).waitFor();
  assert.match(await rows(p).first().innerText(), /3 badges/);
  const party = rows(p).first().getByRole("list", { name: "Party in the save" });
  assert.deepEqual(await party.locator(".save-nickname").allTextContents(),
    ["Ollie", "Wilbur", "Jack", "Slinky", "Pringles", "Komodo"]);
  assert.deepEqual(await party.locator(".save-level").allTextContents(), Array(6).fill("Lv. 100"));
  assert.equal(await party.locator("img[alt=Floatzel]").count(), 1);
  assert.equal(await p.getByRole("button", {name: /^Download .*3 badges/}).count(), 1);
  assert.equal(await p.getByRole("button", {name: /^Delete .*2 badges/}).count(), 1);
  const actions = rows(p).first().getByRole("button");
  assert.deepEqual(await actions.evaluateAll(all => all.map(b =>
    [b.textContent, b.dataset.tooltip, getComputedStyle(b, "::before").maskImage !== "none"])),
    [["", "Download", true], ["", "Delete", true]]);
  const search = p.getByRole("searchbox", { name: "Search game saves" });
  await search.fill("unknown");
  await p.getByText("No game saves match your search.").waitFor();
  for (const query of ["RoC", "03613", "castelia", "black", "PRINGLES", "Samurott"]) {
    await search.fill(query);
    assert.equal(await rows(p).count(), 2);
  }
  for (const width of [1280, 375, 320]) {
    await p.setViewportSize({ width, height: 658 });
    assert.ok(await actions.evaluateAll(([download, remove]) =>
      download.offsetTop === remove.offsetTop && download.offsetLeft + download.offsetWidth < remove.offsetLeft));
    assert.equal(await party.locator(".save-slot").evaluateAll(slots =>
      new Set(slots.map(slot => slot.offsetLeft)).size), width > 480 ? 6 : 3);
    assert.ok(await p.locator("#backups, #game-backup-list").evaluateAll(items =>
      items.every(item => item.scrollWidth <= item.clientWidth)));
  }
  await download(p, rows(p).last(), name, first);
  await download(p, rows(p).first(), name, second);
  p.once("dialog", d => d.dismiss());
  await rows(p).first().getByRole("button", { name: /^Delete / }).click();
  assert.deepEqual(await list(p), points);
  p.once("dialog", d => d.accept());
  await rows(p).first().getByRole("button", { name: /^Delete / }).click();
  await rows(p).nth(1).waitFor({ state: "detached" });
  assert.deepEqual(await list(p), [points[1]]);
  await download(p, rows(p).first(), name, first);
  assert.deepEqual(errors, []);
});

test("game save backup API keeps detached bytes, rejects invalid names and never captures a pure preview", async t => {
  const p = await (await fixture(t)).page();
  await p.evaluate(async data => {
    const api = window.nuzlocke.v1;
    await api.readGameSave(Uint8Array.from(data), { fileName: "ruby.sav" });
  }, [...gameFile("ruby")]);
  assert.deepEqual(await list(p), []);
  const result = await p.evaluate(async () => {
    const api = window.nuzlocke.v1;
    const bytes = Uint8Array.of(1, 2, 3, 128, 255);
    const first = api.backupGameSave(bytes, "original.dsv");
    bytes[0] = 12;
    const point = await first;
    const again = await api.backupGameSave(bytes, "next.sa1");
    const a = await api.readGameSaveBackup(point.id);
    a[1] = 99;
    point.fileName = "mutated.sav";
    const found = await api.gameSaveBackups();
    found[0].fileName = "renamed.sav";
    await api.deleteGameSaveBackup(again.id);
    const status = job => job.then(() => "unexpected success", e => e.status);
    return {
      content: [...await api.readGameSaveBackup(point.id)],
      names: (await api.gameSaveBackups()).map(p => p.fileName),
      codes: await Promise.all([
        status(api.deleteGameSaveBackup(again.id)), status(api.readGameSaveBackup(again.id)),
        status(api.backupGameSave(bytes, "run.nuz")), status(api.backupGameSave(bytes, "../run.sav")),
        status(api.backupGameSave(new Uint8Array(0x1000001), "large.sav")),
        status(api.backupGameSave(new Uint8Array(), "empty.sav")),
        status(api.backupGameSave(bytes, "demo.sav", "missing")),
      ]),
    };
  });
  assert.deepEqual(result, { content: [1, 2, 3, 128, 255], names: ["original.dsv"], codes: [404, 404, 422, 422, 422, 422, 422] });
  await p.locator("#save-file").setInputFiles(upload("damaged.srm", Buffer.from("unreadable")));
  await p.locator("#game-save-error").waitFor();
  await p.keyboard.press("Escape");
  await show(p);
  await rows(p).nth(1).waitFor();
  assert.equal(await rows(p).first().locator(".save-party").count(), 0);
  await download(p, rows(p).first(), "damaged.srm", Buffer.from("unreadable"));
});

test("an earlier backup gets its party from its original bytes once, even offline with a different run open", async t => {
  const p = await (await fixture(t)).page();
  const bytes = gameFile("gold");
  const name = "gold.sav";
  await p.locator("#save-file").setInputFiles(upload(name, bytes));
  await p.locator("#game-save").getByText(/Original saved/).waitFor();
  await p.keyboard.press("Escape");
  const [point] = await list(p);
  assert.deepEqual(point.party.map(m => [m.name, m.species, m.level]), [
    ["Ho-Oh", "Ho-Oh", 100], ["Hoothoot", "Hoothoot", 15], ["TrapGawd", "Victreebel", 46],
    ["Rattata", "Rattata", 3], ["EGG", "Magikarp", 5], ["Rager", "Gyarados", 77],
  ]);
  assert.ok(point.party[4].details.egg);
  assert.ok(point.party[5].details.shiny);
  assert.ok(point.party.every(m => !m.details.move1 && !m.details.ability && !m.details["IV HP"]));
  const before = await p.evaluate(() => window.nuzlocke.v1.get());
  assert.notEqual(before.game, "gold");
  // Reproduce an older entry with the game label and original file but no party.
  await p.evaluate(async id => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("nuzlocke-game-saves");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction("points", "readwrite");
      const points = tx.objectStore("points");
      const request = points.get(id);
      request.onsuccess = () => {
        const { party, ...old } = request.result;
        points.put(old);
      };
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  }, point.id);
  await p.waitForFunction(() => !!navigator.serviceWorker.controller);
  await p.context().setOffline(true);
  await p.reload();
  await p.getByText("Offline", { exact: true }).waitFor();
  await p.evaluate(() => {
    window.reads = 0;
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (...args) {
      if (this.transaction.db.name === "nuzlocke-game-saves" && this.name === "files") window.reads++;
      return get.apply(this, args);
    };
  });
  await show(p);
  const row = rows(p).first();
  await row.getByText("TrapGawd").waitFor();
  await p.waitForFunction(() => {
    const sprites = document.querySelectorAll("#game-backup-list .save-slot img");
    return sprites.length === 6 && [...sprites].every(image => image.naturalWidth > 0);
  });
  assert.deepEqual(await list(p), [point]);
  assert.equal(await p.evaluate(() => window.reads), 1);
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.get()), before);
  await download(p, row, name, bytes);
});

test("Add files backs up older files without importing and reports partial failures by name", async t => {
  const p = await (await fixture(t)).page();
  const before = await p.evaluate(() => window.nuzlocke.v1.list());
  await show(p);
  const add = p.getByRole("button", { name: "Add files…" });
  const [chooser] = await Promise.all([p.waitForEvent("filechooser"), add.click()]);
  assert.ok(chooser.isMultiple());
  const first = upload("old.sav", gameFile("gold"));
  const second = upload("other.srm", gameFile("ruby"));
  await chooser.setFiles([first, upload("empty.sav", Buffer.alloc(0)), second]);
  await p.getByText(/Saved 2 of 3.*empty.sav/).waitFor();
  await rows(p).nth(1).waitFor();
  assert.deepEqual((await list(p)).map(f => f.fileName), ["other.srm", "old.sav"]);
  assert.equal(await rows(p).first().getByText("LilBertha").count(), 1);
  await p.locator("#game-backup-search").fill("milotic");
  assert.equal(await rows(p).count(), 1);
  await p.locator("#game-backup-search").fill("");
  await download(p, rows(p).last(), first.name, first.buffer);
  await download(p, rows(p).first(), second.name, second.buffer);
  await p.locator("#game-backup-files").setInputFiles(first);
  await p.getByText(/Saved 1 of 1.*run is unchanged/).waitFor();
  await rows(p).nth(2).waitFor();
  assert.deepEqual((await list(p)).map(f => f.fileName), ["old.sav", "other.srm", "old.sav"]);
  assert.equal(await p.locator("#game-save").isVisible(), false);
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.list()), before);
});

test("uploads stay newest first even with a frozen clock and identical file names", async t => {
  const p = await (await fixture(t)).page();
  const order = await p.evaluate(async () => {
    const api = window.nuzlocke.v1;
    const now = Date.now;
    const stamp = now();
    const ids = [];
    try {
      Date.now = () => stamp;
      for (let i = 0; i < 12; i++) {
        const point = await api.backupGameSave(Uint8Array.of(i), "same.sav");
        ids.unshift(point.id);
      }
    } finally {
      Date.now = now;
    }
    return ids;
  });
  await p.reload();
  await synced(p);
  const files = await list(p);
  assert.equal(new Set(files.map(f => f.at)).size, 1);
  assert.deepEqual(files.map(f => f.id), order);
  await show(p);
  await rows(p).nth(11).waitFor();
  await download(p, rows(p).last(), "same.sav", Buffer.from([0]));
  await download(p, rows(p).first(), "same.sav", Buffer.from([11]));
});

test("a save larger than the game reader supports stays downloadable in full", async t => {
  const p = await (await fixture(t)).page();
  const bytes = Buffer.alloc(0x100001, 9);
  bytes[bytes.length - 1] = 32;
  await p.locator("#save-file").setInputFiles(upload("large.sav", bytes));
  await p.locator("#game-save").getByText(/too large for automatic import/).waitFor();
  await p.locator("#game-save").getByText(/Original saved in this browser/).waitFor();
  await p.keyboard.press("Escape");
  await show(p);
  await download(p, rows(p).first(), "large.sav", bytes);
});

test("a game choice relabels one copy and a failed file write keeps older entries and allows importing", async t => {
  const p = await (await fixture(t)).page();
  const input = p.locator("#save-file");
  const file = upload("original.sav", gameFile("ruby"));
  await input.setInputFiles(file);
  const dialog = p.locator("#game-save");
  await dialog.waitFor();
  await dialog.locator("#game-save-game").selectOption("sapphire");
  await p.waitForFunction(async () => (await window.nuzlocke.v1.gameSaveBackups())[0]?.game === "sapphire");
  await p.keyboard.press("Escape");
  const points = await list(p);
  assert.equal(points.length, 1);
  assert.equal(points[0].party[0].species, "Milotic");
  await p.evaluate(() => {
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (...args) {
      if (this.transaction.db.name === "nuzlocke-game-saves" && this.name === "files")
        throw new DOMException("Full", "QuotaExceededError");
      return add.apply(this, args);
    };
  });
  await input.setInputFiles(file);
  await dialog.getByText(/Couldn’t back up this game save/).waitFor();
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await synced(p);
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.get().game), "ruby");
  assert.deepEqual(await list(p), points);
  await show(p);
  await download(p, rows(p).first(), file.name, file.buffer);
});
