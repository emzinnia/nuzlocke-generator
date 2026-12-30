import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fixture } from "./browser-fixture.mjs";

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

test("Every modal header reaches the edges and stays in view while scrolling", async (t) => {
  const p = await (await fixture(t)).page();
  for (const [width, height] of [[1180, 860], [375, 420]]) {
    await p.setViewportSize({ width, height });
    // Battle analysis loads its own styles the first time it opens.
    const dialogs = await p.locator("dialog:has(.bar):not(#match-analysis)").evaluateAll((all) =>
      all.map((dialog) => {
        dialog.showModal();
        const bar = dialog.querySelector(".bar"), close = bar.querySelector(".close");
        const gaps = () => {
          const a = dialog.getBoundingClientRect(), b = bar.getBoundingClientRect();
          return [b.left - a.left, b.top - a.top, a.right - b.right].map(Math.round);
        };
        const before = gaps();
        for (const el of [dialog, ...dialog.querySelectorAll("*")]) el.scrollTop = 1e4;
        const result = {
          id: dialog.id, before, after: gaps(),
          close: close && Math.round(bar.getBoundingClientRect().right - close.getBoundingClientRect().right),
        };
        dialog.close();
        return result;
      }));
    assert.equal(dialogs.length, 35);
    assert.ok(dialogs.some(({ id }) => id === "manual-event"));
    assert.ok(dialogs.some(({ id }) => id === "game-profiles"));
    assert.ok(dialogs.some(({ id }) => id === "game-definition"));
    assert.ok(dialogs.some(({ id }) => id === "run-report"));
    assert.ok(dialogs.some(({ id }) => id === "tracking"));
    assert.ok(dialogs.some(({ id }) => id === "randomize-options"));
    assert.ok(dialogs.some(({ id }) => id === "bulk-dialog"));
    assert.ok(dialogs.some(({ id }) => id === "party-dialog"));
    assert.ok(dialogs.some(({ id }) => id === "checkpoint-export"));
    assert.ok(dialogs.some(({ id }) => id === "learn-dialog"));
    assert.ok(dialogs.some(({ id }) => id === "catch-dialog"));
    for (const { id, before, after, close } of dialogs) {
      assert.deepEqual(before, [0, 0, 0], id);
      assert.deepEqual(after, [0, 0, 0], id + " scrolled");
      if (close !== null) assert.equal(close, 10, id);
    }
  }
});
