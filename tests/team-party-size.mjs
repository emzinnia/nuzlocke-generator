import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium, firefox, webkit } from "playwright";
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

const browsers = process.env.TEST_PARTY_BROWSERS === "all" ? [chromium, firefox, webkit] : [chromium];
for (const engine of browsers) {
  test(engine.name() + " fits custom Rules and Stats in the preview and PNG without changing the saved height", async (t) => {
    const p = await (await fixture(t, { engine })).page();
    const { heights, saved } = await p.evaluate(async () => {
      const api = window.nuzlocke.v1;
      const heights = [];
      for (const [design, selector] of [["Classic", ".rules"], ["League", ".bottom"]]) {
        const theme = api.themes().presets.find(t => t.design === design);
        const css = `
          header { display:none }
          ${selector} { position:relative; padding-top:960px; font-size:32px }
          ${selector}::after { content:""; position:absolute; bottom:0; left:30%; right:30%; height:8px; background:#ff00ff }
        `;
        api.setTheme({ ...theme, height: 720, sections: ["rules", "record"], css });
        const image = await createImageBitmap(await api.png());
        const canvas = document.createElement("canvas");
        canvas.width = 1;
        canvas.height = image.height;
        const pen = canvas.getContext("2d");
        pen.drawImage(image, -Math.floor(image.width / 2), 0);
        const pixels = pen.getImageData(0, 0, 1, image.height).data;
        const marker = pixels.some((v, i) => i % 4 === 0 && v === 255 && pixels[i + 1] === 0 && pixels[i + 2] === 255);
        heights.push([design, image.height, marker]);
        image.close();
      }
      return { heights, saved: api.themes().current.height };
    });
    assert.equal(saved, 720);
    for (const [design, height, marker] of heights)
      assert.ok(height > 960 && marker, design + " loses the bottom of its footer at " + height + "px");
    await p.waitForFunction(h => document.querySelector('canvas[data-design="League"]')?.height === h, heights[1][1]);
    for (const [width, height] of [[1360, 880], [800, 900], [390, 844]]) {
      await p.setViewportSize({ width, height });
      await p.locator("#zoom-reset").click();
      const canvas = await p.locator("#stage canvas").boundingBox();
      const tools = await p.locator("#tools").boundingBox();
      assert.ok(canvas.y + canvas.height + 4 <= tools.y, "Fit covers the footer at " + width + "px");
      assert.ok(canvas.y >= 0 && tools.y + tools.height <= height, "Fit needs page scrolling at " + width + "px");
    }
    assert.ok(await p.locator("header").first().isVisible());
    await synced(p);
  });

  test(engine.name() + " includes the last of 30 cards and rules below a standard party", async (t) => {
    const p = await (await fixture(t, { engine })).page();
    const sample = await readFile(new URL("../docs/testing/full-party.nuz", import.meta.url));
    const clipped = await p.evaluate(async (bytes) => {
      const api = nuzlocke.v1;
      const failures = [];
      // Mark the bottom edge without affecting layout. Checking the dimensions
      // alone misses portraits stretching the rows after measurement.
      async function check(theme, selector) {
        const css = selector + ' { position:relative }' + selector +
          '::after { content:""; position:absolute; bottom:0; left:20%; right:20%; height:8px; background:#ff00ff }';
        const image = await createImageBitmap(await api.png({ ...theme, css }));
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = Math.min(image.height, 600);
        const pen = canvas.getContext("2d");
        pen.drawImage(image, 0, canvas.height - image.height);
        image.close();
        const rgba = pen.getImageData(0, 0, canvas.width, canvas.height).data;
        let pixels = 0;
        for (let i = 0; i < rgba.length; i += 4)
          if (rgba[i] === 255 && rgba[i + 1] === 0 && rgba[i + 2] === 255) pixels++;
        if (pixels < 100) failures.push([theme.design, theme.layout, selector]);
      }

      const { current, presets } = api.themes();
      for (const layout of ["Grid", "Rows"])
        await check({ ...current, layout, sections: ["badges", "rules"] }, ".rules");

      api.importRun(Uint8Array.from(bytes));
      for (const theme of presets) {
        for (const layout of theme.design === "Classic" ? ["Grid", "Rows"] : [theme.layout])
          await check({ ...theme, layout }, '.pokemon[data-slot="30"]');
      }
      return failures;
    }, [...sample]);
    assert.deepEqual(clipped, []);
    assert.equal(await p.locator("#party-size").innerText(), "30 / 30");
    await synced(p);
  });
}
