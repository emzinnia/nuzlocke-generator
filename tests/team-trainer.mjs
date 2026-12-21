import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, synced } from "./browser-fixture.mjs";
import { openLibrary, card, titleRun } from "./team-helpers.mjs";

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
