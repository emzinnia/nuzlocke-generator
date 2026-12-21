import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { fixture, synced } from "./browser-fixture.mjs";
import { rename, named } from "./team-helpers.mjs";

test("an older editor holding v1 open does not stall sync or strand offline edits", async (t) => {
  const f = await fixture(t);
  const legacy = await f.page();
  await legacy.evaluate(async () => {
    await navigator.serviceWorker.ready;
    const request = (q) => new Promise((resolve, reject) => {
      q.onsuccess = () => resolve(q.result);
      q.onerror = () => reject(q.error);
    });
    // Simulate the original editor, which never closed its DB on versionchange.
    await request(indexedDB.deleteDatabase("red-team-v1"));
    const old = indexedDB.open("red-team-v1", 1);
    old.onupgradeneeded = () => old.result.createObjectStore("runs");
    window.oldDB = await request(old);
  });
  const editor = await legacy.context().newPage();
  editor.setDefaultTimeout(3500);
  await editor.goto(legacy.url());
  await synced(editor);
  await editor.context().setOffline(true);
  await editor.getByText("Offline", { exact: true }).waitFor();
  await rename(editor, "Sprout");
  await editor.getByText("Offline · saved here").waitFor();
  const queued = await legacy.evaluate(() => new Promise((resolve) => {
    const q = window.oldDB.transaction("runs").objectStore("runs").get("red");
    q.onsuccess = () => resolve(q.result.pending.map((e) => e.value));
  }));
  assert.deepEqual(queued, ["Sprout"]);
  await editor.reload();
  await named(editor, "Sprout");
  await legacy.close();
  await editor.reload();
  await named(editor, "Sprout");
  await editor.context().setOffline(false);
  await synced(editor);
  await named(await f.page(), "Sprout");
  assert.equal(await editor.evaluate(async () =>
    (await indexedDB.databases()).find((db) => db.name === "red-team-v1").version,
  ), 2);
  const db = new DatabaseSync(f.path, { readOnly: true });
  try {
    assert.equal(db.prepare("SELECT count(*) AS n FROM edits").get().n, 1);
  } finally {
    db.close();
  }
});

test("a previously queued upgrade explains how to unblock startup and recovers in place", async (t) => {
  const f = await fixture(t);
  const older = await f.page();
  await older.evaluate(async () => {
    const request = (q) => new Promise((resolve, reject) => {
      q.onsuccess = () => resolve(q.result);
      q.onerror = () => reject(q.error);
    });
    await request(indexedDB.deleteDatabase("red-team-v1"));
    const old = indexedDB.open("red-team-v1", 1);
    old.onupgradeneeded = () => old.result.createObjectStore("runs");
    window.oldDB = await request(old);
    const upgrade = indexedDB.open("red-team-v1", 2);
    upgrade.onupgradeneeded = () => {
      for (const name of ["heads", "edits", "pending"]) upgrade.result.createObjectStore(name);
    };
    upgrade.onsuccess = () => upgrade.result.close();
    await new Promise((resolve) => { upgrade.onblocked = () => resolve(); });
  });
  const editor = await older.context().newPage();
  editor.setDefaultTimeout(6000);
  await editor.goto(older.url());
  await editor.getByText("Close older v2 tabs", { exact: true }).waitFor();
  assert.ok(await editor.locator("#retry").isVisible());
  await older.evaluate(() => window.oldDB.close());
  await synced(editor);
  assert.ok(await editor.locator("#retry").isHidden());
});

test("an old offline Red snapshot and its pending edit survive the library upgrade", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  // Seed an actual v1 database before reopening the cached editor offline.
  await p.evaluate(async () => {
    const request = (q) => new Promise((resolve, reject) => {
      q.onsuccess = () => resolve(q.result);
      q.onerror = () => reject(q.error);
    });
    const current = await request(indexedDB.open("red-team-v1"));
    const saved = await request(current.transaction("runs").objectStore("runs").get("red"));
    const { revision, members, activity } = saved.confirmed;
    current.close();
    await request(indexedDB.deleteDatabase("red-team-v1"));
    const open = indexedDB.open("red-team-v1", 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore("runs").put({
        confirmed: { revision, members, activity },
        pending: [
          { id: crypto.randomUUID(), field: "name", value: "Legacy", member: "pidgey", base: "" },
        ],
      }, "red");
    };
    (await request(open)).close();
  });
  await p.reload();
  await named(p, "Legacy");
  await p.context().setOffline(false);
  await synced(p);
  await named(await f.page(), "Legacy");
});
