import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fixture } from "./browser-fixture.mjs";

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
