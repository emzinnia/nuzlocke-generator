// npm run build && node --test tests/team.browser.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { fixture, synced } from "./browser-fixture.mjs";

const level = (p, n) =>
  p.waitForFunction((n) => document.querySelector("#level").value === String(n), n);
const rename = async (p, value) => {
  await p.locator("#name").fill(value);
  await p.locator("#name").press("Enter");
};
const named = (p, name) =>
  p.waitForFunction((name) => document.querySelector("#name").value === name, name);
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

test("zoom stays local, keeps overflow scrollable and resets to fit", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const width = async () => (await p.locator("canvas").boundingBox()).width;
  for (const [widthPx, height] of [
    [1280, 800],
    [390, 844],
  ]) {
    await p.setViewportSize({ width: widthPx, height });
    const tools = await p.locator("#tools").boundingBox();
    const viewport = await p.locator("#viewport").boundingBox();
    assert.ok(tools.y + tools.height < viewport.y + viewport.height);
    assert.ok(Math.abs(tools.x + tools.width / 2 - viewport.x - viewport.width / 2) < 1);
    const fit = await width();
    assert.ok(fit > 300);
    const plus = p.getByRole("button", { name: "Zoom in" });
    const minus = p.getByRole("button", { name: "Zoom out" });
    await minus.click({ clickCount: 2 });
    assert.ok(await minus.isDisabled());
    assert.ok(Math.abs((await width()) - fit / 2) < 1);
    await plus.click({ clickCount: 10 });
    assert.ok(await plus.isDisabled());
    assert.ok(Math.abs((await width()) - fit * 3) < 1);
    assert.ok(
      await p
        .locator("#viewport")
        .evaluate(
          (el) =>
            el.scrollLeft > 0 &&
            el.scrollTop > 0 &&
            document.documentElement.scrollWidth === innerWidth,
        ),
    );
    assert.deepEqual(await p.locator("#tools").boundingBox(), tools);
    await p.getByRole("button", { name: "Fit to view" }).click();
    assert.equal(await width(), fit);
  }
  assert.deepEqual(await p.locator("ol li").allTextContents(), ["Run started"]);
});

test("PNG download preserves the whole frame at any zoom and includes offline edits", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const download = async () => {
    const [file] = await Promise.all([
      p.waitForEvent("download"),
      p.getByRole("button", { name: "Download PNG" }).click(),
    ]);
    assert.equal(file.suggestedFilename(), "pokemon-red-team.png");
    const bytes = await readFile(await file.path());
    assert.equal(bytes.toString("hex", 0, 8), "89504e470d0a1a0a");
    assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [1440, 1080]);
    return p.evaluate(async (data) => {
      const image = await createImageBitmap(
        await (await fetch("data:image/png;base64," + data)).blob(),
      );
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(image, 0, 0);
      image.close();
      return [280, 720, 1160].flatMap((x) =>
        [230, 720].map((y) => {
          const pixels = ctx.getImageData(x - 50, y - 50, 100, 100).data;
          return pixels.some((value) => value < 200);
        }),
      );
    }, bytes.toString("base64"));
  };
  const full = [true, true, true, true, true, true];
  assert.deepEqual(await download(), full);
  await p.setViewportSize({ width: 390, height: 844 });
  await p.locator("#zoom-in").click({ clickCount: 8 });
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  assert.deepEqual(await download(), full);
  await p.locator("#slot").selectOption("0");
  await p.getByText("Offline · saved here").waitFor();
  assert.deepEqual(await download(), [false, ...full.slice(1)]);
});

test("drag, wheel and focused keys move the image without moving the toolbar", async (t) => {
  const p = await (await fixture(t)).page();
  const canvas = p.locator("canvas");
  const toolbar = p.locator("#tools");
  const start = await canvas.boundingBox();
  const tools = await toolbar.boundingBox();
  const x = Math.round(start.x + start.width * 0.4);
  const y = Math.round(start.y + start.height * 0.45);
  const near = (a, b) => assert.ok(Math.abs(a - b) < 2, `${a} vs ${b}`);
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(x + 50, y - 36, { steps: 5 });
  await p.mouse.up();
  const moved = await canvas.boundingBox();
  near(moved.x, start.x + 50);
  near(moved.y, start.y - 36);
  await p.mouse.move(x, y);
  await p.keyboard.down("Control");
  await p.mouse.wheel(0, -90);
  await p.keyboard.up("Control");
  await p.waitForFunction(
    (w) => document.querySelector("canvas").getBoundingClientRect().width > w,
    start.width,
  );
  const zoomed = await canvas.boundingBox();
  const scale = zoomed.width / moved.width;
  near(zoomed.x + (x - moved.x) * scale, x);
  near(zoomed.y + (y - moved.y) * scale, y);
  await p.mouse.wheel(60, 35);
  await p.waitForFunction(
    (x) => document.querySelector("canvas").getBoundingClientRect().left < x,
    zoomed.x - 30,
  );
  await p.keyboard.press("0");
  near((await canvas.boundingBox()).x, start.x);
  near((await canvas.boundingBox()).y, start.y);
  await p.keyboard.press("=");
  near((await canvas.boundingBox()).width, start.width * 1.25);
  const before = await canvas.boundingBox();
  await p.keyboard.press("ArrowRight");
  await p.waitForFunction(
    (x) => document.querySelector("canvas").getBoundingClientRect().left < x,
    before.x - 5,
  );
  await p.mouse.dblclick(x, y);
  near((await canvas.boundingBox()).width, start.width);
  assert.deepEqual(await toolbar.boundingBox(), tools);
  await p.locator("#name").focus();
  await p.keyboard.press("-");
  near((await canvas.boundingBox()).width, start.width);
  await p.keyboard.press("Escape");
  assert.deepEqual(await p.locator("ol li").allTextContents(), ["Run started"]);
});
test("touch drag and pinch keep working after lifting a finger", async (t) => {
  const p = await (await fixture(t)).page();
  await p.setViewportSize({ width: 390, height: 844 });
  const session = await p.context().newCDPSession(p);
  const touch = (type, ...xs) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: xs.map((x, id) => ({ id, x, y: 180 })),
    });
  const canvas = p.locator("canvas");
  // ResizeObserver recenters the stage after switching from desktop to mobile.
  await p.waitForFunction(() => {
    const rect = document.querySelector("canvas").getBoundingClientRect();
    return Math.abs(rect.left + rect.width / 2 - innerWidth / 2) < 1;
  });
  const before = await canvas.boundingBox();
  await touch("touchStart", 110);
  await touch("touchMove", 140);
  assert.ok(Math.abs((await canvas.boundingBox()).x - before.x - 30) < 2);
  await touch("touchStart", 140, 240);
  await touch("touchMove", 100, 280);
  const enlarged = await canvas.boundingBox();
  assert.ok(Math.abs(enlarged.width / before.width - 1.8) < 0.02);
  await session.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [{ id: 1, x: 280, y: 180 }],
  });
  await touch("touchMove", 130);
  await touch("touchEnd");
  const after = await canvas.boundingBox();
  assert.ok(Math.abs(after.x - enlarged.x - 30) < 2);
  assert.ok(!(await p.locator(".dragging").count()));
  await p.locator("#zoom-reset").click();
  assert.deepEqual(await canvas.boundingBox(), before);
});

test("Settings opens from the menu and dismisses with Close, Save or Escape", async (t) => {
  const p = await (await fixture(t)).page();
  const menu = p.getByRole("button", { name: "Menu" });
  const settings = p.getByRole("button", { name: "Settings" });
  const dialog = p.getByRole("dialog", { name: "Settings" });

  await menu.click();
  await p.keyboard.press("Escape");
  assert.ok(await settings.isHidden());

  for (const action of ["Close", "Save", "Escape"]) {
    await menu.click();
    await settings.click();
    await dialog.waitFor();
    assert.ok(await settings.isHidden());
    assert.deepEqual(await dialog.getByRole("button").allTextContents(), ["Close", "Save"]);
    if (action === "Escape") await p.keyboard.press("Escape");
    else await dialog.getByRole("button", { name: action }).click();
    assert.ok(await dialog.isHidden());
    assert.ok(await menu.evaluate((button) => button === document.activeElement));
  }
});

test("the header opens the current v2 beta and its release notes", async (t) => {
  const p = await (await fixture(t)).page();
  const { version } = JSON.parse(
    await readFile(new URL("../package.json", import.meta.url), "utf8"),
  );
  const current = "v" + version;
  const trigger = p.getByRole("button", { name: current, exact: true });
  const dialog = p.getByRole("dialog", { name: "Release notes" });
  for (const width of [1280, 375, 320]) {
    await p.setViewportSize({ width, height: 720 });
    assert.ok(await p.locator("#switch span").evaluate((el) => el.scrollWidth <= el.clientWidth));
    const box = await trigger.boundingBox();
    assert.ok(box.x + box.width >= width - 24 && box.y < 20);
    await trigger.click();
    const list = dialog.getByRole("navigation", { name: "Releases" });
    assert.equal(await list.locator('[aria-current="true"]').innerText(), current);
    const article = dialog.getByRole("article");
    assert.equal(await article.getByRole("heading").innerText(), current);
    assert.ok((await article.getByRole("listitem").count()) > 0);
    assert.ok((await list.boundingBox()).x < (await article.boundingBox()).x);
    assert.ok(
      await dialog.evaluate((d) =>
        [d, ...d.querySelectorAll("nav,article")].every((e) => e.scrollWidth <= e.clientWidth),
      ),
    );
    const previous = list.getByRole("button", { name: "v2.0.0-beta.1", exact: true });
    await previous.click();
    assert.equal(await article.getByRole("heading").innerText(), "v2.0.0-beta.1");
    assert.equal(await previous.getAttribute("aria-current"), "true");
    if (width === 1280) await p.keyboard.press("Escape");
    else await dialog.getByRole("button", { name: "Close" }).click();
    assert.ok(await dialog.isHidden());
    assert.ok(await trigger.evaluate((button) => document.activeElement === button));
  }
});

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

const openLibrary = (p) => p.locator("#switch").click();
const card = (p, title) =>
  p
    .locator(".run-card")
    .filter({ has: p.getByRole("button", { name: "Open " + title, exact: true }) });
async function titleRun(p, title) {
  await p.locator("#run-title").fill(title);
  await p.locator("#confirm-run").click();
}
test("folders organize runs one level deep and preserve copies and trashed runs", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  await openLibrary(p);
  await p.locator("#new-folder").click();
  await p.locator("#folder-name").fill(" Kaizo Runs ");
  await p.locator("#confirm-folder").click();
  const folder = p.getByRole("button", { name: "Open folder Kaizo Runs" });
  assert.equal(await folder.locator("small").innerText(), "0");
  await card(p, "Pokémon Red").locator(".move").click();
  await p.locator("#move-destination").selectOption({ label: "Kaizo Runs" });
  await p.locator("#confirm-folder").click();
  assert.equal(await p.locator(".run-card").count(), 0);
  assert.equal(await folder.locator("small").innerText(), "1");
  await folder.click();
  assert.ok(await p.locator("#new-folder").isHidden());
  await card(p, "Pokémon Red").locator(".copy").click();
  assert.equal(await p.locator("#run-folder option:checked").innerText(), "Kaizo Runs");
  await titleRun(p, "Blue Kaizo");
  await synced(p);
  await p.reload();
  await synced(p);
  assert.equal(await p.locator("#game-crumb").innerText(), "Kaizo Runs");
  await openLibrary(p);
  assert.equal(await p.locator(".run-card").count(), 2);
  await card(p, "Blue Kaizo").locator(".delete").click();
  await p.locator("#confirm-run").click();
  await p.locator("#trash").click();
  await p.getByRole("button", { name: "Restore Blue Kaizo" }).click();
  await openLibrary(p);
  await p.locator("#rename-folder").click();
  await p.locator("#folder-name").fill("Challenges");
  await p.locator("#confirm-folder").click();
  assert.equal(await p.locator("#library-heading").innerText(), "Challenges");
  await card(p, "Pokémon Red").locator(".move").click();
  await p.locator("#move-destination").selectOption("");
  await p.locator("#confirm-folder").click();
  assert.equal(await p.locator(".run-card").count(), 1);
  await p.locator("#delete-folder").click();
  await p.locator("#confirm-folder").click();
  assert.equal(await p.locator(".folder-card").count(), 0);
  assert.equal(await p.locator(".run-card").count(), 2);
  await p.locator("#close-library").click();
  await p.locator("#undo").click();
  assert.equal(await p.locator("#game-crumb").innerText(), "Challenges");
  await p.locator("#redo").click();
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.folders()), []);
});

test("folder API works offline, rejects nesting and syncs only this browser's tabs", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const other = await f.page();
  const [tab] = await Promise.all([
    p.waitForEvent("popup"),
    p.evaluate(() => { window.open(location.href); }),
  ]);
  await synced(tab);
  const id = await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    const id = api.createFolder("Main", "red");
    api.renameFolder(id, "Kanto");
    api.folders()[0].runs.length = 0;
    return id;
  });
  await tab.locator("#game-crumb").getByText("Kanto").waitFor();
  assert.deepEqual(await other.evaluate(() => window.nuzlocke.v1.folders()), []);
  await p.context().setOffline(true);
  assert.deepEqual(await p.evaluate((id) => {
    const api = window.nuzlocke.v1;
    return [
      () => api.createFolder("   "),
      () => api.createFolder(" kAntO "),
      () => api.moveRun(id, id),
      () => api.moveRun("red", "gone"),
      () => api.createFolder("Nested", id),
    ].map((attempt) => {
      try { attempt(); } catch (e) { return e.status; }
    });
  }, id), [422, 409, 404, 404, 404]);
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.folders()), [
    { id, name: "Kanto", runs: ["red"] },
  ]);
  await p.setViewportSize({ width: 320, height: 680 });
  await openLibrary(p);
  await card(p, "Pokémon Red").locator(".move").click();
  await p.locator("#move-destination").selectOption("new");
  await p.locator("#folder-name").fill("A".repeat(64));
  await p.locator("#confirm-folder").click();
  await p.locator("#folder-back").click();
  assert.ok(await p.locator("#library").evaluate((el) => el.scrollWidth <= el.clientWidth));
  await p.locator(".folder-card").last().click();
  assert.ok(await p.locator("#library").evaluate((el) => el.scrollWidth <= el.clientWidth));
  assert.ok(await p.locator("#create-run").evaluate((el) =>
    el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight,
  ));
  await p.reload();
  await p.waitForFunction(() => window.nuzlocke?.v1);
  assert.deepEqual(await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    const [first, second] = api.folders();
    api.moveRun("red", first.id);
    api.deleteFolder(second.id);
    return api.folders();
  }), [{ id, name: "Kanto", runs: ["red"] }]);
});

test("new, save shortcut, rename, copy, trash and restore across profiles", async (t) => {
  const f = await fixture(t);
  const a = await f.page(),
    b = await f.page();
  await openLibrary(a);
  await a.locator("#create-run").click();
  await a.locator('#game-results [data-game="leafgreen"]').click();
  await a.locator("#starters").getByRole("button", { name: "Bulbasaur" }).click();
  await titleRun(a, "Green");
  await named(a, "Bulbasaur");
  await a.locator("#name").fill("Sprout");
  await a.keyboard.press("Control+s");
  await named(a, "Sprout");
  await synced(a);
  await openLibrary(b);
  await card(b, "Green").locator(".open-run").click();
  await named(b, "Sprout");
  await openLibrary(a);
  await card(a, "Green").locator(".rename").click();
  await titleRun(a, "Leaves");
  await b.locator("#switch").getByText("Leaves").waitFor();
  await card(a, "Leaves").locator(".copy").click();
  await titleRun(a, "Autumn");
  assert.equal(await a.locator("#game-version").innerText(), "LeafGreen");
  await named(a, "Sprout");
  await a.locator("#up").click();
  await synced(a);
  await level(a, 6);
  await level(b, 5);
  await a.reload();
  await synced(a);
  await level(a, 6);
  await a.setViewportSize({ width: 375, height: 720 });
  await openLibrary(a);
  await card(a, "Leaves").locator(".delete").click();
  await a.locator("#cancel-run").click();
  await card(a, "Leaves").locator(".delete").click();
  await a.locator("#confirm-run").click();
  await b.locator("#empty").waitFor();
  await a.locator("#trash").click();
  await a.getByRole("button", { name: "Restore Leaves" }).click();
  await named(a, "Sprout");
  await b.locator("main").waitFor();
  await openLibrary(a);
  await card(a, "Pokémon Red").locator(".open-run").click();
  await named(a, "Pip");
});
test("offline library changes survive reload, switching runs and a server restart", async (t) => {
  const f = await fixture(t);
  const a = await f.page();
  await a.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await f.stop();
  await a.getByText("Offline", { exact: true }).waitFor();
  await openLibrary(a);
  await a.locator("#create-run").click();
  await a.locator('#game-results [data-game="moon"]').click();
  await titleRun(a, "Night");
  await a.getByRole("img", { name: "Empty party" }).waitFor();
  await rename(a, "Moon");
  await a.getByText("Offline · saved here").waitFor();
  await openLibrary(a);
  await card(a, "Pokémon Red").locator(".open-run").click();
  await rename(a, "Sunny");
  await a.getByText("Offline · saved here").waitFor();
  await a.context().setOffline(true);
  await a.reload();
  await named(a, "Sunny");
  await a.locator("#game-version").click();
  for (const [game, mascot] of [["scarlet", "koraidon"], ["violet", "miraidon"]]) {
    const image = a.locator(`#game-results [data-game="${game}"] img`);
    const bytes = await image.evaluate(async (img) => {
      await img.decode();
      return Array.from(new Uint8Array(await (await fetch(img.currentSrc)).arrayBuffer()));
    });
    assert.deepEqual(
      Buffer.from(bytes),
      await readFile(`src/assets/icons/pokemon/regular/${mascot}.png`),
    );
  }
  await a.keyboard.press("Escape");
  await openLibrary(a);
  await card(a, "Night").locator(".open-run").click();
  await named(a, "Moon");
  await f.start();
  await a.context().setOffline(false);
  await synced(a);
  const b = await f.page();
  await named(b, "Sunny");
  await openLibrary(b);
  await card(b, "Night").locator(".open-run").click();
  await named(b, "Moon");
  assert.equal(await b.locator("#game-version").innerText(), "Moon");
});

