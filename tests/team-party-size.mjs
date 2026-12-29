import test from "node:test";
import assert from "node:assert/strict";
import { fixture, synced } from "./browser-fixture.mjs";

test("party size previews overflow and supports keyboard, cancel, one-step undo and sharing", async (t) => {
  const f = await fixture(t);
  const a = await f.page(), b = await f.page();
  const dialog = a.locator("#party-dialog");
  const open = a.getByRole("button", { name: "Change party size" });
  const number = dialog.getByRole("spinbutton");
  const save = dialog.locator("[type=submit]");
  const cap = (p, n) => p.waitForFunction((n) => nuzlocke.v1.roster().partySize === n, n);
  const box = await a.evaluate(() => nuzlocke.v1.command({ action: "box", name: "Reserves" }).id);
  await synced(a);
  await open.press("Space");
  assert.equal(await number.inputValue(), "6");
  assert.equal(await save.isDisabled(), true);
  for (const value of ["", "1.5", "0", "31"]) {
    await number.fill(value);
    assert.equal(await save.isDisabled(), true);
  }
  await number.fill("3");
  assert.equal(await dialog.locator("li").count(), 3);
  assert.match(await dialog.locator("li").first().innerText(), /Watt/);
  await a.keyboard.press("Escape");
  assert.equal(await open.innerText(), "6 / 6");
  await a.setViewportSize({ width: 320, height: 625 });
  await open.click();
  await dialog.getByRole("button", { name: "3", exact: true }).click();
  await dialog.locator("select").selectOption(box);
  assert.match(await dialog.locator("output").innerText(), /Move 3 to Reserves/);
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth &&
    [...el.querySelectorAll("button")].every((b) => b.scrollWidth <= b.clientWidth && b.scrollHeight <= b.clientHeight)));
  await save.click();
  await cap(b, 3);
  assert.equal(await b.locator('[data-location="' + box + '"] .slots button').count(), 3);
  assert.equal(await open.innerText(), "3 / 3");
  await a.locator("#undo").click();
  await cap(b, 6);
  assert.equal(await open.innerText(), "6 / 6");
  await a.locator("#redo").click();
  await cap(b, 3);
  await a.locator("#sheet").click();
  await open.click();
  await dialog.getByRole("button", { name: "6 (default)" }).click();
  await save.click();
  await cap(b, 6);
  assert.equal(await open.innerText(), "3 / 6");
  await a.keyboard.press("Escape");
  await synced(a);
});

test("extra places survive offline additions, reload, reconnect and both image renderers", async (t) => {
  const f = await fixture(t);
  const a = await f.page(), b = await f.page();
  await a.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await a.context().setOffline(true);
  await a.getByText("Offline", { exact: true }).waitFor();
  await a.locator("#party-size").click();
  await a.locator("#party-limit").fill("8");
  await a.locator("#party-limit").press("Enter");
  await a.evaluate(() => {
    const api = nuzlocke.v1;
    for (const species of ["Ditto", "Psyduck", "Mew"]) api.command({ action: "add", species });
  });
  await a.getByText("Offline · saved here").waitFor();
  await a.reload();
  await a.getByText("Offline · saved here").waitFor();
  assert.equal(await a.locator("#party-size").innerText(), "8 / 8");
  assert.equal(await b.locator("#party-size").innerText(), "6 / 6");
  await a.context().setOffline(false);
  await synced(a);
  await b.locator('[data-location="party"] [data-species="Psyduck"]').waitFor();
  await b.locator('[data-location="0"] [data-species="Mew"]').waitFor();
  assert.equal(await b.locator("#party-size").innerText(), "8 / 8");
  const canvas = b.locator("canvas[data-design]").first();
  await b.waitForFunction(() => document.querySelector("canvas[data-design]")?.height > 1080);
  assert.match(await canvas.getAttribute("aria-label"), /Psyduck/);
  const sizes = await b.evaluate(async () => {
    const api = nuzlocke.v1;
    const heights = [];
    for (const layout of ["Grid", "Rows"]) {
      const png = await api.png({ ...api.themes().current, layout });
      const image = await createImageBitmap(png);
      heights.push(image.height);
      image.close();
    }
    return heights;
  });
  assert.equal(sizes[0], 1510);
  assert.ok(sizes[1] > 1080);
  await b.reload();
  await synced(b);
  assert.equal(await b.locator("#party-size").innerText(), "8 / 8");
});
