import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fixture, synced } from "./browser-fixture.mjs";
import { openLibrary, rename } from "./team-helpers.mjs";

const openBackups = async (p) => {
  await p.locator("#menu-button").click();
  await p.locator("#open-backups").click();
  await p.getByRole("dialog", { name: "Backups" }).waitFor();
};
const rows = (p) => p.locator("#backup-list li");
const count = (p, run) => p.evaluate(async (run) => (await nuzlocke.v1.backups(run)).length, run);
async function saved(p, n, run) {
  const until = Date.now() + 9000;
  while ((await count(p, run)) !== n) {
    assert.ok(Date.now() < until, `expected ${n} backups, found ${await count(p, run)}`);
    await p.waitForTimeout(100);
  }
}
// Move every backup into the past, as if time had gone by.
const age = (p, ms) =>
  p.evaluate(async (ms) => {
    const request = (q) => new Promise((ok, no) => { q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
    const db = await request(indexedDB.open("nuzlocke-backups"));
    const points = db.transaction("points", "readwrite").objectStore("points");
    for (const p of await request(points.getAll())) await request(points.put({ ...p, at: p.at - ms }));
    db.close();
  }, ms);

test("backups happen by themselves and restore as a copy with the same theme", async (t) => {
  const p = await (await fixture(t)).page();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const id = await p.evaluate(() => nuzlocke.v1.create({ title: "Kanto", starter: "Bulbasaur" }).id);
  await p.evaluate(() => nuzlocke.v1.command({ action: "style", style: { background: "#ee3322" } }));
  await synced(p);
  await saved(p, 1, id);

  // Edits soon after wait their turn. Later ones make a second point.
  await rename(p, "Fern");
  await synced(p);
  await p.waitForTimeout(3000);
  await saved(p, 1, id);
  await age(p, 11 * 60 * 1000);
  await p.evaluate(() => nuzlocke.v1.command({ action: "delete" }));
  await p.evaluate((id) => {
    nuzlocke.v1.open(id);
    nuzlocke.v1.command({ action: "restore" });
  }, id);
  await saved(p, 2, id);
  await rename(p, "Ivy");
  await synced(p);
  // Nothing new since the last one, nothing saved.
  assert.ok(await p.evaluate(() => nuzlocke.v1.backup()));
  assert.equal(await p.evaluate(() => nuzlocke.v1.backup()), null);

  await openBackups(p);
  assert.equal(await p.locator("#backup-run").inputValue(), id);
  assert.equal(await rows(p).count(), 3);
  assert.equal(await rows(p).last().locator("img[alt=Bulbasaur]").count(), 1);
  const [file] = await Promise.all([
    p.waitForEvent("download"),
    rows(p).last().getByRole("button", { name: /^Download/ }).click(),
  ]);
  assert.match(file.suggestedFilename(), /^Kanto \d{4}-\d\d-\d\d \d\d\.\d\d\.nuz$/);
  assert.equal((await readFile(await file.path())).toString("latin1", 0, 4), "NZLK");

  await rows(p).last().getByRole("button", { name: /^Restore/ }).click();
  await p.getByRole("dialog", { name: "Backups" }).waitFor({ state: "hidden" });
  await synced(p);
  const [copy, original] = await p.evaluate((id) => [nuzlocke.v1.get(), nuzlocke.v1.get(id)], id);
  assert.notEqual(copy.id, id);
  assert.match(copy.title, /^Kanto \(.+\)$/);
  assert.equal(copy.members.find((m) => m.slot === 1).name, "Bulbasaur");
  assert.equal(copy.style.background, "#ee3322");
  assert.equal(original.members.find((m) => m.slot === 1).name, "Ivy", "the original is untouched");
  assert.deepEqual(errors, []);
});

test("backups survive a damaged editor database and open without the server", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const id = await p.evaluate(() => nuzlocke.v1.create({ title: "Lost", starter: "Squirtle" }).id);
  await synced(p);
  await saved(p, 1, id);
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.evaluate(async (id) => {
    const request = (q) => new Promise((ok, no) => { q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
    const db = await request(indexedDB.open("red-team-v1"));
    await request(db.transaction("runs", "readwrite").objectStore("runs").put({}, id));
    db.close();
  }, id);
  await p.reload();
  await p.waitForFunction(() => window.nuzlocke?.v1);
  // The damaged copy never replaces the good backup.
  await p.waitForTimeout(3000);
  assert.deepEqual(await p.evaluate((id) => nuzlocke.v1.backups(id).then((l) => l.map((b) => b.title)), id), ["Lost"]);
  await openBackups(p);
  await p.locator("#backup-run").selectOption(id);
  await rows(p).getByRole("button", { name: /^Restore/ }).click();
  await p.waitForFunction(() => nuzlocke.v1.get().title.startsWith("Lost ("));
  assert.equal(await p.evaluate(() => nuzlocke.v1.get().members.find((m) => m.slot === 1).species), "Squirtle");
  // Back online, the server repairs the damaged one.
  await p.context().setOffline(false);
  await synced(p);
  await p.waitForFunction((id) => nuzlocke.v1.get(id).title === "Lost" && nuzlocke.v1.get(id).revision > 0, id);
});

test("a damaged backup is refused, and low or failed storage gives a warning", async (t) => {
  const p = await (await fixture(t)).page();
  const id = await p.evaluate(() => nuzlocke.v1.create({ title: "Kanto", starter: "Bulbasaur" }).id);
  await saved(p, 1, id);
  const total = await p.evaluate(() => nuzlocke.v1.list().length);
  const point = await p.evaluate(async (id) => {
    const request = (q) => new Promise((ok, no) => { q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
    const [{ id: key }] = await nuzlocke.v1.backups(id);
    const db = await request(indexedDB.open("nuzlocke-backups"));
    const files = db.transaction("files", "readwrite").objectStore("files");
    const bytes = await request(files.get(key));
    bytes[bytes.length - 3] ^= 255;
    await request(files.put(bytes, key));
    db.close();
    return key;
  }, id);
  await openBackups(p);
  await rows(p).getByRole("button", { name: /^Restore/ }).click();
  await p.locator("#backup-error").getByText("This backup is damaged. Try an older one.").waitFor();
  await assert.rejects(p.evaluate((id) => nuzlocke.v1.restoreBackup(id), point), /damaged/);
  assert.equal(await p.evaluate(() => nuzlocke.v1.list().length), total);
  await p.keyboard.press("Escape");

  const warning = p.locator("#storage-warning");
  assert.ok(await warning.isHidden());
  await p.evaluate(() => {
    navigator.storage.estimate = async () => ({ usage: 95e7, quota: 1e9 });
  });
  assert.equal(await p.evaluate(async () => (await nuzlocke.v1.storage()).low), true);
  await rename(p, "Fern");
  await p.evaluate(() => nuzlocke.v1.backup());
  await warning.getByText("almost out of space").waitFor();
  // A full disk makes room by dropping older backups, then says so if it still can't save.
  await p.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === "files") throw new DOMException("Full", "QuotaExceededError");
      return put.apply(this, args);
    };
  });
  await rename(p, "Ivy");
  await assert.rejects(p.evaluate(() => nuzlocke.v1.backup()));
  assert.equal((await p.evaluate((id) => nuzlocke.v1.backups(id), id)).length, 2, "a failed backup deletes nothing");
  await warning.getByRole("button", { name: "Backups" }).click();
  await p.getByRole("dialog", { name: "Backups" }).waitFor();
  for (const width of [1280, 320]) {
    await p.setViewportSize({ width, height: 700 });
    assert.ok(await p.locator("#backups").evaluate((el) => el.scrollWidth <= el.clientWidth));
  }
  await p.keyboard.press("Escape");
  await warning.getByRole("button", { name: "Dismiss" }).click();
  assert.ok(await warning.isHidden());
});