test("a portable file restores an independent run and rejects damaged input", async (t) => {
  const p = await (await fixture(t)).page();
  const menu = async (id) => {
    await p.locator("#menu-button").click();
    await p.locator(id).click();
  };
  await p.locator("#game-version").click();
  await p.locator('#game-results [data-game="emerald"]').click();
  await rename(p, "Sparrow");
  await synced(p);
  const pending = p.waitForEvent("download");
  await menu("#export-run");
  const download = await pending;
  assert.equal(download.suggestedFilename(), "Pokémon Emerald.nuz");
  const bytes = await readFile(await download.path());
  await p.locator("#game-version").click();
  await p.locator('#game-results [data-game="red"]').click();
  await rename(p, "Original");
  await synced(p);
  const load = async (buffer) => {
    const picking = p.waitForEvent("filechooser");
    await menu("#import-run");
    await (
      await picking
    ).setFiles({ name: "team.nuz", mimeType: "application/octet-stream", buffer });
  };
  await load(bytes.subarray(0, bytes.length - 1));
  await p
    .getByRole("dialog", { name: "Save file error" })
    .getByRole("button", { name: "Close" })
    .click();
  await named(p, "Original");
  await load(bytes);
  await titleRun(p, "Restored");
  await named(p, "Sparrow");
  assert.equal(await p.locator("#game-version").innerText(), "Emerald");
  await synced(p);
  assert.equal(await p.locator("ol li").first().innerText(), "Pip → Sparrow");
  await openLibrary(p);
  await card(p, "Pokémon Red").locator(".open-run").click();
  await named(p, "Original");
});

test("new run filters and sorts all nine generations and preserves a draft on game changes", async (t) => {
  const p = await (await fixture(t)).page();
  await p.locator("#menu-button").click();
  await p.locator("#new-run").click();
  const list = p.locator("#game-results");
  const search = p.locator("#game-search");
  assert.equal(await list.getByRole("button").count(), 41);
  assert.deepEqual(await list.locator("h3").allTextContents(), [
    "Gen I",
    "Gen II",
    "Gen III",
    "Gen IV",
    "Gen V",
    "Gen VI",
    "Gen VII",
    "Gen VIII",
    "Gen IX",
  ]);
  await list.locator("img").evaluateAll((images) => Promise.all(images.map((i) => i.decode())));
  await p.locator("#game-sort").selectOption("latest");
  assert.equal(await list.locator("h3").first().innerText(), "Gen IX");
  await search.fill("Johto");
  await p.locator("#generation").selectOption("2");
  assert.deepEqual(await list.locator("button").allTextContents(), ["Gold", "Silver", "Crystal"]);
  await search.fill("Charizard");
  await p.getByRole("button", { name: "Clear filters" }).click();
  await search.fill("Charizard");
  assert.deepEqual(await list.locator("button").allTextContents(), ["FireRed", "Red"]);
  await p.locator("#game-sort").selectOption("name");
  assert.equal(await list.locator("button").first().getAttribute("data-game"), "firered");
  await search.fill("Pokémon Fire Red");
  await search.press("Enter");
  assert.equal(await p.locator("#run-title").inputValue(), "Pokémon FireRed");
  await p.locator("#run-title").fill("Rival");
  await p.locator("#starters [value=pikachu]").click();
  await p.setViewportSize({ width: 375, height: 720 });
  await p.locator("#chosen-game").click();
  assert.equal(await list.locator("[aria-current=true]").getAttribute("data-game"), "firered");
  await p.keyboard.press("Escape");
  await p.locator("#chosen-game").click();
  await p.locator("#generation").selectOption("9");
  assert.ok(await list.evaluate((l) => l.scrollWidth <= l.clientWidth));
  await list.getByRole("button", { name: "Violet" }).click();
  await p.locator("#confirm-run").click();
  await synced(p);
  assert.equal(await p.locator("#switch").innerText(), "Rival");
  await named(p, "Pikachu");
  assert.equal(await p.locator("#game-version").innerText(), "Violet");
  await p.reload();
  await synced(p);
  await p.getByRole("button", { name: "Game Version Violet" }).click();
  await search.fill("Pokémon X");
  await search.press("Enter");
  await synced(p);
  assert.equal(await p.locator("#game-version").innerText(), "X");
  assert.equal(await p.locator("#switch").innerText(), "Rival");
  await named(p, "Pikachu");
});
test("shared game changes handle offline conflict without losing member edits", async (t) => {
  const f = await fixture(t);
  const a = await f.page(),
    b = await f.page();
  async function change(p, id) {
    await p.locator("#game-version").click();
    await p.locator('#game-results [data-game="' + id + '"]').click();
  }
  await a.context().setOffline(true);
  await a.getByText("Offline", { exact: true }).waitFor();
  await change(a, "gold");
  await a.getByText("Offline · saved here").waitFor();
  await change(b, "silver");
  await rename(b, "Scout");
  await synced(b);
  await a.context().setOffline(false);
  await a.getByText("Review edit").waitFor();
  assert.match(await a.locator("#conflict").innerText(), /Silver.*Gold/s);
  await a.locator("#mine").click();
  await b.locator("#game-version").getByText("Gold").waitFor();
  await named(a, "Scout");
  await synced(a);
});

test("theme follows system, previews changes, cancels and persists locally", async (t) => {
  const p = await (await fixture(t)).page();
  const root = p.locator("html");
  const color = () => root.evaluate((el) => getComputedStyle(el).backgroundColor);
  const open = async () => {
    await p.locator("#menu-button").click();
    await p.locator("#open-settings").click();
  };
  const mode = p.locator("#theme");
  await p.emulateMedia({ colorScheme: "light" });
  const light = await color();
  await p.emulateMedia({ colorScheme: "dark" });
  const dark = await color();
  assert.notEqual(light, dark);
  assert.equal(dark, "rgb(0, 0, 0)");
  for (const selector of ["header", "#result"]) {
    assert.equal(await p.locator(selector).evaluate((el) => getComputedStyle(el).backgroundColor), dark);
  }
  for (const selector of ["#level", "#stop", "#add-pokemon", "#sheet"]) {
    const fill = await p.locator(selector).evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.equal(new Set(fill.match(/\d+/g)).size, 1, selector + " should be neutral");
  }
  await open();
  assert.equal(await mode.inputValue(), "system");
  await mode.selectOption("light");
  assert.equal(await color(), light);
  await p.keyboard.press("Escape");
  await p.waitForFunction(() => document.documentElement.dataset.theme === "system");
  assert.equal(await color(), dark);
  await open();
  await mode.selectOption("light");
  await p.locator('#settings [value="save"]').click();
  await p.reload();
  await synced(p);
  assert.equal(await color(), light);
  await open();
  await mode.selectOption("dark");
  await p.locator('#settings [value="close"]').click();
  await p.waitForFunction(() => document.documentElement.dataset.theme === "light");
  assert.equal(await color(), light);
  await open();
  await mode.selectOption("system");
  await p.locator('#settings [value="save"]').click();
  await p.reload();
  await synced(p);
  assert.equal(await color(), dark);
  assert.equal(await p.locator("ol li").count(), 1);
});

test("native game selects keep a chevron inset, keyboard navigation and stable widths", async (t) => {
  const p = await (await fixture(t)).page();
  await p.locator("#game-version").click();
  const gen = p.getByRole("combobox", { name: "Filter by generation" });
  const sort = p.getByRole("combobox", { name: "Sort games" });
  for (const field of [gen, sort]) {
    const info = await field.evaluate((el) => {
      const style = getComputedStyle(el);
      return [
        style.appearance,
        style.paddingInlineEnd,
        getComputedStyle(el, "::picker-icon").width,
      ];
    });
    assert.deepEqual(info, ["base-select", "9px", "16px"]);
  }
  const width = async () =>
    Promise.all([gen, sort].map(async (field) => (await field.boundingBox()).width));
  const before = await width();
  await gen.focus();
  await p.keyboard.press("Space");
  await p.keyboard.press("ArrowDown");
  await p.keyboard.press("Enter");
  assert.equal(await gen.inputValue(), "1");
  assert.equal(await p.locator("#game-results button").count(), 4);
  await sort.selectOption("latest");
  await gen.selectOption("8");
  assert.deepEqual(await width(), before);
  await p.emulateMedia({ forcedColors: "active" });
  assert.equal(await sort.evaluate((el) => getComputedStyle(el).appearance), "auto");
  await p.emulateMedia({ forcedColors: "none" });
  await p.setViewportSize({ width: 320, height: 720 });
  assert.ok(await p.locator("#game-tools").evaluate((el) => el.scrollWidth <= el.clientWidth));
});

test("component preview renders both themes and keeps its controls independent", async (t) => {
  const p = await (await fixture(t)).page();
  await p.goto(new URL("/ui/", p.url()).href);
  const panels = p.locator("section");
  assert.equal(await panels.count(), 2);
  const colors = await panels.evaluateAll((els) =>
    els.map((el) => getComputedStyle(el).backgroundColor),
  );
  assert.notEqual(colors[0], colors[1]);
  const required = panels.first().getByRole("combobox", { name: "Required" });
  await required.selectOption("Johto");
  assert.equal(await required.getAttribute("aria-invalid"), "false");
  assert.equal(await panels.last().getByRole("combobox", { name: "Required" }).inputValue(), "");
  await panels.first().getByRole("button", { name: "Reset" }).click();
  assert.equal(await required.getAttribute("aria-invalid"), "true");
  for (const width of [1080, 390, 320]) {
    await p.setViewportSize({ width, height: 780 });
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
});

test("game selection carries its color, readable text and matching icons across themes", async (t) => {
  const { games } = await import("../src/games.ts");
  const { contrastRatio, mix } = await import("../src/utils/color.ts");
  const p = await (await fixture(t)).page();
  async function check(selector, game, hover = false) {
    const button = p.locator(selector);
    if (hover) await button.hover();
    else await p.mouse.move(0, 0);
    const [fill, ink, icon, edge, surface, mascot] = await button.evaluate((el) => {
      const style = getComputedStyle(el);
      const after = getComputedStyle(el, "::after");
      const ctx = document.createElement("canvas").getContext("2d");
      function hex(css) {
        ctx.fillStyle = css;
        ctx.fillRect(0, 0, 1, 1);
        return "#" + Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3))
          .map((c) => c.toString(16).padStart(2, "0")).join("");
      }
      return [
        style.backgroundColor, style.color,
        el.hasAttribute("aria-current") ? after.borderRightColor : after.backgroundColor,
        style.borderColor, getComputedStyle(el.closest("dialog") ?? document.documentElement).backgroundColor,
        getComputedStyle(el.querySelector(".mascot")).backgroundColor,
      ].map(hex);
    });
    if (selector === "#game-version") {
      assert.equal(mascot, games[game].color);
      assert.equal(fill, mix(surface, mascot, hover ? 0.20 : 0.12));
    } else if (!hover) assert.equal(fill, games[game].color);
    else assert.notEqual(fill, games[game].color);
    assert.ok(contrastRatio(fill, ink) >= 4.5);
    assert.equal(icon, ink);
    assert.ok(contrastRatio(edge, surface) >= 3);
  }
  for (const colorScheme of ["light", "dark"]) {
    await p.emulateMedia({ colorScheme });
    await p.locator("#menu-button").click();
    await p.locator("#new-run").click();
    await p.locator('[data-game="yellow"]:visible').click();
    await check("#chosen-game", "yellow");
    await p.locator("#cancel-run").click();
    for (const game of ["red", "yellow", "black", "white", "violet"]) {
      await p.locator("#game-version").click();
      await p.locator(`#game-results [data-game="${game}"]`).click();
      await synced(p);
      await check("#game-version", game);
      await check("#game-version", game, true);
      await p.locator("#game-version").click();
      await p.locator("#game-sort").selectOption("name");
      await check("#game-results [aria-current]", game);
      await p.keyboard.press("Escape");
    }
  }
});

test("one Party and custom boxes survive offline moves, shared renames and portable saves", async (t) => {
  const f = await fixture(t);
  const a = await f.page();
  const b = await f.page();
  const select = a.locator("#slot");
  const group = (p, name) => p.locator("#picker").getByRole("heading", { name, exact: true });
  const nameBox = async (p, action, name) => {
    await p.locator("#slot").selectOption(action);
    if (action === "new") {
      await p.locator("#box-style").selectOption("Champs");
      await p.locator("#box-background").selectOption("stars");
    }
    await p.getByLabel("Box name").fill(name);
    await p.locator("#box-form [type=submit]").click();
  };
  assert.deepEqual(await select.locator("option").allTextContents(), [
    "Party", "Box 1", "New box…", "Edit box…",
  ]);
  await select.selectOption("new");
  await a.keyboard.press("Escape");
  assert.equal(await select.inputValue(), "party");
  await a.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await a.context().setOffline(true);
  await a.getByText("Offline", { exact: true }).waitFor();
  await nameBox(a, "new", "Champs");
  await group(a, "Champs").waitFor();
  await a.getByText("Offline · saved here").waitFor();
  await a.reload();
  await named(a, "Pip");
  await group(a, "Champs").waitFor();
  const id = await select.inputValue();
  await a.context().setOffline(false);
  await synced(a);
  await group(b, "Champs").waitFor();
  assert.equal(await b.locator("#slot").inputValue(), id);
  await a.context().setOffline(true);
  await a.getByText("Offline", { exact: true }).waitFor();
  await nameBox(a, "rename", "Hall of Fame");
  await nameBox(b, "rename", "Champions");
  await synced(b);
  await a.context().setOffline(false);
  await a.getByText("Review edit").waitFor();
  await a.locator("#mine").click();
  await group(b, "Hall of Fame").waitFor();
  await a.locator("#picker [data-species=Pikachu]").click();
  await select.selectOption(id);
  await synced(a);
  assert.equal(await a.locator("#picker [data-location]:not(.empty)").count(), 2);
  await a.setViewportSize({ width: 375, height: 740 });
  assert.ok(await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const menu = async (selector) => {
    await a.locator("#menu-button").click();
    await a.locator(selector).click();
  };
  const pending = a.waitForEvent("download");
  await menu("#export-run");
  const buffer = await readFile(await (await pending).path());
  const chooser = a.waitForEvent("filechooser");
  await menu("#import-run");
  await (await chooser).setFiles({ name: "team.nuz", mimeType: "application/octet-stream", buffer });
  await titleRun(a, "League");
  await synced(a);
  await group(a, "Hall of Fame").waitFor();
  await select.selectOption("rename");
  assert.equal(await a.locator("#box-style").inputValue(),"Champs");
  assert.equal(await a.locator("#box-background").inputValue(),"stars");
  await a.keyboard.press("Escape");
  await a.locator("#picker [data-species=Pikachu]").click();
  assert.equal(await select.inputValue(), id);
  await select.selectOption("party");
  await synced(a);
  assert.equal(await select.inputValue(), "party");
  await a.locator("#picker [data-species=Pidgey]").click();
  assert.equal(await select.inputValue(), id);
  await select.selectOption("party");
  await synced(a);
  assert.ok(await a.locator("#picker .empty").getByText("Hall of Fame").isVisible());
  assert.equal(await select.locator("option", { hasText: "Hall of Fame" }).count(), 1);
});

test("roster drags move the grabbed member, sync once and cancel without edits", async (t) => {
  const f = await fixture(t);
  const a = await f.page();
  const b = await f.page();
  const party = a.locator('#picker [data-location="party"]');
  const box = a.locator('#picker [data-location="0"]');
  const pika = a.locator("#picker [data-species=Pikachu]");
  await pika.dragTo(box);
  await b.locator('#picker [data-location="0"] [data-species=Pikachu]').waitFor();
  await synced(a);
  await named(a, "Watt");
  assert.equal(await a.locator("#slot").inputValue(), "0");
  assert.equal(await a.locator("ol li").count(), 2);
  await pika.dragTo(box);
  await pika.dragTo(a.locator("#name"));
  await pika.hover();
  await a.mouse.down();
  await party.hover();
  await a.locator("#picker .over").waitFor();
  await a.keyboard.press("Escape");
  await a.mouse.up();
  assert.equal(await a.locator(".drag-sprite").count(), 0);
  assert.equal(await a.locator("ol li").count(), 2);
  await a.locator("#slot").selectOption("new");
  await a.getByLabel("Box name").fill("Champs");
  await a.locator("#box-form [type=submit]").click();
  await synced(a);
  await pika.dragTo(box);
  await pika.dragTo(party);
  await synced(a);
  await b.locator('#picker [data-location="party"] [data-species=Pikachu]').waitFor();
  assert.equal(await a.locator("ol li").count(), 5);
  assert.equal(await a.locator("#slot").inputValue(), "party");
});

test("touch moves a sprite into an empty party and persists offline", async (t) => {
  const p = await (await fixture(t)).page();
  await p.setViewportSize({ width: 375, height: 812 });
  await openLibrary(p);
  await p.locator("#create-run").click();
  await p.locator('#game-results [data-game="blue"]').click();
  await titleRun(p, "Touch");
  await synced(p);
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  const session = await p.context().newCDPSession(p);
  const touch = async (type, locator) => {
    const rect = locator && await locator.boundingBox();
    await session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: rect ? [{ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }] : [],
    });
  };
  await p.locator("#picker").scrollIntoViewIfNeeded();
  await touch("touchStart", p.locator("#picker [data-species=Bulbasaur]"));
  await touch("touchMove", p.locator('#picker [data-location="party"]'));
  await touch("touchEnd");
  await p.getByText("Offline · saved here").waitFor();
  await p.reload();
  await p.locator('#picker [data-location="party"] [data-species=Bulbasaur]').waitFor();
  await p.getByRole("img", { name: "Bulbasaur Lv. 1" }).waitFor();
});

