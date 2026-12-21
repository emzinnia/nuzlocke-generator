import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { fixture, synced } from "./browser-fixture.mjs";
import { level, rename, named } from "./team-helpers.mjs";

test("independent edits, offline reload, conflicts and process death", async (t) => {
  const f = await fixture(t);
  const a = await f.page(),
    b = await f.page();
  await a.locator("#count").getByText("2").waitFor();
  await Promise.all([a.locator("#up").click(), rename(b, "Scout")]);
  await Promise.all([level(b, 4), named(a, "Scout"), synced(a), synced(b)]);
  await a.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await a.context().setOffline(true);
  await a.getByText("Offline", { exact: true }).waitFor();
  await a.locator("#up").click();
  await a.locator("#up").click();
  await a.getByText("Offline · saved here").waitFor();
  await a.reload();
  await level(a, 6);
  await a.locator("canvas").waitFor();
  await rename(b, "Sky");
  await synced(b);
  await a.context().setOffline(false);
  await Promise.all([level(b, 6), named(a, "Sky"), synced(a)]);
  await a.context().setOffline(true);
  await a.getByText("Offline", { exact: true }).waitFor();
  await rename(a, "Cloud");
  await a.getByRole("button", { name: "Hide Pokémon details" }).click();
  await rename(b, "Wind");
  await synced(b);
  await a.context().setOffline(false);
  await a.getByText("Review edit").waitFor();
  const notice = await a.locator("#conflict").innerText();
  assert.match(notice, /Cloud/);
  assert.match(notice, /Wind/);
  await a.locator("#mine").click();
  await named(b, "Cloud");
  await b.locator("#slot").selectOption("0");
  await a.waitForFunction(() => document.querySelector("#slot").value === "0");
  await synced(b);
  await f.stop();
  await a.getByText("Offline", { exact: true }).waitFor();
  await a.locator("#up").click();
  await a.getByText("Offline · saved here").waitFor();
  await f.start();
  await level(b, 7);
  await synced(a);
  const fresh = await f.page();
  assert.equal(await fresh.locator("#level").inputValue(), "7");
  assert.equal(await fresh.locator("#slot").inputValue(), "0");
  assert.equal(await fresh.locator("#name").inputValue(), "Cloud");
  assert.equal(await fresh.locator("ol li").count(), 10);
  const db = new DatabaseSync(f.path, { readOnly: true });
  try {
    assert.equal(db.prepare("SELECT count(*) n FROM edits").get().n, 9);
  } finally {
    db.close();
  }
});

test("time level clicks across independent profiles with 20 ms added per network leg", async (t) => {
  const f = await fixture(t);
  const pages = [await f.page(20), await f.page(20)];
  for (const p of pages)
    await p.evaluate(() => {
      const now = () => performance.timeOrigin + performance.now();
      document.addEventListener(
        "click",
        () => {
          window.start = now();
        },
        true,
      );
      window.framesSeen = {};
      const canvas = document.querySelector("canvas");
      new MutationObserver(() => {
        const text = canvas.getAttribute("aria-label");
        const n = Number(text.match(/^Pip Lv\. (\d+)/)?.[1]);
        if (Number(document.querySelector("#level").value) !== n) return;
        // Two animation callbacks bracket a presentation opportunity, not a display trace.
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            if (canvas.getAttribute("aria-label") === text) window.framesSeen[n] = now();
          }),
        );
      }).observe(canvas, { attributes: true, attributeFilter: ["aria-label"] });
    });
  const local = [],
    remote = [];
  for (let n = 4; n <= 63; n++) {
    const a = pages[n % 2],
      b = pages[(n + 1) % 2];
    await a.locator("#up").click();
    const [here, there] = await Promise.all(
      [a, b].map(async (p) => {
        const result = await p.waitForFunction((n) => window.framesSeen[n], n);
        return result.jsonValue();
      }),
    );
    const start = await a.evaluate(() => window.start);
    local.push(here - start);
    remote.push(there - start);
  }
  for (const [key, times] of Object.entries({ local, remote })) {
    const ordered = times.toSorted((a, b) => a - b);
    t.diagnostic(
      JSON.stringify({
        key,
        n: times.length,
        p50: ordered[29],
        p95: ordered[56],
        max: ordered.at(-1),
      }),
    );
  }
  assert.equal(await pages[0].locator("#level").inputValue(), "63");
});
test("two tabs append offline, reopen the same queue and flush each edit once", async (t) => {
  const f = await fixture(t);
  const a = await f.page();
  const b = await a.context().newPage();
  b.setDefaultTimeout(6000);
  await b.goto(a.url());
  await synced(b);
  const pages = [a, b];
  await a.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await a.context().setOffline(true);
  await Promise.all(pages.map((p) => p.getByText("Offline", { exact: true }).waitFor()));
  await Promise.all([a.locator("#up").click(), rename(b, "Quill")]);
  for (const p of pages) {
    await level(p, 4);
    await named(p, "Quill");
    assert.equal(await p.evaluate(() => window.nuzlocke.v1.save()), true);
  }
  await Promise.all(pages.map((p) => p.reload()));
  for (const p of pages) {
    await level(p, 4);
    await named(p, "Quill");
  }
  await a.context().setOffline(false);
  await Promise.all(pages.map(synced));
  const observer = await f.page();
  await level(observer, 4);
  await named(observer, "Quill");
  const db = new DatabaseSync(f.path, { readOnly: true });
  try {
    assert.equal(db.prepare("SELECT count(*) AS n FROM edits").get().n, 2);
  } finally {
    db.close();
  }
});
test("a skipped edit and a missed final publication both recover from a fresh snapshot", async (t) => {
  const f = await fixture(t);
  const a = await f.page();
  let snapshots = 0;
  const dropped = [];
  const b = await f.page(0, (socket) => {
    const server = socket.connectToServer();
    server.onMessage((data) => {
      const message = JSON.parse(data);
      if (message.protocol) snapshots++;
      if (message.delta && [1, 3].includes(message.delta.revision)) {
        dropped.push(message.delta.revision);
        return;
      }
      socket.send(data);
    });
  });
  await rename(a, "Echo");
  await synced(a);
  await a.locator("#up").click();
  await level(b, 4);
  await named(b, "Echo");
  await synced(b);
  await rename(a, "Final");
  await named(b, "Final");
  await synced(b);
  assert.deepEqual(dropped, [1, 3]);
  assert.equal(snapshots, 3);
});
test("a dropped receipt followed by a burst applies each level exactly once", async (t) => {
  const f = await fixture(t);
  let dropped = false;
  const a = await f.page(0, (socket) => {
    const server = socket.connectToServer();
    server.onMessage((data) => {
      if (!dropped && JSON.parse(data).status === "accepted") {
        dropped = true;
        return;
      }
      socket.send(data);
    });
  });
  const b = await f.page();
  await a.evaluate(() => {
    for (let i = 0; i < 20; i++) document.querySelector("#up").click();
  });
  await level(a, 23);
  await level(b, 23);
  await synced(a);
  assert.ok(dropped);
  const db = new DatabaseSync(f.path, { readOnly: true });
  try {
    const rows = db.prepare("SELECT body FROM edits ORDER BY revision").all();
    assert.deepEqual(
      rows.map((row) => JSON.parse(row.body).value),
      Array.from({ length: 20 }, (_, i) => 4 + i),
    );
  } finally {
    db.close();
  }
});