test("add, distinguish, move, sync, export and restore two catches of the same species", async (t) => {
  const f = await fixture(t);
  const a = await f.page();
  const b = await f.page();
  const trigger = a.getByRole("button", { name: "Add New Pokémon" });
  const popup = a.locator("#pokemon-dialog");
  const search = popup.getByRole("searchbox");
  const target = popup.getByRole("combobox");
  const eevee = a.locator('#picker [data-species="Eevee"]');
  await trigger.click();
  assert.equal(await target.inputValue(), "0");
  await search.fill("no match");
  await popup.getByText("No Pokémon found").waitFor();
  await a.keyboard.press("Escape");
  assert.equal(await a.locator("#picker button").count(), 6);
  await trigger.click();
  await search.fill("#0133");
  await popup.getByRole("button", { name: "Eevee" }).click();
  await named(a, "Eevee");
  await level(a, 1);
  await rename(a, "Maple");
  await synced(a);
  await eevee.dragTo(a.locator('#picker [data-location="party"]'));
  assert.equal(await a.locator("#slot").inputValue(), "0");
  await a.locator("#picker [data-species=Pidgey]").dragTo(a.locator('#picker [data-location="0"]'));
  await trigger.click();
  assert.equal(await target.inputValue(), "party");
  await search.fill("eev");
  await search.press("Enter");
  await named(a, "Eevee");
  await rename(a, "Sprout");
  await synced(a);
  await b.getByRole("img", { name: /Sprout Lv. 1/ }).waitFor();
  assert.equal(await eevee.count(), 2);
  assert.equal(await b.locator('#picker [data-species="Eevee"]').count(), 2);
  await a.locator('#picker [data-location="0"] [data-species=Eevee]').click();
  await named(a, "Maple");
  const pending = a.waitForEvent("download");
  await a.locator("#menu-button").click();
  await a.locator("#export-run").click();
  const buffer = await readFile(await (await pending).path());
  const chooser = a.waitForEvent("filechooser");
  await a.locator("#menu-button").click();
  await a.locator("#import-run").click();
  await (await chooser).setFiles({ name: "team.nuz", mimeType: "application/octet-stream", buffer });
  await titleRun(a, "Restored");
  await synced(a);
  await a.reload();
  await synced(a);
  await named(a, "Sprout");
  assert.equal(await eevee.count(), 2);
  await openLibrary(a);
  await card(a, "Restored").locator(".copy").click();
  await titleRun(a, "Copy");
  await synced(a);
  await a.locator('#picker [data-location="0"] [data-species=Eevee]').click();
  await named(a, "Maple");
  await a.locator('#picker [data-location="party"] [data-species=Eevee]').click();
  await named(a, "Sprout");
});

test("adding a Pokémon offline works in a named box and the party, including PNG export", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  await p.setViewportSize({ width: 320, height: 680 });
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await p.locator("#slot").selectOption("new");
  await p.getByLabel("Box name").fill("Reserves");
  await p.locator("#box-form [type=submit]").click();
  const box = await p.locator("#slot").inputValue();
  await p.locator("#add-pokemon").click();
  await p.locator("#pokemon-dialog select").selectOption(box);
  await p.getByRole("searchbox").fill("flabebe");
  await p.getByRole("button", { name: "Flabébé" }).click();
  await named(p, "Flabébé");
  assert.equal(await p.locator("#slot").inputValue(), box);
  await p.locator("#add-pokemon").click();
  await p.getByRole("searchbox").fill("Pecharunt");
  await p.getByRole("button", { name: "Pecharunt" }).click();
  await p.getByText("Offline · saved here").waitFor();
  await p.reload();
  await named(p, "Pecharunt");
  await p.getByRole("img", { name: /Pecharunt Lv. 1/ }).waitFor();
  const download = p.waitForEvent("download");
  await p.locator("#download").click();
  assert.ok((await readFile(await (await download).path())).length > 10000);
  await p.context().setOffline(false);
  await synced(p);
  const fresh = await f.page();
  await fresh.locator('#picker [data-location="party"] [data-species=Pecharunt]').click();
  await named(fresh, "Pecharunt");
  assert.equal(await fresh.locator("#picker button").count(), 8);
});

test("sidebar dividers resize independently, cancel, reset and remember the layout", async (t) => {
  const p = await (await fixture(t)).page();
  await p.setViewportSize({ width: 1280, height: 800 });
  const details = p.locator("#details"), timeline = p.locator("#timeline");
  const left = p.getByRole("separator", { name: "Pokémon details" });
  const right = p.getByRole("separator", { name: "Run timeline" });
  const width = async (locator) => Math.round((await locator.boundingBox()).width);
  const original = await width(details);
  const other = await width(timeline);
  async function drag(handle, dx, cancel = false) {
    const { x, y, width, height } = await handle.boundingBox();
    await p.mouse.move(x + width / 2, y + height / 2);
    await p.mouse.down();
    await p.mouse.move(x + width / 2 + dx, y + height / 2, { steps: 4 });
    if (cancel) await p.keyboard.press("Escape");
    await p.mouse.up();
  }
  await drag(left, 70);
  assert.equal(await width(details), original + 70);
  await drag(right, -64);
  assert.equal(await width(timeline), other + 64);
  await drag(left, 90, true);
  assert.equal(await width(details), original + 70);
  await right.press("ArrowLeft");
  assert.equal(await width(timeline), other + 74);
  await p.locator("#zoom-in").click();
  await p.getByRole("button", { name: "Hide Pokémon details" }).click();
  assert.equal(await details.isVisible(), false);
  await right.press("Enter");
  assert.equal(await timeline.isVisible(), false);
  assert.equal(await width(p.locator("#result")), 1280);
  assert.equal(await p.locator("#zoom-reset").innerText(), "125%");
  const toolbar = await p.locator("#tools").boundingBox();
  assert.ok(Math.abs(toolbar.x + toolbar.width / 2 - 640) < 1);
  await p.reload();
  await synced(p);
  await p.getByRole("button", { name: "Show Pokémon details" }).click();
  await p.getByRole("button", { name: "Show Run timeline" }).click();
  assert.equal(await width(details), original + 70);
  assert.equal(await width(timeline), other + 74);
  await left.dblclick();
  assert.equal(await width(details), original);
  await right.dblclick();
  assert.equal(await width(timeline), other);
  await left.press("End");
  await right.press("End");
  await p.setViewportSize({ width: 901, height: 800 });
  await p.waitForFunction(() => document.querySelector("#result").offsetWidth >= 320);
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(await p.locator("ol li").allTextContents(), ["Run started"]);
});

test("stacked panels resize vertically by touch and preserve desktop widths", async (t) => {
  const p = await (await fixture(t)).page();
  const session = await p.context().newCDPSession(p);
  const details = p.locator("#details");
  const handle = p.getByRole("separator", { name: "Pokémon details" });
  const timeline = p.getByRole("separator", { name: "Run timeline" });
  await handle.press("Shift+ArrowRight");
  const width = (await details.boundingBox()).width;
  await p.setViewportSize({ width: 375, height: 812 });
  await p.locator('.splitter[aria-controls="details"][aria-orientation="horizontal"]').waitFor();
  const heading = await p.locator("#editor-tabs").boundingBox();
  const game = await p.locator("#game-version").boundingBox();
  assert.ok(heading.y + heading.height + 6 <= game.y);
  const initial = (await details.boundingBox()).height;
  await handle.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const box = await handle.boundingBox();
  const touch = (type, y) => session.send("Input.dispatchTouchEvent", {
    type, touchPoints: y ? [{ x: 180, y }] : [],
  });
  await touch("touchStart", box.y + box.height / 2);
  await touch("touchMove", box.y + box.height / 2 - 80);
  await touch("touchEnd");
  assert.ok(Math.abs((await details.boundingBox()).height - initial + 80) <= 1);
  await timeline.press("ArrowDown");
  await p.getByRole("button", { name: "Hide Run timeline" }).click();
  await p.getByRole("button", { name: "Hide Pokémon details" }).click();
  assert.equal(await p.getByRole("separator").count(), 0);
  await p.getByRole("button", { name: "Show Run timeline" }).click();
  await p.getByRole("button", { name: "Show Pokémon details" }).click();
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await p.setViewportSize({ width: 760, height: 812 });
  await p.locator('.splitter[aria-controls="details"][aria-orientation="vertical"]').waitFor();
  assert.equal(await timeline.getAttribute("aria-orientation"), "horizontal");
  assert.equal((await details.boundingBox()).width, width);
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.locator('.splitter[aria-controls="timeline"][aria-orientation="vertical"]').waitFor();
  assert.equal((await details.boundingBox()).width, width);
});

test("shared tooltips work with hover, keyboard, dismissal and both component themes", async (t) => {
  const p = await (await fixture(t)).page();
  await p.goto(new URL("/ui/", p.url()).href);
  const tip = p.getByRole("tooltip");
  const example = p.getByRole("button", { name: "Fit to view" });
  const light = example.first(), dark = example.last();
  await light.hover();
  await tip.waitFor();
  assert.equal(await tip.innerText(), "Fit to view");
  const background = await tip.evaluate(el => getComputedStyle(el).backgroundColor);
  await tip.hover();
  await p.waitForTimeout(180);
  assert.equal(await tip.count(), 1);
  await p.keyboard.press("Escape");
  assert.equal(await tip.count(), 0);
  await dark.hover();
  await tip.waitFor();
  assert.notEqual(await tip.evaluate(el => getComputedStyle(el).backgroundColor), background);
  await dark.click();
  assert.equal(await tip.count(), 0);
  await p.keyboard.press("Shift+Tab");
  await p.keyboard.press("Tab");
  await tip.waitFor();
  assert.ok(await dark.evaluate(el => document.activeElement === el));
  await p.keyboard.press("Escape");
  assert.equal(await tip.count(), 0);
  assert.ok(await dark.evaluate(el => document.activeElement === el));
});

test("editor tooltips stay on screen, describe live sprites and dismiss before dragging", async (t) => {
  const f = await fixture(t);
  const other = await f.page();
  const p = await f.page();
  const tip = p.getByRole("tooltip");
  const hint = async (target, text) => {
    await target.hover();
    await tip.filter({ hasText: text }).waitFor();
    assert.equal(await tip.innerText(), text);
    assert.ok(await tip.evaluate(el => {
      const box = el.getBoundingClientRect();
      return box.left >= 7 && box.top >= 7 && box.right <= innerWidth - 7 && box.bottom <= innerHeight - 7;
    }));
  };
  assert.equal(await p.locator("[title]").count(), 0);
  await hint(p.locator("#download"), "Download PNG · 1440 × 1080");
  assert.equal(await p.locator("#download").getAttribute("aria-describedby"), "ui-tooltip");
  await p.keyboard.press("Escape");
  assert.equal(await p.locator("#download").getAttribute("aria-describedby"), null);
  await hint(p.locator(".splitter").first(), "Drag to resize · Double-click to reset");
  await p.mouse.down();
  assert.equal(await tip.count(), 0);
  await p.mouse.up();
  const pip = p.locator("#picker [data-species=Pidgey]");
  await hint(pip, "Pip (Pidgey) · Lv. 3");
  await rename(other, "Robin");
  await synced(other);
  await named(p, "Robin");
  await hint(pip, "Robin (Pidgey) · Lv. 3");
  await p.mouse.down();
  assert.equal(await tip.count(), 0);
  await p.mouse.up();
  await p.setViewportSize({ width: 320, height: 720 });
  await hint(p.locator("#version"), "Release notes");
  assert.ok((await tip.boundingBox()).height < 32);
  await hint(p.locator("#menu-button"), "Menu");
  await openLibrary(p);
  await hint(p.locator("#library .lineup img").first(), "Robin (Pidgey) · Lv. 3");
  assert.equal(await p.locator("#library [role=tooltip]").count(), 1);
  await p.locator("#close-library").click();
  assert.equal(await tip.count(), 0);
});

test("a folder path can use the available header space without losing its slash", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => window.nuzlocke.v1.createFolder("GenerationsLocke Adventures", "red"));
  for (const width of [1920, 992, 720]) {
    await p.setViewportSize({ width, height: 720 });
    assert.ok(await p.locator("#switch").evaluate((button) => {
      const slash = getComputedStyle(button, "::before");
      return slash.content === '"/"' && slash.display !== "none" &&
        [...button.children].every((el) => el.scrollWidth <= el.clientWidth) &&
        button.closest("header").scrollWidth <= innerWidth;
    }));
  }
  await p.setViewportSize({ width: 375, height: 720 });
  assert.equal(await p.locator("#switch").innerText(), "Pokémon Red");
});

test("the themed header centers the run name and copies a working local link", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  await openLibrary(p);
  await p.locator("#create-run").click();
  await p.locator('#game-results [data-game="blue"]').click();
  await titleRun(p, "KaizoLocke");
  await synced(p);
  assert.equal(await p.locator("#game-crumb").innerText(), "Pokémon Blue");
  const heading = await p.locator("#switch").boundingBox();
  assert.ok(Math.abs(heading.x + heading.width / 2 - 640) < 1);
  const color = () => p.locator("header").evaluate(el => getComputedStyle(el).backgroundColor);
  await p.emulateMedia({ colorScheme: "dark" });
  const dark = await color();
  await p.emulateMedia({ colorScheme: "light" });
  assert.notEqual(await color(), dark);
  await p.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { value: {
      writeText: async url => { window.copied = url; },
    } });
  });
  await p.locator("#run-link").click();
  await p.getByText("Copied", { exact: true }).waitFor();
  const url = await p.evaluate(() => window.copied);
  assert.equal(new URL(url).origin, new URL(p.url()).origin);
  const other = await f.page();
  await other.goto(url);
  await other.locator("#switch").getByText("KaizoLocke").waitFor();
  await other.reload();
  await other.locator("#switch").getByText("KaizoLocke").waitFor();
  for (const width of [950, 768, 375, 320]) {
    await p.setViewportSize({ width, height: 780 });
    // The sidebar resize listener switches to stacked controls after the viewport changes.
    for (const [id, cutoff] of [["details", 640], ["timeline", 900]]) {
      const orientation = width <= cutoff ? "horizontal" : "vertical";
      await p.locator(`.splitter[aria-controls="${id}"][aria-orientation="${orientation}"]`).waitFor();
    }
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
});

test("box artwork, folding and spreadsheet rows preserve the roster and selection", async (t) => {
  const p = await (await fixture(t)).page();
  const box = p.locator('#picker [data-location="0"]');
  await p.locator("#slot").selectOption("0");
  const pip = box.locator('[data-species="Pidgey"]');
  await pip.waitFor();
  assert.equal(await pip.evaluate(el => getComputedStyle(el).outlineStyle), "dashed");
  const art = () => box.locator(".slots").evaluate(el => getComputedStyle(el).backgroundImage);
  assert.match(await art(), /url\(/);
  await p.emulateMedia({colorScheme:"dark"});
  assert.match(await art(), /url\(/);
  await box.locator("summary").click();
  assert.ok(await pip.isHidden());
  await box.locator("summary").click();
  await p.locator("#sheet").click();
  assert.equal(await art(), "none");
  await pip.click();
  await p.locator("#up").click();
  assert.equal(await pip.getAttribute("data-level"), "Lv. 4");
  await p.locator("#sheet").click();
  assert.equal(await pip.getAttribute("aria-pressed"), "true");
  await synced(p);
});

test("spreadsheet sorting is keyboard accessible and leaves saves, PNG and party slots intact", async (t) => {
  const p = await (await fixture(t)).page();
  const party = p.locator('#picker [data-location="party"] button');
  const ids = () => party.evaluateAll((rows) => rows.map((row) => row.dataset.member));
  const original = await ids();
  const snapshot = () => p.evaluate(async () => {
    const api = window.nuzlocke.v1;
    const png = await (await api.png()).arrayBuffer();
    return {
      save: [...api.exportRun()],
      png: [...new Uint8Array(await crypto.subtle.digest("SHA-256", png))],
      revision: api.get().revision,
    };
  });
  const before = await snapshot();
  const sort = p.getByRole("group", { name: "Sort within the party and each box" });
  const reset = p.getByRole("button", { name: "Restore original order" });
  const byLevel = p.getByRole("button", { name: "Sort by level" });
  assert.ok(await sort.isHidden());
  await p.locator("#sheet").press("Enter");
  assert.ok(await reset.isDisabled());
  assert.ok(await p.getByRole("button", { name: "Pip Pidgey Lv. 3", exact: true }).isVisible());
  await p.locator('#picker [data-location="0"] summary').click();
  await byLevel.press("Enter");
  assert.deepEqual(await ids(), ["pidgey", "rattata", "pikachu", "bulbasaur", "geodude", "butterfree"]);
  assert.equal(await byLevel.getAttribute("aria-description"), "Ascending");
  await byLevel.press("Space");
  assert.equal(await byLevel.getAttribute("aria-description"), "Descending");
  assert.equal(await sort.locator("[aria-live]").innerText(), "Sorted by level, descending");
  assert.deepEqual(await ids(), ["butterfree", "geodude", "bulbasaur", "pikachu", "rattata", "pidgey"]);
  assert.equal(await party.last().getAttribute("aria-pressed"), "true");
  assert.equal(await p.locator("#name").inputValue(), "Pip");
  assert.ok(await p.locator("#undo").isDisabled());
  assert.deepEqual(await snapshot(), before);
  await p.getByRole("button", { name: "Sort by species" }).click();
  assert.deepEqual(await ids(), ["bulbasaur", "butterfree", "geodude", "pidgey", "pikachu", "rattata"]);
  await p.getByRole("button", { name: "Sort by name" }).click();
  const names = ["rattata", "bulbasaur", "butterfree", "pidgey", "geodude", "pikachu"];
  assert.deepEqual(await ids(), names);
  await p.locator("#sheet").click();
  assert.ok(await sort.isHidden());
  assert.deepEqual(await ids(), original);
  await p.locator("#sheet").click();
  assert.deepEqual(await ids(), names);
  assert.equal(await p.locator('#picker [data-location="0"]').getAttribute("open"), null);
  await reset.press("Enter");
  assert.deepEqual(await ids(), original);
  assert.equal(await sort.locator('[aria-pressed="true"]').count(), 0);
  await byLevel.click();
  await p.reload();
  await synced(p);
  assert.ok(await sort.isHidden());
  assert.deepEqual(await ids(), original);
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.spreadsheet().sort), null);
});

test("spreadsheet reorders live and offline edits locally and drags the displayed member", async (t) => {
  const f = await fixture(t);
  const a = await f.page(), b = await f.page();
  const party = (p) => p.locator('#picker [data-location="party"] button');
  const first = (p) => party(p).first().getAttribute("data-member");
  const sheet = () => a.evaluate(() => window.nuzlocke.v1.spreadsheet());
  const path = new URL("/api/v1/runs/red/spreadsheet?by=level&direction=desc", a.url()).href;
  const local = await a.evaluate(() => {
    const result = window.nuzlocke.v1.spreadsheet({ by: "level", direction: "desc" });
    result.groups[0].members[0].name = "changed copy";
    result.sort.direction = "asc";
    return window.nuzlocke.v1.spreadsheet();
  });
  assert.deepEqual(local, await (await a.request.get(path)).json());
  assert.equal(await first(a), "butterfree");
  assert.equal(await first(b), "pidgey");
  assert.ok(await b.locator("#sheet-sort").isHidden());
  await a.locator("#picker [data-member=pidgey]").focus();
  await b.locator("#level").fill("12");
  await b.locator("#level").press("Enter");
  await level(a, 12);
  assert.equal(await first(a), "pidgey");
  assert.ok(await party(a).first().evaluate((button) => button === document.activeElement));
  await a.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await a.context().setOffline(true);
  await a.getByText("Offline", { exact: true }).waitFor();
  await a.getByRole("button", { name: "Sort by name" }).click();
  await rename(a, "Acorn");
  await a.getByText("Offline · saved here").waitFor();
  assert.equal(await first(a), "pidgey");
  assert.equal((await sheet()).groups[0].members[0].name, "Acorn");
  await named(b, "Pip");
  await a.context().setOffline(false);
  await named(b, "Acorn");
  await synced(a);
  await a.getByRole("button", { name: "Sort by species" }).click();
  const box = a.locator('#picker [data-location="0"] .slots');
  await party(a).first().dragTo(box);
  await b.locator('#picker [data-location="0"] [data-member=bulbasaur]').waitFor();
  await synced(a);
  assert.equal(await a.locator("#name").inputValue(), "Fern");
  assert.equal((await sheet()).groups[1].members[0].id, "bulbasaur");
  await a.evaluate(() => window.nuzlocke.v1.undo());
  await synced(a);
  assert.equal(await first(a), "bulbasaur");
  assert.equal(await first(b), "pidgey");
  assert.deepEqual(await a.evaluate(() => {
    const api = window.nuzlocke.v1;
    const errors = [null, { extra: true }, { by: "item" }, { direction: "desc" }].map((input) => {
      try { api.spreadsheet(input); } catch (error) { return error.status; }
    });
    return [errors, api.spreadsheet().sort, api.spreadsheet({}).sort];
  }), [[400, 400, 422, 422], { by: "species", direction: "asc" }, null]);
  assert.equal(await first(a), "pidgey");
});

test("spreadsheet keeps 300 catches in their boxes at narrow and wide sizes", async (t) => {
  const { encodeSave } = await import("../src/save.ts");
  const p = await (await fixture(t)).page();
  const reserve = crypto.randomUUID();
  const members = Array.from({ length: 300 }, (_, i) => ({
    id: crypto.randomUUID(), species: i % 2 ? "Pikachu" : "Eevee",
    name: "Catch " + (300 - i), level: (i * 43) % 255 + 1, slot: 0,
    ...(i % 3 ? {} : { box: reserve }),
  }));
  const file = encodeSave({
    title: "Long roster", game: "red", members, activity: [],
    boxes: [{ id: "0", name: "Box 1" }, { id: reserve, name: "Reserve" }],
  });
  await p.evaluate((data) => {
    const api = window.nuzlocke.v1;
    api.importRun(new Uint8Array(data));
    api.spreadsheet({ by: "level" });
  }, [...file]);
  await synced(p);
  const check = async (order) => {
    const actual = await p.locator("#picker .slots").evaluateAll((groups) =>
      groups.map((group) => [...group.children].map((row) => row.dataset.member)),
    );
    const ids = (box) => members.filter((m) => m.box === box)
      .sort((a, b) => order * (a.level - b.level)).map((m) => m.id);
    assert.deepEqual(actual, [[], ids(undefined), ids(reserve)]);
  };
  await check(1);
  await p.getByRole("button", { name: "Sort by level" }).click();
  await check(-1);
  for (const width of [1440, 320]) {
    await p.setViewportSize({ width, height: 850 });
    if (width === 1440) await p.getByRole("separator", { name: "Pokémon details" }).press("Home");
    await p.emulateMedia({ colorScheme: width === 320 ? "dark" : "light" });
    assert.ok(await p.locator("#details").evaluate((panel) =>
      [panel, ...panel.querySelectorAll("#sheet-sort, #sheet-sort button, #picker, #picker button")]
        .every((el) => el.scrollWidth <= el.clientWidth),
    ));
  }
  await p.getByRole("button", { name: "Restore original order" }).click();
  await check(0);
});

test("evolve updates the portrait, box sprite, branch and custom choices across clients", async t => {
  const f = await fixture(t);
  const p = await f.page(), b = await f.page();
  const choose = async species => {
    await p.locator("#pokemon-results").getByRole("button", { name: species, exact: true }).click();
    await synced(p);
  };
  await p.locator("#evolve").click();
  assert.ok(await p.locator("#pokemon-dialog").isHidden());
  assert.equal(await p.locator("#species").innerText(), "Pidgeotto");
  await b.locator("#picker [data-species=Pidgeotto]").waitFor();
  assert.equal(await p.locator("#profile [name=number]").count(), 0);
  for (const page of [p, b]) assert.equal(await page.locator("#member-dex").innerText(), "#017");
  await named(p, "Pip");
  await level(p, 3);
  await p.locator("#add-pokemon").click();
  await p.getByRole("searchbox").fill("Eevee");
  await choose("Eevee");
  assert.equal(await p.locator("#member-types").innerText(), "Normal");
  assert.equal(await p.locator('#profile [name=type2]').evaluate(el => el.placeholder), "");
  await p.locator("#evolve").click();
  const branches = p.getByRole("menu", {name:"Evolutions"});
  assert.ok(await p.locator("#pokemon-dialog").isHidden());
  assert.equal(await branches.getByRole("menuitem").count(), 8);
  await branches.getByRole("menuitem", {name:"Vaporeon"}).click();
  await synced(p);
  await named(p, "Vaporeon");
  assert.equal(await p.locator("#member-types").innerText(), "Water");
  assert.equal(await p.locator("#slot").inputValue(), "0");
  const evolve = p.locator("#evolve");
  assert.ok(await evolve.isHidden());
  await p.locator('#picker [data-species=Pidgeotto]').click();
  await evolve.click();
  assert.equal(await p.locator("#species").innerText(), "Pidgeot");
  assert.ok(await evolve.isHidden());
  await p.locator('#picker [data-species=Vaporeon]').click();
  const species = p.locator('#profile [name=species]');
  await species.fill("Mewtwo");
  await species.press("Enter");
  assert.ok(await evolve.isHidden());
  await b.locator('#picker [data-location="0"] [data-species=Mewtwo]').waitFor();
  assert.equal(await p.locator("#member-dex").innerText(), "#150");
  await species.fill("CustomMon");
  await species.press("Enter");
  assert.ok(await p.locator("#member-dex").isHidden());
  await synced(p);
  await p.reload();
  await synced(p);
  assert.equal(await p.locator("#species").innerText(), "Pidgeot");
  assert.ok(await evolve.isHidden());
});

test("guided Red follows a starter, offline encounter, gym death and portable journal", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  await openLibrary(p);
  await p.locator("#create-run").click();
  await p.locator('#game-results [data-game="red"]').click();
  assert.equal(await p.locator("#starters button").count(), 3);
  await titleRun(p, "Kanto");
  await synced(p);
  assert.equal(await p.locator("#picker [data-species]").count(), 0);
  assert.ok(await p.locator("#member-form").isHidden());
  await p.getByRole("button", { name: "Choose Charmander", exact: true }).click();
  await named(p, "Charmander");
  await level(p, 5);
  await synced(p);
  assert.equal(await p.locator("#stop").inputValue(), "Rival · Lab");
  assert.match(await p.locator("#stage-info").innerText(), /Squirtle/);
  const save = p.locator("#event-dialog [type=submit]");
  await p.locator("#fight").click();
  await save.click();
  await synced(p);
  assert.equal(await p.locator("#stop").inputValue(), "Route 1");
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await p.getByLabel("Pidgey encounter level").selectOption("3");
  await p.getByRole("button", { name: "Catch Pidgey", exact: true }).click();
  await named(p, "Pidgey");
  await level(p, 3);
  assert.equal(await p.locator('#profile [name="met"]').getAttribute("placeholder"), "Route 1");
  assert.equal(await p.locator('#profile [name="metLevel"]').getAttribute("placeholder"), "3");
  await p.getByText("Offline · saved here").waitFor();
  await p.reload();
  await p.locator("#picker [data-species=Pidgey]").waitFor();
  await p.locator("#badges button").first().click();
  assert.match(await p.locator("#stage-info").innerText(), /Onix/);
  await p.locator("#fight").click();
  await p.locator("#fallen label").filter({ hasText: "Pidgey" }).locator("input").check();
  await p.locator("#event-note").fill("Critical hit");
  await save.click();
  const dead = p.locator("#picker [aria-label=Dead] [data-species=Pidgey]");
  await dead.waitFor();
  await p.getByText("Offline · saved here").waitFor();
  await p.context().setOffline(false);
  await synced(p);
  const pending = p.waitForEvent("download");
  await p.locator("#menu-button").click();
  await p.locator("#export-run").click();
  const buffer = await readFile(await (await pending).path());
  const chooser = p.waitForEvent("filechooser");
  await p.locator("#menu-button").click();
  await p.locator("#import-run").click();
  await (await chooser).setFiles({ name: "red.nuz", mimeType: "application/octet-stream", buffer });
  await titleRun(p, "Restored Red");
  await synced(p);
  await p.reload();
  await synced(p);
  await dead.waitFor();
  assert.match(await p.locator("#next-cap").innerText(), /Misty Lv. 21/);
  assert.equal(await p.locator("#badges [data-earned=true]").count(), 1);
  assert.equal(await p.locator("#journey-log [role=listitem]").count(), 4);
  assert.match(await p.locator("#journey-log").innerText(), /Boulder Badge\s+Died · Pidgey\s+Critical hit/);
});

test("guided Red preserves both players' catches when the same route is claimed offline", async (t) => {
  const f = await fixture(t);
  const a = await f.page(), b = await f.page();
  await a.context().setOffline(true);
  await a.getByText("Offline", { exact: true }).waitFor();
  await a.locator("#stop").selectOption("Route 1");
  await a.getByRole("button", { name: "Catch Pidgey", exact: true }).click();
  await rename(a, "Falcon");
  await a.getByText("Offline · saved here").waitFor();
  await b.locator("#stop").selectOption("Route 1");
  await b.getByRole("button", { name: "Catch Rattata", exact: true }).click();
  await synced(b);
  await a.context().setOffline(false);
  await a.locator("#mine").filter({ hasText: "Keep in box" }).click();
  await synced(a);
  await b.locator('#picker [aria-label="Box 1"] [data-species=Pidgey]').click();
  await named(b, "Falcon");
  assert.equal(await b.locator("#journey-log [role=listitem]").count(), 1);
  assert.match(await b.locator("#journey-log").innerText(), /Rattata/);
});

test("guided Red handles mobile onboarding, misses, optional battles and notes", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  await p.setViewportSize({ width: 375, height: 800 });
  await openLibrary(p);
  await p.locator("#create-run").click();
  await p.locator('#game-results [data-game="red"]').click();
  await p.locator('#starters [aria-label="Squirtle"]').click();
  await titleRun(p, "Turtle");
  await synced(p);
  await named(p, "Squirtle");
  assert.match(await p.locator("#stage-info").innerText(), /Bulbasaur/);
  await p.locator("#skip").click();
  await p.getByRole("button", { name: "Missed encounter" }).click();
  await p.locator("#fight").click();
  await p.locator("#opponent").fill("Youngster");
  await p.locator("#outcome").selectOption("loss");
  await p.locator("#event-note").fill("Picked up a Potion");
  await p.locator("#event-dialog [type=submit]").click();
  await synced(p);
  await p.reload();
  await synced(p);
  assert.equal(await p.locator("#stop").inputValue(), "Route 22");
  const journal = await p.locator("#journey-log").innerText();
  assert.match(journal, /Lost · Youngster/);
  assert.match(journal, /Picked up a Potion/);
  await p.locator("#journey-log").getByText("Route 1", { exact: true }).click();
  assert.match(await p.locator("#stage-info").innerText(), /Missed encounter/);
  assert.equal(await p.locator("#stage-info .choices").count(), 0);
});

test("individual death causes sync from the fight and can be corrected in details", async (t) => {
  const f = await fixture(t);
  const a = await f.page(), b = await f.page();
  await a.setViewportSize({ width: 320, height: 640 });
  await a.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await a.context().setOffline(true);
  await a.getByText("Offline", { exact: true }).waitFor();
  await a.locator("#stop").selectOption("Brock");
  await a.locator("#fight").click();
  const check = (name) => a.getByRole("checkbox", { name });
  assert.equal(await a.locator("#fallen > input:visible").count(), 0);
  await check(/Pip/).check();
  await a.getByLabel(/Cause of death for Pip/).fill("Bide");
  await check(/Fern/).check();
  await a.getByLabel(/Cause of death for Fern/).fill("Critical hit");
  await check(/Watt/).check();
  await a.getByLabel(/Cause of death for Watt/).fill("Ignore");
  await check(/Watt/).uncheck();
  await a.locator("#event-note").fill("Last potion");
  await a.locator("#event-dialog [type=submit]").click();
  await a.getByText("Offline · saved here").waitFor();
  await a.reload();
  await a.locator("#journey-log").getByText(/Pip — Bide/).waitFor();
  assert.doesNotMatch(await a.locator("#journey-log").innerText(), /Ignore|Watt/);
  await a.locator("#picker [data-member=pidgey]").click();
  assert.equal(await a.locator("#cause").inputValue(), "Bide");
  await a.locator("#cause").fill("Onix used Bide");
  await a.locator("#cause").press("Enter");
  await a.getByText("Offline · saved here").waitFor();
  await a.context().setOffline(false);
  await synced(a);
  await b.locator("#journey-log").getByText(/Pip — Onix used Bide/).waitFor();
  assert.match(await b.locator("#journey-log").innerText(), /Fern — Critical hit\s+Last potion/);
  await b.locator("#picker [data-member=bulbasaur]").click();
  assert.equal(await b.locator("#cause").inputValue(), "Critical hit");
  await b.locator("#cause").fill("");
  await b.locator("#cause").press("Enter");
  await synced(b);
  await a.waitForFunction(() => !document.querySelector("#journey-log").innerText.includes("Critical hit"));
  assert.match(await a.locator("#journey-log").innerText(), /Pip — Onix used Bide/);
  await b.locator("#picker [data-member=pikachu]").click();
  assert.ok(await b.locator("#cause").isHidden());
  await b.locator("#slot").selectOption({ label: "Dead" });
  await b.locator("#cause").fill("Poison on Route 3");
  await b.locator("#cause").press("Enter");
  await synced(b);
  await a.locator("#journey-log").getByText(/Watt — Poison on Route 3/).waitFor();
  assert.equal(await a.locator("#stop").inputValue(), "Route 3");
});

test("editor controls and all version tints keep readable contrast in both themes", async (t) => {
  const { games } = await import("../src/games.ts");
  const { contrastRatio } = await import("../src/utils/color.ts");
  const p = await (await fixture(t)).page();
  await p.locator("#stop").selectOption("Brock");
  for (const colorScheme of ["light", "dark"]) {
    await p.emulateMedia({ colorScheme });
    const { controls, versions, surface } = await p.evaluate((colors) => {
      const ctx = document.createElement("canvas").getContext("2d");
      function hex(css) {
        ctx.fillStyle = css;
        ctx.fillRect(0, 0, 1, 1);
        return "#" + Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3))
          .map((c) => c.toString(16).padStart(2, "0")).join("");
      }
      function read(el) {
        const css = getComputedStyle(el);
        return [css.backgroundColor, css.color, css.borderColor].map(hex);
      }
      const controls = ["#menu-button", "#run-link", "#add-pokemon", "#sheet", "#evolve",
        "#level", "#stop", "#fight"].map((s) => read(document.querySelector(s)));
      const game = document.querySelector("#game-version");
      const original = game.style.getPropertyValue("--game");
      const versions = colors.map((color) => {
        game.style.setProperty("--game", color);
        return read(game);
      });
      game.style.setProperty("--game", original);
      return { controls, versions, surface: read(document.documentElement)[0] };
    }, Object.values(games).map((game) => game.color));
    for (const [fill, ink] of [...controls, ...versions])
      assert.ok(contrastRatio(fill, ink) >= 4.5, colorScheme + " " + fill + " / " + ink);
    for (const [, , edge] of versions) assert.ok(contrastRatio(edge, surface) >= 3);
    assert.equal(controls[2][0], controls[7][0]);
    assert.notEqual(controls[2][0], controls[3][0]);
  }
});

test("header theme choices follow Settings, sync across tabs and fit mobile", async (t) => {
  const p = await (await fixture(t)).page();
  const popup = p.waitForEvent("popup");
  await p.evaluate(() => { window.open(location.href, "_blank"); });
  const other = await popup;
  await synced(other);
  const trigger = p.locator("#theme-button");
  const options = p.locator("#theme-options");
  const selected = (theme) => options.getByRole("button", { name: theme, pressed: true });
  await trigger.press("Enter");
  await selected("System").waitFor();
  await p.keyboard.press("Tab");
  await p.keyboard.press("Enter");
  await other.getByRole("button", { name: "Theme · Light" }).waitFor();
  assert.ok(await options.isHidden());
  assert.equal(await p.locator("#theme").inputValue(), "light");
  await p.reload();
  await synced(p);
  await p.setViewportSize({ width: 320, height: 700 });
  await trigger.click();
  await selected("Light").waitFor();
  assert.ok(await options.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return rect.left >= 0 && rect.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth;
  }));
  await options.getByRole("button", { name: "Dark" }).click();
  await other.getByRole("button", { name: "Theme · Dark" }).waitFor();
  await p.locator("#menu-button").click();
  await p.locator("#open-settings").click();
  assert.equal(await p.locator("#theme").inputValue(), "dark");
  await p.locator("#theme").selectOption("light");
  await p.keyboard.press("Escape");
  await trigger.click();
  await selected("Dark").waitFor();
  await options.getByRole("button", { name: "System" }).click();
  await other.getByRole("button", { name: "Theme · System" }).waitFor();
  assert.equal(await p.evaluate(() => localStorage.getItem("nuzlocke-theme")), null);
  await p.emulateMedia({ colorScheme: "dark" });
  assert.equal(await p.locator("html").evaluate((el) => getComputedStyle(el).backgroundColor), "rgb(0, 0, 0)");
});

test("Red shows the matching VS sprite for every battle offline and in the journal", async (t) => {
  const p = await (await fixture(t)).page();
  const { trainers } = await import("../src/red/journey.ts");
  const expected = {
    "Rival · Lab": "rival1",
    "Rival · Route 22": "rival1",
    "Rival · Cerulean": "rival1",
    "Rival · S.S. Anne": "rival2",
    "Rival · Tower": "rival2",
    "Rival · Silph Co.": "rival2",
    "Rival · Route 22 rematch": "rival2",
    Champion: "rival3",
    "Giovanni · Hideout": "giovanni",
    "Giovanni · Silph Co.": "giovanni",
    "Lt. Surge": "lt.surge",
  };
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.reload();
  await p.getByText("Offline", { exact: true }).waitFor();
  const step = p.locator("#stop");
  await p.getByRole("separator", { name: "Run timeline" }).press("Home");
  const portrait = p.locator("#stage-info .trainer-sprite");
  for (const name of Object.keys(trainers)) {
    await step.selectOption(name);
    const bytes = await portrait.evaluate(async (img) => {
      await img.decode();
      return Array.from(new Uint8Array(await (await fetch(img.currentSrc)).arrayBuffer()));
    });
    const key = expected[name] ?? name.toLowerCase();
    assert.deepEqual(Buffer.from(bytes), await readFile("src/red/trainers/" + key + ".png"), name);
    assert.ok(await p.locator(".matchup").evaluate(el => el.scrollWidth <= el.clientWidth));
  }
  await step.selectOption("Route 1");
  assert.equal(await portrait.count(), 0);
  await step.selectOption("Brock");
  assert.ok(await p.locator("#fight").evaluate(el => el.scrollWidth <= el.clientWidth));
  const brock = await portrait.getAttribute("src");
  await p.locator("#fight").click();
  await p.locator("#event-dialog [type=submit]").click();
  assert.equal(await p.locator("#journey-log .trainer-sprite").getAttribute("src"), brock);
  await p.locator("#journey-log button").first().click();
  assert.equal(await portrait.getAttribute("src"), brock);
  await p.locator("#fight").click();
  await p.locator("#opponent").fill("Hiker");
  await p.locator("#event-dialog [type=submit]").click();
  assert.equal(await p.locator("#journey-log .trainer-sprite").count(), 1);
});

test("Pokémon details accept ROM hacks, custom sprites and portable notes", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const field = name => p.locator('#profile [name="' + name + '"]');
  const edit = async (name, value) => {
    await field(name).fill(value);
    await field(name).press("Enter");
  };
  const panel = name => p.getByRole("tab", {name, exact:true});
  await p.locator("#slot").selectOption("0");
  await p.locator("#add-pokemon").click();
  await p.getByRole("searchbox").fill("Firfinch");
  await p.locator("#custom-species").click();
  await named(p, "Firfinch");
  assert.ok(await p.locator("#evolve").isHidden());
  await p.locator("#level").fill("156");
  await p.locator("#level").press("Enter");
  await p.getByRole("img", { name: /Firfinch Lv. 156/ }).waitFor();
  assert.equal(await panel("Info").getAttribute("aria-selected"), "true");
  await edit("type1","Sound");
  await edit("sprite","Pidgey");
  const icon = p.locator("#member-icon");
  const base = await icon.getAttribute("src");
  await field("shiny").check();
  assert.notEqual(await icon.getAttribute("src"), base);
  assert.match(await p.locator("#member-types").innerText(), /Sound.*Shiny/);
  await panel("Battle").click();
  await edit("ability","Songbird");
  await p.locator("#move-input").fill("Echo Storm");
  await p.locator("#move-input").press("Enter");
  await panel("Stats").click();
  await edit("SpA EV","450");
  await panel("Met").click();
  await edit("met","Echo Falls");
  await panel("Run").click();
  await field("hidden").check();
  await p.waitForFunction(() => !document.querySelector("canvas").ariaLabel.includes("Firfinch"));
  await field("hidden").uncheck();
  await field("notes").fill("Win #1\nA storm!");
  await field("notes").press("Control+s");
  await synced(p);
  for (const width of [1280, 320]) {
    await p.setViewportSize({width,height:780});
    assert.ok(await p.locator("#details").evaluate(el => el.scrollWidth <= el.clientWidth));
  }
  await p.locator("#picker [data-member=pidgey]").click();
  assert.equal(await field("ability").inputValue(), "");
  await p.locator("#picker [data-species=Firfinch]").click();
  assert.equal(await field("ability").inputValue(), "Songbird");
  const pending = p.waitForEvent("download");
  await p.locator("#menu-button").click();
  await p.locator("#export-run").click();
  const buffer = await readFile(await (await pending).path());
  assert.equal(buffer[4],6);
  const chooser = p.waitForEvent("filechooser");
  await p.locator("#menu-button").click();
  await p.locator("#import-run").click();
  await (await chooser).setFiles({name:"test.nuz",mimeType:"application/octet-stream",buffer});
  await titleRun(p,"Hack");
  await synced(p);
  await p.reload();
  await synced(p);
  await named(p,"Firfinch");
  assert.equal(await field("notes").inputValue(),"Win #1\nA storm!");
  assert.equal(await field("SpA EV").inputValue(),"450");
  assert.deepEqual(await p.locator(".move-name-button").allTextContents(), ["Echo Storm"]);
  assert.equal(await field("met").inputValue(),"Echo Falls");
  assert.ok(await field("shiny").isChecked());
});

test("Pokémon details preserve offline drafts, merge different moves and resolve conflicts", async t => {
  const f = await fixture(t);
  const a = await f.page(), b = await f.page();
  const moves = page => page.locator(".move-name-button");
  const input = page => page.locator("#move-input");
  const edit = (page,name) => page.getByRole("button",{name:"Edit "+name,exact:true});
  for (const page of [a,b]) await page.getByRole("tab", {name:"Battle"}).click();
  await input(a).fill("Ember, Peck");
  await input(a).press("Enter");
  await edit(b,"Peck").waitFor();
  await a.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await a.context().setOffline(true);
  await a.getByText("Offline",{exact:true}).waitFor();
  await edit(a,"Ember").click();
  await input(a).fill("Sunray");
  await input(a).press("Enter");
  await a.getByText("Offline · saved here").waitFor();
  await a.reload();
  await a.getByRole("tab", {name:"Battle"}).click();
  assert.deepEqual(await moves(a).allTextContents(), ["Sunray","Peck"]);
  await edit(b,"Peck").click();
  await input(b).fill("Gust");
  await input(b).press("Enter");
  await synced(b);
  await a.context().setOffline(false);
  await synced(a);
  await edit(b,"Sunray").waitFor();
  assert.deepEqual(await moves(a).allTextContents(), ["Sunray","Gust"]);
  await edit(a,"Sunray").click();
  await input(a).fill("Draft");
  await edit(b,"Sunray").click();
  await input(b).fill("Shared");
  await input(b).press("Enter");
  await edit(a,"Shared").waitFor();
  await input(a).press("Enter");
  await a.locator("#conflict").getByText(/Moves.*Shared.*Draft/).waitFor();
  await a.locator("#mine").click();
  await edit(b,"Draft").waitFor();
});

test("compact Pokémon tabs navigate by keyboard and fit narrow and wide sidebars", async (t) => {
  const p = await (await fixture(t)).page();
  const sidebar = p.locator("#details");
  await p.setViewportSize({width:1280,height:900});
  assert.equal((await sidebar.boundingBox()).width,314);
  const heading = p.locator(".member-heading");
  assert.equal((await heading.boundingBox()).width,314);
  const tabs = p.locator("#profile").getByRole("tab");
  await tabs.first().press("ArrowRight");
  await p.getByRole("tabpanel",{name:"Battle"}).waitFor();
  await tabs.nth(1).press("End");
  await p.getByRole("tabpanel",{name:"Run"}).waitFor();
  await tabs.last().press("ArrowRight");
  await p.getByRole("tabpanel",{name:"Info"}).waitFor();
  await p.getByRole("separator", { name: "Pokémon details" }).press("Home");
  for (const width of [1280,320]) {
    await p.setViewportSize({width,height:760});
    for (const tab of await tabs.all()) {
      await tab.click();
      assert.equal(await p.locator("#profile").getByRole("tabpanel").count(),1);
      assert.ok(await tab.locator('svg[aria-hidden="true"]').isVisible());
      assert.ok(await tab.evaluate(el => el.scrollWidth <= el.clientWidth));
      assert.ok(await sidebar.evaluate(el=>el.scrollWidth <= el.clientWidth));
    }
  }
});

test("Pokémon tabs keep their position at the bottom of a scrolled sidebar", async (t) => {
  const p = await (await fixture(t)).page();
  const panel = p.locator("#details");
  const tab = name => p.getByRole("tab", { name, exact: true });
  const position = () => panel.evaluate(el => [
    el.scrollTop, window.scrollY, el.querySelector('#profile [role="tablist"]').getBoundingClientRect().top,
  ]);
  for (const width of [1280, 375]) {
    await p.setViewportSize({ width, height: 680 });
    if (width === 375) {
      // A vertically resized mobile sidebar scrolls independently of the page.
      await p.locator('.splitter[aria-controls="details"][aria-orientation="horizontal"]').waitFor();
      await p.getByRole("separator", { name: "Pokémon details" }).press("Home");
      await p.getByRole("separator", { name: "Pokémon details" }).press("ArrowDown");
      await panel.evaluate(el => el.scrollIntoView({ block: "center" }));
    }
    await tab("Run").click();
    if (width === 1280) await panel.evaluate(el => { el.scrollTop = el.scrollHeight; });
    else await tab("Run").evaluate(el => el.scrollIntoView({ block: "center" }));
    const start = await position();
    assert.ok(start[0] > 0);
    for (const name of ["Info", "Battle", "Stats", "Met", "Run"]) {
      await tab(name).click();
      assert.deepEqual(await position(), start, name);
    }
    await p.keyboard.press("Home");
    await p.getByRole("tabpanel", { name: "Info" }).waitFor();
    assert.deepEqual(await position(), start);
    await p.keyboard.press("Tab");
    assert.ok(await p.locator('[name="species"]').evaluate(el => el === document.activeElement));
  }
});

test("Pokémon fields show local sprites offline and leave custom values alone", async (t) => {
  const p = await (await fixture(t)).page();
  const tab = name => p.getByRole("tab", { name, exact: true }).click();
  const field = key => p.locator('#profile [name="' + key + '"]');
  const preview = key => field(key).locator("..").locator("img");
  const select = async (key, name) => {
    await field(key).fill(name);
    const option = p.getByRole("option", { name, exact: true });
    const src = await option.locator("img").evaluate(async img => {
      await img.decode();
      return img.src;
    });
    await option.click();
    if (key !== "badges") {
      await preview(key).waitFor();
      assert.equal(await preview(key).evaluate(img => img.src), src);
    }
  };
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await tab("Battle");
  await select("item", "Leftovers");
  const icons = new Set();
  for (const type of ["Fire", "Stellar", "Shadow"]) {
    await select("teraType", type);
    const icon = await preview("teraType").evaluate(async (img) => {
      await img.decode();
      return { src: img.src, size: [img.naturalWidth, img.naturalHeight] };
    });
    assert.deepEqual(icon.size, [60, 60]);
    icons.add(icon.src);
  }
  assert.equal(icons.size, 3);
  await field("item").fill("Custom snack");
  await field("item").press("Enter");
  assert.ok(await preview("item").isHidden());
  assert.equal(await field("item").inputValue(), "Custom snack");
  await tab("Met");
  await select("ball", "Poké Ball");
  await select("method", "Fishing");
  await tab("Run");
  await select("badges", "Boulder Badge");
  await p.getByText("Offline · saved here").waitFor();
  await p.reload();
  await tab("Battle");
  assert.equal(await field("teraType").inputValue(), "Shadow");
  await preview("teraType").evaluate(img => img.decode());
  await tab("Met");
  await preview("ball").evaluate(img => img.decode());
  assert.ok(await preview("ball").isVisible());
});

test("autocomplete ranks offline results, respects drafts and reuses custom values", async (t) => {
  const p = await (await fixture(t)).page();
  const fields = key => p.locator('#profile [name="' + key + '"]');
  const tab = name => p.getByRole("tab", { name, exact:true }).click();
  const list = p.getByRole("listbox");
  const option = name => list.getByRole("option", {name,exact:true});
  const select = async (key, query, value) => {
    const field = fields(key);
    await field.fill(query);
    await option(value).click();
    assert.equal(await field.inputValue(), value);
    assert.equal(await field.getAttribute("aria-expanded"),"false");
  };
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline",{exact:true}).waitFor();
  const species = fields("species");
  await species.fill("#0025");
  assert.equal(await list.getByRole("option").first().getAttribute("aria-label"), "Pikachu");
  await option("Pikachu").locator("img").waitFor();
  await species.press("ArrowDown");
  assert.equal(await species.getAttribute("aria-activedescendant"),await option("Pikachu").getAttribute("id"));
  await species.press("Enter");
  assert.equal(await p.locator("#species").innerText(),"Pikachu");
  assert.equal(await p.locator("#member-dex").innerText(), "#025");
  await fields("type1").fill("Sound");
  await fields("type1").press("Enter");
  await tab("Battle");
  await select("ability","overgr","Overgrow");
  await select("item","leftov","Leftovers");
  await select("nature","moD","Modest");
  await select("teraType","sou","Sound");
  const first = p.locator("#move-input");
  await first.fill("thun");
  await first.press("Escape");
  assert.equal(await first.inputValue(),"thun");
  assert.ok(await list.isHidden());
  await first.press("Escape");
  assert.equal(await first.inputValue(),"");
  await first.fill("Thunder");
  await first.press("ArrowDown");
  await first.press("Tab");
  const tags = p.locator(".move-name-button");
  assert.deepEqual(await tags.allTextContents(), ["Thunder"]);
  await first.fill("Moon Crash");
  await first.press("Enter");
  // Suggestions must survive scrolling a focused field into view.
  await p.setViewportSize({ width: 1280, height: 600 });
  await p.locator("#details").evaluate(panel => { panel.scrollTop = 0; });
  await first.fill("thundErb");
  const rect = await first.boundingBox();
  assert.ok(rect.y >= 0 && rect.y + rect.height <= 601);
  await option("Thunderbolt").click();
  assert.deepEqual(await tags.allTextContents(), ["Thunder","Moon Crash","Thunderbolt"]);
  await p.locator("#picker [data-member=bulbasaur]").click();
  await first.fill("mooncr");
  await option("Moon Crash").click();
  await tab("Stats");
  await select("HP IV","3","31");
  await tab("Met");
  await select("ball","poke b","Poké Ball");
  await select("met","mtmoon","Mt. Moon");
  await tab("Run");
  await select("linkedTo","pika","Pip");
  await select("badges","bould","Boulder Badge");
  await p.getByText("Offline · saved here").waitFor();
  await p.reload();
  await p.locator('#picker [data-member=bulbasaur]').click();
  assert.deepEqual(await tags.allTextContents(), ["Moon Crash"]);
  assert.equal(await fields("linkedTo").inputValue(),"Pip");
});

test("autocomplete stays visible on a phone and accepts touch selection", async (t) => {
  const p = await (await fixture(t)).page();
  await p.setViewportSize({width:320,height:640});
  const session = await p.context().newCDPSession(p);
  await session.send("Emulation.setTouchEmulationEnabled", {enabled:true});
  await p.getByRole("tab", {name:"Battle"}).click();
  const input = p.locator("#move-input");
  await input.fill("thunderb");
  const popup = p.getByRole("listbox");
  const bounds = await popup.boundingBox();
  assert.ok(bounds.x>=0 && bounds.y>=0 && bounds.x+bounds.width<=320 && bounds.y+bounds.height<=640);
  const item = await popup.getByRole("option",{name:"Thunderbolt",exact:true}).boundingBox();
  await session.send("Input.dispatchTouchEvent", {type:"touchStart",touchPoints:[{x:item.x+20,y:item.y+15}]});
  await session.send("Input.dispatchTouchEvent", {type:"touchEnd",touchPoints:[]});
  await popup.waitFor({state:"hidden"});
  assert.equal(await input.inputValue(),"");
  assert.deepEqual(await p.locator(".move-name-button").allTextContents(), ["Thunderbolt"]);
  await synced(p);
});

test("Add box creates independent empty boxes online and offline before the first catch", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const other = await f.page();
  const add = p.getByRole("button", { name: "Add box", exact: true });
  const input = p.getByLabel("Box name");
  const box = (page, name) => page.locator("#picker").getByRole("group", { name, exact: true });
  await add.click();
  assert.equal(await input.inputValue(), "Box 2");
  assert.ok(await p.locator("#roster-panel #box-form").isVisible());
  assert.equal(await p.locator("dialog[open]").count(),0);
  await p.locator("#box-background").selectOption("url");
  await p.locator("#box-url").fill("javascript:bad");
  await input.press("Enter");
  assert.ok(await p.locator("#box-url").evaluate(el => !el.validity.valid));
  await p.locator("#box-background").selectOption("sky");
  await input.fill("box 1");
  await input.press("Enter");
  assert.ok(await input.evaluate(el => !el.validity.valid));
  await input.fill("Champs");
  await p.getByRole("button", { name: "Create box", exact: true }).click();
  await box(other, "Champs").waitFor();
  assert.equal(await box(other, "Champs").locator("button").count(), 0);
  await named(p, "Pip");
  assert.equal(await p.locator("#slot").inputValue(), "party");
  await p.locator("#picker [data-member=pidgey]").dragTo(box(p, "Champs").locator(".slots"));
  await box(other, "Champs").locator("[data-member=pidgey]").waitFor();
  await openLibrary(p);
  await p.locator("#create-run").click();
  await p.locator('#game-results [data-game="red"]').click();
  await titleRun(p, "Empty roster");
  await synced(p);
  await p.setViewportSize({ width: 320, height: 700 });
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", {exact:true}).waitFor();
  await add.click();
  await input.press("Escape");
  assert.equal(await box(p,"Box 2").count(), 0);
  await add.click();
  await input.press("Enter");
  await p.getByText("Offline · saved here").waitFor();
  await p.reload();
  await box(p, "Box 2").waitFor();
  assert.equal(await p.locator("#picker button").count(), 0);
  await p.context().setOffline(false);
  await synced(p);
  await p.locator("#add-pokemon").click();
  await p.getByLabel("Add to").selectOption({label:"Box 2"});
  await p.getByRole("searchbox").fill("Eevee");
  await p.getByRole("searchbox").press("Enter");
  await box(p,"Box 2").locator("[data-species=Eevee]").waitFor();
});

test("quick evolution handles branches offline, keyboard cancellation and shared edits", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const b = await f.page();
  const evolve = p.locator("#evolve");
  const menu = p.getByRole("menu",{name:"Evolutions"});
  await p.setViewportSize({width:320,height:640});
  await p.locator("#profile [name=species]").fill("Ralts");
  await p.locator("#profile [name=species]").press("Enter");
  await synced(p);
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline",{exact:true}).waitFor();
  await evolve.click();
  assert.equal(await p.locator("#species").innerText(),"Kirlia");
  assert.ok(await menu.isHidden());
  await evolve.click();
  await menu.waitFor();
  const rect = await menu.boundingBox();
  assert.ok(rect.x >= 0 && rect.x + rect.width <= 320 && rect.y >= 0 && rect.y + rect.height <= 640);
  await p.keyboard.press("Escape");
  await menu.waitFor({state:"hidden"});
  assert.equal(await p.locator("#species").innerText(),"Kirlia");
  await evolve.press("Enter");
  await menu.waitFor();
  await p.keyboard.press("ArrowDown");
  await p.keyboard.press("Enter");
  await p.getByText("Gallade",{exact:true}).first().waitFor();
  assert.ok(await evolve.isHidden());
  await p.getByText("Offline · saved here").waitFor();
  await p.context().setOffline(false);
  await synced(p);
  await b.locator("#picker [data-species=Gallade]").waitFor();
  await named(b,"Pip");
  await level(b,3);
});

test("roster container queries reflow fields and boxes without changing the viewport", async (t) => {
  const p = await (await fixture(t)).page();
  await p.setViewportSize({width:1440,height:980});
  await p.locator("#add-box").click();
  await p.getByLabel("Box name").fill("Dead");
  await p.getByLabel("Box name").press("Enter");
  await p.locator("#slot").selectOption({label:"Dead"});
  await p.locator('#profile [name="species"]').fill("Eevee");
  await p.locator('#profile [name="species"]').press("Enter");
  const handle = p.getByRole("separator", {name:"Pokémon details"});
  const bounds = selector => p.locator(selector).boundingBox();
  const row = async (one, two) => Math.abs((await bounds(one)).y - (await bounds(two)).y) < 2;
  const first = '#picker [aria-label="Box 1"]';
  const dead = '#picker [aria-label=Dead]';
  for (const wide of [true,false]) {
    await handle.press(wide ? "End" : "Home");
    assert.equal(await row(first,dead),wide);
    assert.equal(await row("#name","#level"),wide);
    const party = await bounds('#picker [data-location=party]');
    assert.equal(party.width > (await bounds(first)).width*1.9,wide);
    assert.ok(await p.locator("#evolve").evaluate(el => el.scrollHeight<=el.clientHeight));
    await p.getByRole("tab",{name:"Battle"}).click();
    assert.ok(Math.abs((await bounds('#profile .moves')).width - (await bounds('#profile')).width) < 2);
    await p.getByRole("tab",{name:"Stats"}).click();
    assert.equal(await row('[name="HP IV"]','[name="SpA IV"]'),wide);
    assert.ok(await p.locator("#details").evaluate(el => el.scrollWidth === el.clientWidth));
    await p.locator("#sheet").click();
    assert.ok(!await row(first,dead));
    await p.locator("#sheet").click();
  }
  await handle.press("End");
  await p.locator(dead + " [data-member=pidgey]").dragTo(p.locator(first + " .slots"));
  await p.locator(first + " [data-member=pidgey]").waitFor();
  await synced(p);
});

test("custom games start empty, reuse their base and roster, and export their rules", async t => {
  const p = await (await fixture(t)).page();
  const tab = name => p.getByRole("tab", { name, exact: true });
  const click = id => p.locator("#" + id).click();
  await p.setViewportSize({ width: 320, height: 720 });
  await openLibrary(p);
  await click("create-run");
  await p.locator("#game-search").fill("Radical Red");
  await p.getByRole("button", { name: "Add “Radical Red”" }).waitFor();
  await p.locator("#game-search").press("Enter");
  assert.equal(await p.locator("#custom-name").inputValue(), "Radical Red");
  await p.getByLabel("Base game").selectOption("firered");
  await p.getByLabel("Roster generation").selectOption("9");
  await p.locator("#custom-game .primary").click();
  assert.equal(await p.locator("#run-title").inputValue(), "Radical Red");
  assert.ok(await p.locator("#starters").isHidden());
  await click("confirm-run");
  await synced(p);
  assert.equal(await p.locator("#picker [data-species]").count(), 0);
  await tab("Pokémon").press("ArrowRight");
  await p.getByRole("tabpanel", { name: "Game", exact: true }).waitFor();
  assert.match(await p.locator("#game-base").innerText(), /FireRed.*Gen IX/);
  assert.ok(await p.locator("#details").evaluate(el => el.scrollWidth <= el.clientWidth));
  const dupes = p.getByLabel("Skip duplicate species");
  assert.ok(await dupes.isChecked());
  await dupes.uncheck();
  await p.getByLabel("Use level caps").check();
  await p.locator("#new-rule").fill("No gifts\nOne trade");
  await tab("Pokémon").click();
  await click("add-pokemon");
  await p.getByRole("searchbox").fill("Sprigatito");
  await p.getByRole("searchbox").press("Enter");
  await named(p, "Sprigatito");
  await tab("Met").click();
  assert.equal(await p.locator('[name=origin]').getAttribute("placeholder"), "Radical Red");
  await synced(p);
  const verify = async () => {
    await tab("Game").click();
    assert.equal(await p.locator("#game-version").innerText(), "Radical Red");
    assert.equal(await dupes.isChecked(), false);
    assert.ok(await p.getByLabel("Use level caps").isChecked());
    assert.ok(await p.getByRole("checkbox", {name:"No gifts"}).isChecked());
    assert.ok(await p.getByRole("checkbox", {name:"One trade"}).isChecked());
  };
  await openLibrary(p);
  await card(p, "Radical Red").locator(".copy").click();
  await titleRun(p, "Second attempt");
  await synced(p);
  await verify();
  await click("game-version");
  await p.locator("#generation").selectOption("9");
  assert.equal(await p.locator("#game-results [data-custom]").count(), 1);
  await click("close-games");
  const download = p.waitForEvent("download");
  await click("menu-button");
  await click("export-run");
  const path = await (await download).path();
  const chooser = p.waitForEvent("filechooser");
  await click("menu-button");
  await click("import-run");
  await (await chooser).setFiles(path);
  await titleRun(p, "Restored");
  await synced(p);
  await verify();
  await click("edit-custom-game");
  await p.locator("#roster-gen").selectOption("3");
  await p.locator("#custom-game .primary").click();
  await tab("Pokémon").click();
  await named(p, "Sprigatito");
  await click("add-pokemon");
  await p.getByRole("searchbox").fill("Sprigatito");
  assert.equal(await p.locator("#pokemon-results button").count(), 0);
  await p.getByLabel("Include Pokémon after Gen III").check();
  await p.locator("#pokemon-results button").waitFor();
});

test("offline game and rules edits survive reload, sync and resolve conflicts", async t => {
  const f = await fixture(t);
  const a = await f.page(), b = await f.page();
  for (const p of [a,b]) await p.locator("#game-tab").click();
  await a.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await a.context().setOffline(true);
  await a.getByText("Offline", { exact:true }).waitFor();
  await a.locator("#edit-custom-game").click();
  await a.locator("#custom-name").fill("Red remix");
  await a.locator("#base-game").selectOption("red");
  await a.locator("#custom-game .primary").click();
  assert.ok(await a.locator("#guide").isHidden());
  await a.getByLabel("Use level caps").check();
  await a.getByText("Offline · saved here").waitFor();
  await a.reload();
  await a.locator("#game-tab").click();
  assert.ok(await a.getByLabel("Use level caps").isChecked());
  assert.equal(await a.locator("#game-version").innerText(),"Red remix");
  await b.getByLabel("Set battle style").check();
  await synced(b);
  await a.context().setOffline(false);
  await a.locator("#conflict p").getByText(/Set battle style.*Use level caps/s).waitFor();
  await a.locator("#mine").click();
  await synced(a);
  await b.waitForFunction(() => document.querySelector("#game-version").innerText === "Red remix" &&
    [...document.querySelectorAll("#rule-options label")].some(label =>
      label.innerText.includes("Use level caps") && label.querySelector("input").checked));
  await b.locator("#game-version").click();
  await b.locator('#game-results [data-game="red"]:not([data-custom])').click();
  await b.locator("#guide").waitFor();
  assert.ok(await b.getByLabel("Use level caps").isChecked());
});

test("ruleset packages preview, cancel, apply and retain edited clauses offline", async t => {
  const f = await fixture(t);
  const p = await f.page(), other = await f.page();
  await p.setViewportSize({ width: 320, height: 720 });
  await p.locator("#game-tab").click();
  await other.locator("#game-tab").click();
  const select = p.getByLabel("Ruleset package");
  const apply = p.getByRole("button", { name: "Apply ruleset" });
  const notes = p.locator("#new-rule");
  const gift = p.getByRole("checkbox", {name:"Only one gift"});
  const dupes = p.getByLabel("Skip duplicate species");
  assert.equal(await select.inputValue(), "Classic Nuzlocke");
  assert.ok(await dupes.isChecked());
  assert.equal(await select.locator("option:not(:disabled)").count(), 13);
  await notes.fill("Only one gift");
  await notes.press("Enter");
  assert.ok(await gift.isChecked());
  await gift.uncheck();
  await notes.fill("Another");
  await notes.blur();
  await p.getByLabel("Edit rule 2").fill("Changed");
  await p.getByLabel("Edit rule 2").press("Enter");
  assert.ok(await p.getByRole("checkbox", {name:"Changed"}).isChecked());
  await p.getByLabel("Remove rule 2").click();
  await synced(p);
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await select.selectOption("Tribelocke");
  assert.match(await p.locator("#ruleset-preview").innerText(), /tribe/i);
  await p.locator("#cancel-package").click();
  assert.equal(await select.inputValue(), "Classic Nuzlocke");
  await select.selectOption("Hardcore Nuzlocke");
  await apply.click();
  for (const label of ["Use level caps", "Set battle style", "No bag items in battle"])
    assert.ok(await p.getByLabel(label).isChecked());
  assert.ok(!await gift.isChecked());
  assert.equal(await p.locator("#custom-rules input").count(),1);
  await select.selectOption("Soul Link");
  await apply.click();
  const optional = p.getByLabel(/Optional: No Pokémon across both teams/);
  assert.ok(!await optional.isChecked());
  await optional.check();
  await dupes.uncheck();
  assert.equal(await select.locator("option:checked").innerText(), "Soul Link (edited)");
  assert.ok(await p.locator("#details").evaluate(el => el.scrollWidth <= el.clientWidth));
  await p.getByText("Offline · saved here").waitFor();
  await p.reload();
  await p.locator("#game-tab").click();
  assert.ok(await optional.isChecked());
  assert.ok(!await dupes.isChecked());
  assert.ok(!await gift.isChecked());
  assert.equal(await p.locator("#custom-rules input").count(),1);
  await p.context().setOffline(false);
  await synced(p);
  await other.waitForFunction(() => document.querySelector("#ruleset-package option:checked")?.text === "Soul Link (edited)");
  assert.ok(await other.getByLabel(/Optional: No Pokémon across both teams/).isChecked());
  await select.selectOption("Classic Nuzlocke");
  await apply.click();
  assert.ok(await dupes.isChecked());
  assert.equal(await p.locator("#package-clauses input").count(), 0);
  assert.ok(!await gift.isChecked());
  assert.equal(await p.locator("#custom-rules input").count(),1);
});

test("Battle analysis compares both teams in a modal without changing the timeline", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const other = await f.page();
  const panel = p.getByRole("dialog", { name: "Battle analysis" });
  const step = p.locator("#stop");
  const cells = panel.locator(".match-cell");
  const launch = p.getByRole("button", { name: "Analysis", exact: true });
  await step.selectOption("Brock");
  await launch.click();
  await panel.waitFor();
  assert.ok(await panel.evaluate(el => el.matches(":modal")));
  assert.equal(await cells.count(), 12);
  await cells.nth(3).click();
  assert.match(await panel.locator(".pair").innerText(), /Bulbasaur[\s\S]*Onix/);
  assert.match(await panel.innerText(), /Bide/);
  assert.match(await panel.innerText(), /estimated/);
  assert.equal(await panel.locator(".stat-track").count(), 10);
  await panel.locator(".fighter img").evaluateAll(imgs => Promise.all(imgs.map(img => img.decode())));
  assert.equal(await panel.locator('.fighter img[src^="/portraits/"]').count(), 2);
  await panel.locator(".bench button").first().click();
  assert.match(await panel.locator(".pair").innerText(), /Butterfree/);
  assert.match(await panel.locator(".move-impact").first().innerText(), /22–27%/);
  await panel.locator("summary").click();
  assert.match(await panel.locator("details").innerText(), /4×/);
  await other.getByRole("tab", { name: "Battle" }).click();
  await other.locator("#move-input").fill("Surf");
  await other.locator("#move-input").press("Enter");
  await cells.first().filter({hasText:"4×"}).waitFor();
  await panel.getByText("Their attacks").click();
  assert.equal(await cells.first().innerText(),"1×");
  await other.locator("#slot").selectOption("0");
  await cells.nth(10).waitFor({state:"detached"});
  assert.equal(await cells.count(),10);
  await p.setViewportSize({width:320,height:740});
  await panel.getByLabel("Analysis opponent").selectOption("Champion");
  assert.equal(await cells.count(),30);
  await cells.last().click();
  assert.match(await panel.innerText(),/Charizard/);
  await panel.getByLabel("Analysis starter").selectOption("Charmander");
  await cells.last().click();
  assert.match(await panel.innerText(),/Blastoise/);
  assert.ok(await panel.locator(".analysis-content").evaluate(el=>el.scrollWidth<=el.clientWidth));
  await panel.getByLabel("Close analysis").click();
  assert.ok(await panel.isHidden());
  assert.equal(await step.inputValue(),"Brock");
  assert.ok(await launch.evaluate(el=>document.activeElement===el));
  await launch.click();
  await p.keyboard.press("Escape");
  assert.ok(await panel.isHidden());
  assert.equal(await p.locator("#stage-info .encounter").count(),2);
  assert.equal(await p.locator("#journey-log [role=listitem]").count(),0);
});

test("Analysis can scout an opponent offline with an empty party", async (t) => {
  const p = await (await fixture(t)).page();
  for (let i = 0; i < 6; i++) {
    await p.locator("#picker [data-location=party] button").last().click();
    await p.locator("#slot").selectOption("0");
  }
  await synced(p);
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await p.locator("#stop").selectOption("Brock");
  await p.locator("#analysis").click();
  const panel = p.locator("#match-analysis");
  await panel.locator(".foe").last().click();
  await panel.locator(".fighter img.pixel").waitFor();
  assert.match(await panel.innerText(), /Empty party/);
  assert.match(await panel.innerText(), /Bide/);
  assert.equal(await panel.locator(".match-cell").count(), 0);
  await p.mouse.click(1,1);
  assert.ok(await panel.isHidden());
});

test("Analysis follows game generations offline and keeps ROM hack mechanics independent of the roster", async (t) => {
  const p = await (await fixture(t)).page();
  const modal = p.locator("#match-analysis");
  const launch = p.locator("#analysis");
  const generation = modal.locator("#analysis-generation");
  const opponent = modal.locator("#scout-species");
  const moves = modal.locator("#scout-moves");
  const foe = modal.locator(".move-list").last();
  async function game(id) {
    await p.locator("#game-version").click();
    await p.locator('#game-results [data-game="' + id + '"]').click();
    await launch.click();
    await modal.waitFor();
  }
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await game("firered");
  assert.equal(await generation.innerText(), "Gen III");
  assert.equal(await modal.locator(".stat-track").count(), 12);
  await opponent.fill("Gyarad");
  await modal.getByRole("option", { name: "Gyarados", exact: true }).click();
  await moves.fill("Bite");
  await moves.press("Enter");
  assert.match(await foe.innerText(), /Special · 60 BP/);
  await modal.getByLabel("Close analysis").click();
  await game("platinum");
  assert.equal(await generation.innerText(), "Gen IV");
  await moves.fill("Bite");
  await moves.press("Enter");
  assert.match(await foe.innerText(), /Physical · 60 BP/);
  await modal.getByLabel("Close analysis").click();
  await p.locator("#game-tab").click();
  await p.locator("#edit-custom-game").click();
  await p.locator("#custom-name").fill("Radical Red");
  await p.getByLabel("Base game").selectOption("firered");
  await p.getByLabel("Roster generation").selectOption("9");
  await p.locator("#custom-game .primary").click();
  await launch.click();
  await modal.waitFor();
  const gen = modal.getByLabel("Battle generation");
  assert.equal(await gen.inputValue(), "3");
  await opponent.fill("Clefairy");
  await opponent.press("Enter");
  await moves.fill("Moonblast");
  await moves.press("Enter");
  assert.match(await foe.innerText(), /unavailable/);
  await gen.selectOption("9");
  assert.match(await foe.innerText(), /Special · 95 BP/);
  assert.match(await modal.locator(".pair").innerText(), /Fairy/);
  await p.setViewportSize({ width: 320, height: 740 });
  assert.ok(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await modal.getByLabel("Close analysis").click();
  await launch.click();
  await modal.waitFor();
  assert.equal(await gen.inputValue(), "9");
  await modal.getByLabel("Close analysis").click();
  await game("red");
  assert.equal(await generation.innerText(), "Gen I");
  assert.ok(await opponent.isHidden());
  assert.equal(await modal.locator(".stat-track").count(), 10);
});

test("A small box can be the opposing team outside Red without moving its members", async (t) => {
  const p = await (await fixture(t)).page();
  await p.locator("#slot").selectOption("0");
  await p.locator("#picker [data-species=Pikachu]").click();
  await p.locator("#slot").selectOption("0");
  await p.locator("#game-version").click();
  await p.locator('#game-results [data-game="gold"]').click();
  await p.locator("#analysis").click();
  await p.getByLabel("Opponent team").selectOption("0");
  assert.equal(await p.locator(".match-cell").count(), 8);
  assert.ok(await p.locator("#scout-fields").isHidden());
  await p.locator(".foe").last().click();
  assert.match(await p.locator(".pair").innerText(), /Pikachu/);
  await p.locator("#close-analysis").click();
  assert.equal(await p.locator("#slot").inputValue(), "0");
});

test("Style controls, custom details, undo and local theme reuse work across runs", async (t) => {
  const p = await (await fixture(t)).page();
  await p.setViewportSize({ width: 320, height: 780 });
  await p.locator("#roster-tab").press("End");
  const panel = p.locator("#style-panel");
  await panel.waitFor();
  assert.equal(await panel.locator("#presets").count(), 0);
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.themes().presets.map(t => t.design)), ["Classic"]);
  await panel.locator("[name=layout]").selectOption("Rows");
  await panel.locator("[name=art]").selectOption("Illustrations");
  const line = panel.locator("[name=detail]");
  await line.fill("{dex} · {species} · {nature}");
  const layout = panel.locator("[name=layout]");
  await layout.selectOption("Grid");
  await p.locator("header #undo").click();
  assert.equal(await layout.inputValue(), "Rows");
  await p.locator("header #redo").click();
  assert.equal(await layout.inputValue(), "Grid");
  await panel.locator("#save-style").click();
  await panel.getByLabel("Theme name").fill("Forest");
  await panel.locator("#name-style .primary").click();
  const picker = panel.getByLabel("Saved themes");
  assert.equal(await picker.locator("option:checked").innerText(), "Forest");
  assert.ok(await p.locator("#details").evaluate((el) => el.scrollWidth <= el.clientWidth));
  await p.reload();
  await synced(p);
  assert.equal(await panel.locator("[name=art]").inputValue(), "Illustrations");
  await p.locator("#style-tab").click();
  assert.equal(await line.inputValue(), "{dex} · {species} · {nature}");
  await openLibrary(p);
  await p.locator("#create-run").click();
  await p.locator('#game-results [data-game="leafgreen"]').click();
  await p.locator("#starters").getByRole("button", { name: "Bulbasaur" }).click();
  await titleRun(p, "Leaf");
  await p.locator("canvas[data-design=Classic]").waitFor();
  await p.locator("#style-tab").click();
  await picker.selectOption({ label: "Forest" });
  assert.equal(await panel.locator("[name=art]").inputValue(), "Illustrations");
  assert.equal(await line.inputValue(), "{dex} · {species} · {nature}");
  await panel.locator("#remove-style").click();
  await panel.locator("#remove-style").click();
  assert.ok(await picker.isHidden());
  await panel.locator("#reset-style").click();
  assert.equal(await layout.inputValue(), "Grid");
  assert.equal(await panel.locator("[name=art]").inputValue(), "Portraits");
  await openLibrary(p);
  await card(p, "Pokémon Red").locator(".open-run").click();
  await p.locator("#style-tab").click();
  assert.equal(await layout.inputValue(), "Grid");
  assert.equal(await line.inputValue(), "{dex} · {species} · {nature}");
});

test("Result CSS stays isolated and exports the same pixels offline after an evolution", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await p.locator("#style-tab").click();
  await p.locator("#style-panel [name=art]").selectOption("Sprites");
  await p.locator("#style-panel summary").click();
  await p.locator("#style-panel textarea").fill(`
    #details, header { display:none }
    .result { background: #123456; }
    .pokemon[data-dex="017"][data-species="Pidgeotto"] {background: #ee8844; border:0}
    .pokemon[data-slot="1"] .art {visibility:hidden}
    .name::before {content:"<&>"}
  `);
  await p.waitForFunction(
    () => document.querySelector("canvas").getContext("2d")?.getImageData(0, 0, 1, 1).data[0] === 18,
  );
  assert.ok(await p.locator("header").isVisible());
  await p.locator("#roster-tab").click();
  await p.locator("#evolve").click();
  await p.locator("canvas[aria-label*='Pip']").waitFor();
  await p.waitForFunction(
    () =>
      document.querySelector("canvas").getContext("2d").getImageData(120, 260, 1, 1).data[0] ===
      238,
  );
  await p.locator("#zoom-in").click();
  const [file] = await Promise.all([p.waitForEvent("download"), p.locator("#download").click()]);
  const bytes = await readFile(await file.path());
  assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [1440, 1080]);
  const matches = await p.locator("canvas").evaluate(async (canvas, base64) => {
    const img = new Image();
    img.src = "data:image/png;base64," + base64;
    await img.decode();
    const copy = canvas.cloneNode();
    copy.getContext("2d").drawImage(img, 0, 0);
    return copy.toDataURL() === canvas.toDataURL();
  }, bytes.toString("base64"));
  assert.equal(matches, true);
  await p.locator("#style-tab").click();
  await p.locator("#reset-style").click();
  assert.equal(await p.locator("#style-panel textarea").inputValue(), "");
  assert.equal(await p.locator("#style-panel [name=art]").inputValue(), "Portraits");
});

test("Card fields combine across groups, persist, and export all rows at the preview aspect ratio", async (t) => {
  const p = await (await fixture(t)).page();
  const panel = p.locator("#style-panel");
  const canvas = p.locator("canvas");
  const open = async () => p.locator("#style-tab").click();
  const set = async (field, value) => {
    const input = p.locator('#profile [name="' + field + '"]');
    await input.fill(value);
    await input.blur();
  };
  await p.getByRole("tab", { name: "Battle", exact: true }).click();
  await set("ability", "Keen Eye");
  await p.locator("#move-input").fill("Gust");
  await p.locator("#move-input").press("Enter");
  await p.getByRole("tab", { name: "Stats", exact: true }).click();
  await set("HP Stat", "22");
  await p.getByRole("tab", { name: "Run", exact: true }).click();
  await set("notes", "Pip & Fern <team> ".repeat(35).trim());
  await synced(p);
  await open();
  await panel.locator("[name=art]").selectOption("Sprites");
  await panel.locator("#all-fields").click();
  const count = () => panel.locator("#card-groups label input:checked").count();
  assert.equal(await count(), 36);
  assert.ok(await panel.locator("#personal-fields").isVisible());
  const battle = panel.getByRole("checkbox", { name: "All Battle fields" });
  await panel.locator('[aria-controls="card-group-Battle"]').click();
  await panel.getByLabel("Friendship").uncheck();
  assert.ok(await battle.evaluate((el) => el.indeterminate));
  await p.locator("header #undo").click();
  assert.ok(await battle.isChecked());
  await panel.locator("#clear-fields").click();
  assert.equal(await count(), 0);
  assert.ok(await panel.locator("#personal-fields").isHidden());
  await battle.check();
  assert.equal(await count(), 6);
  await panel.locator("#all-fields").click();
  await p.reload();
  await synced(p);
  await open();
  assert.equal(await count(), 36);
  await p.waitForFunction(() => document.querySelector("canvas")?.height > 1400);
  const size = await canvas.evaluate((c) => [c.width, c.height]);
  await p.setViewportSize({ width: 320, height: 800 });
  await panel.locator('[aria-controls="card-group-Run"]').click();
  assert.ok(await p.locator("#details").evaluate((el) => el.scrollWidth <= el.clientWidth));
  const box = await canvas.boundingBox();
  assert.ok(Math.abs((box.width * size[1]) / size[0] - box.height) < 1);
  await p.locator("#zoom-in").click({ clickCount: 9 });
  assert.ok((await canvas.boundingBox()).width > box.width * 3);
  await p.locator("#zoom-reset").click();
  const [file] = await Promise.all([p.waitForEvent("download"), p.locator("#download").click()]);
  const bytes = await readFile(await file.path());
  assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], size);
  assert.ok(
    await canvas.evaluate(
      (c, base64) => c.toDataURL().split(",")[1] === base64,
      bytes.toString("base64"),
    ),
  );
  await panel.locator("#clear-fields").click();
  await p.waitForFunction(() => document.querySelector("canvas")?.height === 1080);
});

test("Pokémon flags use full clickable labels and offline icons across tabs and themes", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  for (const [tab, keys] of [
    ["Info", ["shiny", "alpha"]],
    ["Met", ["gift", "egg"]],
    ["Run", ["mvp", "hidden"]],
  ]) {
    await p.getByRole("tab", { name: tab, exact: true }).click();
    for (const key of keys) {
      const flag = p.locator('#profile [data-flag="' + key + '"]');
      const input = flag.getByRole("checkbox");
      await flag
        .locator("svg, img")
        .evaluate((el) => (el instanceof HTMLImageElement ? el.decode() : true));
      const color = () => flag.evaluate((el) => getComputedStyle(el).backgroundColor);
      const before = await color();
      await flag.click({ position: { x: 12, y: 16 } });
      assert.ok(await input.isChecked());
      assert.notEqual(await color(), before);
      await input.press("Space");
      assert.ok(!(await input.isChecked()));
    }
  }
  await p.emulateMedia({ colorScheme: "dark" });
  await p.setViewportSize({ width: 320, height: 740 });
  assert.ok(await p.locator("#details").evaluate((el) => el.scrollWidth <= el.clientWidth));
  await p.locator("#style-tab").click();
  await p.locator('[aria-controls="card-group-Pokémon"]').click();
  assert.equal(await p.locator("#card-groups .flag").count(), 12);
  await p.locator("#card-groups [data-flag=alpha]").click();
  assert.ok(await p.locator("#card-groups input[value=alpha]").isChecked());
});

test("Move tags paste, reorder across rows, edit, remove and persist beyond four moves", async (t) => {
  const p = await (await fixture(t)).page();
  const input = p.locator("#move-input");
  const tags = p.locator(".move-name-button");
  const battle = () => p.getByRole("tab", { name: "Battle" }).click();
  await battle();
  await p.setViewportSize({ width: 320, height: 720 });
  await input.focus();
  await input.evaluate((el) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", "Gust\nSurf\nThunderbolt\nEmber\nNight Slash\nIce Beam");
    el.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData, cancelable: true, bubbles: true }),
    );
  });
  assert.equal(await input.inputValue(), "");
  assert.deepEqual(await tags.allTextContents(), [
    "Gust",
    "Surf",
    "Thunderbolt",
    "Ember",
    "Night Slash",
    "Ice Beam",
  ]);
  await tags.first().dragTo(tags.nth(2));
  assert.deepEqual(await tags.allTextContents(), [
    "Surf",
    "Thunderbolt",
    "Gust",
    "Ember",
    "Night Slash",
    "Ice Beam",
  ]);
  await tags.nth(2).press("Alt+ArrowLeft");
  await p.getByRole("button", { name: "Remove Ember" }).click();
  await tags.nth(2).click();
  assert.equal(await input.inputValue(), "Thunderbolt");
  await input.fill("Solar Flicker");
  await input.press("Enter");
  await input.press("Backspace");
  assert.ok(await tags.last().evaluate((el) => el === document.activeElement));
  await p.keyboard.press("Delete");
  assert.deepEqual(await tags.allTextContents(), ["Surf", "Gust", "Solar Flicker", "Night Slash"]);
  await input.fill("Ice Beam");
  await input.press("Enter");
  await synced(p);
  await p.reload();
  await synced(p);
  await battle();
  assert.deepEqual(await tags.allTextContents(), [
    "Surf",
    "Gust",
    "Solar Flicker",
    "Night Slash",
    "Ice Beam",
  ]);
  assert.ok(await p.locator("#details").evaluate((el) => el.scrollWidth <= el.clientWidth));
});

test("Credits lists contributors and the fan disclaimer offline and returns focus to Menu", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.reload();
  const menu = p.locator("#menu-button");
  const dialog = p.getByRole("dialog", { name: "Credits" });
  for (const width of [320, 1280]) {
    await p.setViewportSize({ width, height: 580 });
    await menu.click();
    await p.getByRole("button", { name: "Credits", exact: true }).click();
    await dialog.waitFor();
    assert.ok(await p.locator("#menu").isHidden());
    for (const name of [
      "fan project",
      "not affiliated",
      "Nintendo",
      "GAME FREAK",
      "Creatures Inc.",
      "The Pokémon Company",
    ])
      assert.ok((await dialog.innerText()).includes(name));
    const full = dialog.locator("details");
    assert.ok(!(await full.evaluate((el) => el.open)));
    await full.locator("summary").click();
    await full.getByText("BlazeVolt").waitFor();
    assert.ok((await full.locator("li").count()) > 160);
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
    if (width === 320) await p.keyboard.press("Escape");
    else await dialog.getByRole("button", { name: "Close" }).click();
    await dialog.waitFor({ state: "hidden" });
    assert.ok(await menu.evaluate((el) => el === document.activeElement));
  }
});

test("Move spelling and type follow a game switch in tags, autocomplete and Analysis offline", async (t) => {
  const p = await (await fixture(t)).page();
  const game = async (id) => {
    await p.locator("#game-version").click();
    await p.locator('#game-results [data-game="' + id + '"]').click();
  };
  const tab = (name) => p.getByRole("tab", { name, exact: true }).click();
  const input = p.locator("#move-input");
  const option = (name) => p.getByRole("option", { name, exact: true });
  const tags = p.locator(".move-name-button");
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await game("black");
  await tab("Info");
  await p.locator('#profile [name="species"]').fill("Clefairy");
  await option("Clefairy").click();
  assert.equal(await p.locator("#member-types").innerText(), "Normal");
  await tab("Battle");
  await input.fill("Charm");
  assert.equal(await option("Charm").getAttribute("aria-description"), "Normal");
  await option("Charm").click();
  await input.fill("feint");
  await option("Faint Attack").click();
  await input.fill("Vice Grip, Custom Spark");
  await input.press("Enter");
  const color = () =>
    tags.first().evaluate((el) => el.parentElement.style.getPropertyValue("--type"));
  const normal = await color();
  assert.match(await tags.first().getAttribute("data-tooltip"), /^Normal/);
  assert.deepEqual(await tags.allTextContents(), [
    "Charm",
    "Faint Attack",
    "ViceGrip",
    "Custom Spark",
  ]);
  await game("x");
  assert.equal(await p.locator("#member-types").innerText(), "Fairy");
  assert.notEqual(await color(), normal);
  assert.match(await tags.first().getAttribute("data-tooltip"), /^Fairy/);
  assert.deepEqual(await tags.allTextContents(), [
    "Charm",
    "Feint Attack",
    "Vice Grip",
    "Custom Spark",
  ]);
  await input.fill("faint");
  assert.equal(await option("Feint Attack").getAttribute("aria-description"), "Dark");
  await input.press("Escape");
  await input.press("Escape");
  await p.locator("#analysis").click();
  const scout = p.locator("#scout-moves");
  await scout.fill("Charm, Faint Attack");
  await scout.press("Enter");
  const foe = p.locator("#match-analysis .move-list").last();
  assert.match(await foe.innerText(), /Fairy\s*Charm/);
  assert.match(await foe.innerText(), /Feint Attack/);
  await p.locator("#match-analysis").getByLabel("Close analysis").click();
  await game("black");
  assert.equal(await color(), normal);
  assert.deepEqual(await tags.allTextContents(), [
    "Charm",
    "Faint Attack",
    "ViceGrip",
    "Custom Spark",
  ]);
});
test("Header history interleaves roster and Style gestures, respects text drafts and clears redo", async (t) => {
  const p = await (await fixture(t)).page();
  const undo = p.locator("header #undo"),
    redo = p.locator("header #redo");
  assert.ok(await undo.isDisabled());
  assert.ok(await redo.isDisabled());
  await p.locator("#up").click();
  await p.locator("#style-tab").click();
  const art = p.locator("#style-panel [name=art]");
  await art.selectOption("Sprites");
  await p.locator("#roster-tab").click();
  await p.getByRole("tab", { name: "Battle" }).click();
  await p.locator("#move-input").fill("Surf, Ice Beam");
  await p.locator("#move-input").press("Enter");
  await p.keyboard.press("Control+z");
  assert.equal(await p.locator(".move-chip").count(), 0);
  await undo.click();
  assert.equal(await art.inputValue(), "Portraits");
  await p.keyboard.press("Meta+z");
  await level(p, 3);
  await p.keyboard.press("Control+y");
  await level(p, 4);
  await p.keyboard.press("Control+Shift+z");
  assert.equal(await art.inputValue(), "Sprites");
  await redo.click();
  assert.equal(await p.locator(".move-chip").count(), 2);
  await p.locator("#name").focus();
  await p.keyboard.type("Draft");
  await p.keyboard.press("Control+z");
  assert.equal(await p.locator(".move-chip").count(), 2);
  await p.locator("#name").press("Escape");
  await undo.click();
  await p.locator("#up").click();
  assert.ok(await redo.isDisabled());
  await synced(p);
});
test("Header history syncs only my edits, including offline undo and a server restart", async (t) => {
  const f = await fixture(t),
    a = await f.page(),
    b = await f.page();
  await a.locator("#up").click();
  await level(b, 4);
  assert.ok(await b.locator("#undo").isDisabled());
  await rename(b, "Sky");
  await named(a, "Sky");
  await a.context().setOffline(true);
  await a.getByText("Offline", { exact: true }).waitFor();
  await a.locator("#undo").click();
  await level(a, 3);
  await a.getByText("Offline · saved here").waitFor();
  await f.stop();
  await f.start();
  await a.context().setOffline(false);
  await synced(a);
  await level(b, 3);
  await named(b, "Sky");
  await a.locator("#redo").click();
  await level(b, 4);
  await b.locator("#up").click();
  await level(a, 5);
  assert.ok(await a.locator("#undo").isDisabled());
  await b.locator("#undo").click();
  await level(a, 4);
  await a.locator("#undo").click();
  await level(b, 3);
});
test("Header history undoes a complete fight, catch, rule and box gesture per run", async (t) => {
  const p = await (await fixture(t)).page();
  const undo = () => p.locator("#undo").click(),
    redo = () => p.locator("#redo").click();
  await p.locator("#up").click();
  await openLibrary(p);
  await p.locator("#create-run").click();
  await p.locator("#game-results [data-game=red]").click();
  await titleRun(p, "Undo test");
  await p.getByRole("button", { name: "Choose Charmander", exact: true }).click();
  await p.locator("#badges button").first().click();
  await p.locator("#fight").click();
  await p.locator("#fallen label").filter({ hasText: "Charmander" }).locator("input").check();
  await p.locator("#event-dialog [type=submit]").click();
  const badge = p.locator("#badges button").first();
  assert.equal(await badge.getAttribute("data-earned"), "true");
  await undo();
  assert.equal(await badge.getAttribute("data-earned"), "false");
  await p.locator("#picker [data-location=party] [data-species=Charmander]").waitFor();
  await undo();
  assert.equal(await p.locator("#picker [data-member]").count(), 0);
  await redo();
  await redo();
  assert.equal(await badge.getAttribute("data-earned"), "true");
  await undo();
  await p.locator("#slot").selectOption("new");
  await p.getByLabel("Box name").fill("Bench");
  await p.getByLabel("Box name").press("Enter");
  const bench = p.locator("#picker [aria-label=Bench]");
  await bench.locator("[data-species=Charmander]").waitFor();
  await undo();
  await bench.waitFor({ state: "detached" });
  await p.locator("#picker [data-location=party] [data-species=Charmander]").waitFor();
  await redo();
  await bench.locator("[data-species=Charmander]").waitFor();
  await p.locator("#game-tab").click();
  const check = p.locator("#rule-options input").first();
  const original = await check.isChecked();
  await check.click();
  await undo();
  assert.equal(await check.isChecked(), original);
  await synced(p);
  await openLibrary(p);
  await card(p, "Pokémon Red").locator(".open-run").click();
  await undo();
  await level(p, 3);
  await openLibrary(p);
  await card(p, "Undo test").locator(".open-run").click();
  await redo();
  assert.equal(await check.isChecked(), !original);
  await synced(p);
});
test("Header history restores saved themes and run creation through Trash", async (t) => {
  const p = await (await fixture(t)).page();
  const undo = () => p.locator("#undo").click(),
    redo = () => p.locator("#redo").click();
  await p.locator("#style-tab").click();
  await p.locator("#save-style").click();
  await p.getByLabel("Theme name").fill("Morning");
  await p.locator("#name-style .primary").click();
  const list = p.locator("#saved-styles");
  assert.ok(await list.isVisible());
  await undo();
  assert.ok(await list.isHidden());
  await redo();
  assert.ok(await list.isVisible());
  await p.locator("#remove-style").click();
  await p.locator("#remove-style").click();
  assert.ok(await list.isHidden());
  await undo();
  assert.ok(await list.isVisible());
  await openLibrary(p);
  await p.locator("#create-run").click();
  await p.locator("#game-results [data-game=red]").click();
  await titleRun(p, "Travel");
  await synced(p);
  await undo();
  await p.locator("#empty").waitFor();
  await synced(p);
  await redo();
  await p.locator("main").waitFor();
  await synced(p);
  assert.equal(await p.locator("#switch span").innerText(), "Travel");
});

test("Header history uses the accepted shared value after resolving a simultaneous edit", async (t) => {
  const f = await fixture(t),
    a = await f.page(),
    b = await f.page();
  await a.locator("#name").fill("Draft");
  await rename(b, "Rival");
  await synced(b);
  await a.locator("#name").press("Enter");
  await a.locator("#mine").click();
  await synced(a);
  await named(b, "Draft");
  await a.locator("#undo").click();
  await named(b, "Rival");
  await synced(a);
  await a.locator("#redo").click();
  await named(b, "Draft");
});

test("Trainer keeps identity and portraits separate from Game stats through history, copies and imports", async (t) => {
  const f = await fixture(t),
    p = await f.page();
  const click = (id) => p.locator("#" + id).click();
  const field = (key) => p.locator("#trainer-" + key);
  const profile = { name: "Leaf", id: "00123", title: "Ace Trainer", notes: "New run\nNo trades" };
  const stats = { money: "₽5,200", time: "04:33", totalTime: "190:33", expShareStatus: "Off" };
  async function write(data) {
    for (const [key, value] of Object.entries(data)) {
      await field(key).fill(value);
      await field(key).blur();
    }
  }
  async function verify() {
    await click("trainer-tab");
    for (const [key, value] of Object.entries({ ...profile, image: "Leaf" }))
      assert.equal(await field(key).inputValue(), value);
    await p.locator("#trainer-portrait img").waitFor();
    await click("game-tab");
    for (const [key, value] of Object.entries(stats))
      assert.equal(await field(key).inputValue(), value);
  }
  await p.locator("#game-tab").press("ArrowRight");
  await write(profile);
  await click("trainer-portrait");
  await p.getByRole("option", { name: "Leaf", exact: true }).click();
  await p.locator("#trainer-portrait img").waitFor();
  await click("undo");
  assert.equal(await field("image").inputValue(), "");
  await click("redo");
  await click("game-tab");
  await write(stats);
  await synced(p);
  await openLibrary(p);
  await card(p, "Pokémon Red").locator(".copy").click();
  await titleRun(p, "New attempt");
  await synced(p);
  await verify();
  const download = p.waitForEvent("download");
  await click("menu-button");
  await click("export-run");
  const path = await (await download).path();
  const chooser = p.waitForEvent("filechooser");
  await click("menu-button");
  await click("import-run");
  await (await chooser).setFiles(path);
  await titleRun(p, "Restored");
  await synced(p);
  await verify();
  await click("trainer-tab");
  await field("name").fill("Discard");
  await field("name").press("Escape");
  assert.equal(await field("name").inputValue(), "Leaf");
  await p.locator('.splitter[aria-controls="details"]').press("Home");
  await p.locator("#trainer-tab svg").waitFor();
  await p.locator("#game-tab").hover();
  await p.getByRole("tooltip", { name: "Game" }).waitFor();
  for (const width of [320, 375, 1024, 1440]) {
    await p.setViewportSize({ width, height: 820 });
    assert.ok(
      await p
        .locator("#details")
        .evaluate((el) =>
          [el, el.querySelector("#editor-tabs")].every((n) => n.scrollWidth <= n.clientWidth + 1),
        ),
    );
  }
});

test("Trainer preserves offline drafts and resolves conflicts per field", async (t) => {
  const f = await fixture(t),
    a = await f.page(),
    b = await f.page();
  for (const p of [a, b]) await p.locator("#trainer-tab").click();
  await a.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await a.context().setOffline(true);
  await a.getByText("Offline", { exact: true }).waitFor();
  await a.locator("#trainer-name").fill("Leaf");
  await a.locator("#trainer-name").press("Enter");
  await a.getByText("Offline · saved here").waitFor();
  await a.reload();
  await a.locator("#trainer-tab").click();
  assert.equal(await a.locator("#trainer-name").inputValue(), "Leaf");
  await b.locator("#trainer-name").fill("Red");
  await b.locator("#trainer-name").press("Enter");
  await b.locator("#trainer-id").fill("00009");
  await b.locator("#trainer-id").press("Enter");
  await synced(b);
  await a.context().setOffline(false);
  await a
    .locator("#conflict p")
    .getByText(/Trainer name.*Red.*Leaf/s)
    .waitFor();
  await a.locator("#mine").click();
  await synced(a);
  await b.waitForFunction(() => document.querySelector("#trainer-name").value === "Leaf");
  assert.equal(await a.locator("#trainer-id").inputValue(), "00009");
  await b.locator("#trainer-notes").fill("Draft");
  await a.locator("#trainer-title").fill("Ranger");
  await a.locator("#trainer-title").press("Enter");
  await b.waitForFunction(() => document.querySelector("#trainer-title").value === "Ranger");
  assert.equal(await b.locator("#trainer-notes").inputValue(), "Draft");
  await b.locator("#trainer-notes").blur();
  await synced(b);
  await a.locator("#undo").click();
  await b.waitForFunction(() => document.querySelector("#trainer-title").value === "");
  assert.equal(await b.locator("#trainer-notes").inputValue(), "Draft");
});

test("Gender switches immediately, syncs per Pokémon and keeps Neutral distinct from None", async (t) => {
  const f = await fixture(t);
  const p = await f.page(), other = await f.page();
  const choice = (page, name) => page.getByRole("radio", { name, exact: true });
  const checked = (page, name) => choice(page, name).and(page.locator(":checked")).waitFor();
  await checked(p, "None");
  await choice(p, "Male").click();
  await checked(other, "Male");
  await choice(p, "Male").press("ArrowRight");
  await checked(other, "Female");
  await choice(p, "Neutral").click();
  await checked(other, "Neutral");
  assert.equal(await choice(p, "Neutral").inputValue(), "Genderless");
  await p.locator('button[data-member="bulbasaur"]').click();
  await checked(p, "None");
  await p.locator('button[data-member="pidgey"]').click();
  await checked(p, "Neutral");
  await choice(p, "None").click();
  await checked(other, "None");
  await p.locator("#undo").click();
  await checked(other, "Neutral");
  await p.locator("#redo").click();
  await checked(other, "None");
  await p.reload();
  await synced(p);
  await checked(p, "None");
  await p.getByRole("separator", { name: "Pokémon details" }).press("Home");
  for (const width of [1280, 320]) {
    await p.setViewportSize({ width, height: 760 });
    assert.ok(await p.locator("#gender").evaluate(el => el.scrollWidth <= el.clientWidth));
  }
});

test("v1 HTTP commands and editor updates stay live in both directions", async (t) => {
  const f = await fixture(t),
    p = await f.page(),
    other = await f.page();
  const path = new URL("/api/v1/runs/red", p.url()).href;
  assert.equal((await p.request.get(new URL("/api/v1/docs", p.url()).href)).status(), 200);
  const result = await p.evaluate(async (path) => {
    const r = await fetch(path + "/commands", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        revision: 0,
        action: "set",
        member: "pidgey",
        field: "name",
        value: "Pigeon",
      }),
    });
    return r.json();
  }, path);
  assert.equal(result.status, "accepted");
  await named(p, "Pigeon");
  await named(other, "Pigeon");
  await other.locator("#up").click();
  await synced(other);
  await level(p, 4);
  const server = await (await p.request.get(path)).json();
  assert.equal(server.members[0].level, 4);
  assert.equal(server.revision, 2);
  const stale = await p.request.post(path + "/commands", {
    data: { revision: 1, action: "delete" },
  });
  assert.equal(stale.status(), 409);
  const history = await (await p.request.get(path + "/history")).json();
  assert.deepEqual(
    history.map((e) => e.field),
    ["name", "level"],
  );
  await p.evaluate(() =>
    window.nuzlocke.v1.command({ action: "trainer", key: "name", value: "Leaf" }),
  );
  await synced(p);
  assert.equal((await (await p.request.get(path)).json()).trainer.name, "Leaf");
});

test("v1 editor API works offline, renders PNG, respects history and reconnects", async (t) => {
  const f = await fixture(t),
    p = await f.page(),
    other = await f.page();
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  const result = await p.evaluate(async () => {
    const a = window.nuzlocke.v1;
    const events = [];
    const stop = a.subscribe(() => events.push(a.get().id));
    const { run } = a.create({ game: "red", starter: "Bulbasaur", title: "Offline API" });
    const member = run.members[0].id;
    a.command({ action: "set", member, field: "name", value: "Fern" });
    const snapshot = a.get();
    snapshot.members[0].name = "mutated";
    const name = a.get().members[0].name;
    a.undo();
    const undone = a.get().members[0].name;
    a.redo();
    const restored = a.get().members[0].name;
    const { next } = a.guide();
    const scout = await a.analysis({ step: "Brock" });
    const gen = a.roster().gen;
    // Pre-existing v1 integrations can still edit and save legacy designs.
    a.setTheme("Meadow");
    a.setTheme({ ...a.themes().current, css: ".name { color: navy }" });
    a.saveTheme("Blue");
    a.setTheme("Arcade");
    a.setTheme("Blue");
    const design = a.themes().current.design;
    const png = await a.png();
    const image = await createImageBitmap(png);
    const size = [image.width, image.height];
    image.close();
    const saved = a.themes().saved.length;
    a.deleteTheme("Blue");
    const after = a.themes().saved.length;
    a.appearance("dark");
    a.panel("timeline", { collapsed: true });
    a.panel("details", { size: 340 });
    a.zoom(150);
    a.pan(20, 10);
    const zoom = a.viewport().zoom;
    a.fit();
    const imported = a.importRun(a.exportRun(), "Import").run;
    const importedName = imported.members[0].name;
    await a.save();
    a.open(run.id);
    const ok = await a.save();
    stop();
    return {
      name,
      undone,
      restored,
      next,
      gen,
      design,
      saved,
      after,
      size,
      zoom,
      ok,
      importedName,
      events: events.length > 0,
      matchups: scout.matchups.length,
    };
  });
  assert.deepEqual(result, {
    name: "Fern",
    undone: "Bulbasaur",
    restored: "Fern",
    next: "Rival · Lab",
    gen: 1,
    design: "Meadow",
    saved: 1,
    after: 0,
    size: [1440, 1080],
    zoom: 150,
    ok: true,
    importedName: "Fern",
    events: true,
    matchups: 2,
  });
  await p.reload();
  await p.waitForFunction(() => window.nuzlocke?.v1);
  assert.deepEqual(
    await p.evaluate(() => {
      const a = window.nuzlocke.v1;
      return [
        a.get().title,
        a.appearance(),
        a.panel("timeline").collapsed,
        a.themes().current.design,
      ];
    }),
    ["Offline API", "dark", true, "Meadow"],
  );
  await p.context().setOffline(false);
  await synced(p);
  await other.waitForFunction(() => window.nuzlocke.v1.list().some((r) => r.title === "Import"));
  await other.evaluate(() => {
    const a = window.nuzlocke.v1;
    a.open(a.list().find((r) => r.title === "Offline API").id);
  });
  await named(other, "Fern");
});

test("v1 editor API reports conflicts and resolves against the confirmed version", async (t) => {
  const f = await fixture(t),
    p = await f.page(),
    other = await f.page();
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await p.evaluate(() =>
    window.nuzlocke.v1.command({ action: "set", field: "name", member: "pidgey", value: "Sky" }),
  );
  await p.getByText("Offline · saved here").waitFor();
  await rename(other, "Cloud");
  await synced(other);
  await p.context().setOffline(false);
  await p.waitForFunction(() => window.nuzlocke.v1.sync().conflict);
  const answer = await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    const { confirmed, conflict, canKeep } = api.sync();
    api.resolve(conflict.id, "mine");
    return [canKeep, confirmed.members[0].name];
  });
  assert.deepEqual(answer, [true, "Cloud"]);
  await synced(p);
  await named(other, "Sky");
});

test("Red strict mode filters the editor offline, syncs, and preserves hidden values for custom games", async (t) => {
  const f = await fixture(t);
  const a = await f.page(),
    b = await f.page();
  const control = (page, key) => page.locator('#profile [name="' + key + '"]');
  const edit = async (input, text) => {
    await input.fill(text);
    await input.press("Enter");
  };
  await a.click("#profile-tab-1");
  await edit(control(a, "ability"), "Keen Eye");
  await b.click("#profile-tab-1");
  await b.waitForFunction(() => document.querySelector('[name="ability"]').value === "Keen Eye");
  await a.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await a.context().setOffline(true);
  await a.getByText("Offline", { exact: true }).waitFor();
  await a.click("#game-tab");
  await a.check("#strict-mode");
  await a.getByText("Exp. All", { exact: true }).waitFor();
  assert.ok(await a.getByText("Allow extra shiny catches").isHidden());
  await a.getByText("Offline · saved here").waitFor();
  await a.reload();
  await a.waitForFunction(() => window.nuzlocke?.v1.get().strict === true);
  await a.click("#roster-tab");
  assert.equal(await a.evaluate(() => window.nuzlocke.v1.roster().species.length), 151);
  assert.ok(await control(a, "species").isVisible());
  for (const field of ["shiny", "alpha", "form", "type1"])
    assert.ok(await control(a, field).isHidden());
  await edit(control(a, "species"), "Seedot");
  assert.equal(await control(a, "species").inputValue(), "Pidgey");
  await a.click("#profile-tab-1");
  for (const field of ["ability", "item", "nature", "teraType"])
    assert.ok(await control(a, field).isHidden());
  const moves = a.locator("#move-input");
  await moves.fill("Gu");
  await a.getByRole("option", { name: /Gust/ }).waitFor();
  await moves.fill("Flame");
  assert.ok(await a.getByRole("option", { name: /Flamethrower/ }).isHidden());
  await edit(moves, "Flamethrower");
  await a.getByText(/can’t learn Flamethrower/).waitFor();
  await edit(moves, "Gust, Fly");
  assert.deepEqual(await a.locator(".move-name-button").allTextContents(), ["Gust", "Fly"]);
  await a.click("#profile-tab-2");
  assert.ok(await control(a, "SpD Stat").isHidden());
  await a.getByText("Special", { exact: true }).waitFor();
  for (const [stat, value] of [
    ["Atk", "15"],
    ["Def", "12"],
    ["Spe", "3"],
    ["SpA", "0"],
  ])
    await edit(control(a, stat + " IV"), value);
  assert.equal(await control(a, "HP IV").inputValue(), "10");
  assert.equal(await control(a, "HP IV").isEditable(), false);
  await edit(control(a, "Atk IV"), "16");
  assert.equal(await control(a, "Atk IV").inputValue(), "15");
  await a.context().setOffline(false);
  await synced(a);
  await control(b, "ability").waitFor({ state: "hidden" });
  await b.getByRole("button", { name: "Edit Fly", exact: true }).waitFor();
  await a.click("#add-pokemon");
  const popup = a.locator("#pokemon-dialog");
  await popup.getByRole("searchbox").fill("Seedot");
  await popup.getByText("No Pokémon found").waitFor();
  assert.ok(await a.locator("#custom-species").isHidden());
  await popup.getByRole("searchbox").fill("Eevee");
  await popup.getByRole("button", { name: "Eevee" }).click();
  await a.click("#evolve");
  assert.equal(await a.locator("#evolutions button").count(), 3);
  await a.keyboard.press("Escape");
  await synced(a);
  await a.evaluate(() =>
    window.nuzlocke.v1.command({
      action: "game",
      game: "red",
      customGame: { name: "Radical Red", gen: 9 },
    }),
  );
  await control(b, "ability").waitFor();
  assert.equal(await control(b, "ability").inputValue(), "Keen Eye");
  await b.click("#game-tab");
  assert.ok(await b.locator("#strict-mode").isHidden());
  assert.ok(await b.evaluate(() => window.nuzlocke.v1.roster().species.length > 151));
});

test("enabling strict mode while a collaborator is offline offers a way to discard incompatible edits", async (t) => {
  const f = await fixture(t);
  const a = await f.page(),
    b = await f.page();
  await b.context().setOffline(true);
  await b.getByText("Offline", { exact: true }).waitFor();
  await b.evaluate(() => {
    const api = window.nuzlocke.v1;
    const { id } = api.command({ action: "add", species: "Seedot" });
    api.command({ action: "set", member: id, field: "name", value: "Acorn" });
  });
  await b.getByText("Offline · saved here").waitFor();
  await a.click("#game-tab");
  await a.check("#strict-mode");
  await synced(a);
  await b.context().setOffline(false);
  await b
    .locator("#conflict")
    .getByText(/Strict mode/)
    .waitFor();
  assert.ok(await b.locator("#mine").isHidden());
  await b.click("#theirs");
  await synced(b);
  assert.equal(await b.evaluate(() => window.nuzlocke.v1.get().members.length), 6);
});
