import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, synced } from "./browser-fixture.mjs";

test("the image takes a size, a header color and a place for the trainer and rules", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const other = await f.page();
  const image = (page = p) => page.evaluate(async () => {
    const blob = await window.nuzlocke.v1.png();
    const { width, height } = await createImageBitmap(blob);
    const hash = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
    return { size: [width, height], hash: Array.from(new Uint8Array(hash)).join() };
  });
  const current = () => p.evaluate(() => window.nuzlocke.v1.themes().current);
  const plain = await image();
  await p.locator("#style-tab").click();
  const panel = p.locator("#style-panel");
  const size = panel.getByLabel("Image size");
  assert.equal(await size.inputValue(), "1440x1080");
  await size.selectOption("1080x1920");
  assert.deepEqual((await image()).size, [1080, 1920]);
  await size.selectOption("");
  const width = panel.getByLabel("Width", { exact: true });
  await width.fill("1200");
  await width.blur();
  assert.deepEqual((await image()).size, [1200, 1920]);
  // Out of range is left alone, and the box goes back.
  await width.fill("50");
  await width.blur();
  assert.equal(await width.inputValue(), "1200");
  assert.equal((await current()).width, 1200);
  await size.selectOption("1440x1080");
  assert.equal((await image()).hash, plain.hash, "back to the first image");

  assert.equal(await panel.getByLabel("Trainer and badges").isVisible(), false);
  const parts = p.locator("#image-sections");
  await parts.getByLabel("Badges").check();
  await parts.getByLabel("Rules").check();
  const seen = new Set([(await image()).hash]);
  const differs = async (what) => {
    const { hash } = await image();
    assert(!seen.has(hash), what);
    seen.add(hash);
  };
  await panel.getByLabel("Trainer and badges").selectOption("Left");
  await differs("left");
  await panel.getByLabel("Trainer and badges").selectOption("Right");
  await differs("right");
  await panel.getByLabel("Rules go").selectOption("Trainer");
  await differs("rules with the trainer");
  await panel.getByLabel("Run title").check();
  await differs("title");
  await panel.getByLabel("Color the header").check();
  await differs("header");
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.command({ action: "set", member: api.get().members.find((m) => m.slot === 1).id, field: "move1", value: "Surf" });
    api.setTheme({ ...api.themes().current, fields: ["nickname", "moves"] });
  });
  await differs("moves");
  await panel.getByLabel("Moves look like").selectOption("Colors");
  await differs("move colors");
  await synced(p);
  const mine = await image();
  await other.waitForFunction(() => window.nuzlocke.v1.get().style?.moves === "Colors");
  assert.equal((await image(other)).hash, mine.hash);
  await p.locator("header #undo").click();
  assert.equal((await current()).moves, "Line");
});

test("run summaries share the preset, include a photo and export every memorial", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const other = await f.page();
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    const dead = api.command({ action: "box", name: "Dead" }).id;
    const champs = api.command({ action: "box", name: "Champs" }).id;
    for (let i = 0; i < 21; i++) {
      api.command({ action: "add", species: "Pikachu", level: 9, destination: dead });
      api.command({ action: "add", species: "Bulbasaur", level: 25, destination: champs });
    }
    api.command({ action: "set", member: "pidgey", field: "met", value: "Rock & Roll <Town>" });
    api.command({ action: "moves", member: "pidgey", moves: ["Gust", "Fly", "Rest", "Tackle"] });
  });
  await p.click("#style-tab");
  const select = p.getByLabel("Result preset");
  const image = () => p.evaluate(async () => {
    const bitmap = await createImageBitmap(await window.nuzlocke.v1.png());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const pen = canvas.getContext("2d");
    pen.drawImage(bitmap, 0, 0);
    const pixel = (x, y) => [...pen.getImageData(x, y, 1, 1).data];
    return { width: bitmap.width, height: bitmap.height, left: pixel(0, 0), bottom: pixel(0, bitmap.height - 1) };
  });
  await select.selectOption("Generations");
  const round = await image();
  assert.equal(round.width, 1300);
  assert.deepEqual(round.left, [197, 211, 218, 255]);
  await other.waitForFunction(() => window.nuzlocke.v1.themes().current.design === "Generations");
  await select.selectOption("League");
  const wide = await image();
  assert.equal(wide.width, 1470);
  assert.deepEqual(wide.left, [107, 224, 209, 255]);
  await p.locator("#result-photo input").setInputFiles("src/img/ethan.jpg");
  await p.getByText("Remove photo", { exact: true }).waitFor();
  assert.ok((await image()).height > wide.height + 100);
  await synced(p);
  await other.waitForFunction(() => window.nuzlocke.v1.themes().current.photo);
  await p.click("#remove-photo");
  assert.deepEqual(await image(), wide);
  await p.evaluate(() => window.nuzlocke.v1.setTheme("Journey"));
  assert.equal(await select.inputValue(), "Journey");
  const journey = await image();
  assert.equal(journey.width, 2000);
  assert.deepEqual(journey.left, [41, 100, 98, 255]);
  assert.equal(journey.bottom[3], 255);
  await p.locator("#image-sections").getByLabel("Dead").uncheck();
  assert.ok(journey.height > (await image()).height + 500);
  await p.click("#undo");
  assert.deepEqual(await image(), journey);
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await select.selectOption("Generations");
  assert.deepEqual(await image(), round);
});

test("Black and White CSS follows a party evolution in shared PNG exports", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const other = await f.page();
  const css = ".sprite{content:var(--bw-sprite,normal);image-rendering:pixelated;transform:scale(var(--bw-scale,1))}";
  // Only draw the art. A species change must change the pixels even with no labels.
  await p.evaluate((css) => {
    const api = window.nuzlocke.v1;
    api.setTheme("League");
    api.setTheme({ ...api.themes().current, fields: [], sections: [], art: "Sprites", css });
    api.command({ action: "set", member: "pidgey", field: "species", value: "Lillipup" });
  }, css);
  const pixels = (page) => page.evaluate(async () => {
    const blob = await window.nuzlocke.v1.png();
    return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer())));
  });
  await synced(p);
  const first = await pixels(p);
  await p.evaluate(() => window.nuzlocke.v1.command({ action: "evolve", member: "pidgey", species: "Herdier" }));
  await other.waitForFunction(() => window.nuzlocke.v1.get().members.some((m) => m.species === "Herdier"));
  const evolved = await pixels(p);
  assert.notDeepEqual(evolved, first);
  assert.deepEqual(await pixels(other), evolved);
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.setTheme({ ...api.themes().current, css: "" });
  });
  assert.notDeepEqual(await pixels(p), evolved, "the default menu sprite remains available");
});

test("Emerald themes export native fronts and PC cells, including the fallen, and share artwork with the timeline", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const { default: pack } = await import("../src/assets/emerald-art.json", { with: { type: "json" } });
  const data = key => "data:image/png;base64," + pack[key];
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ game: "emerald", guided: true, starter: "Treecko" });
    api.command({ action: "add", species: "Lombre", name: "Lake", destination: "0",
      details: { met: "Unknown", ball: "Great Ball" } });
    api.command({ action: "log", entry: { kind: "note", step: "Route 101", note: "First day" } });
    const id = api.command({ action: "add", species: "Zigzagoon" }).id;
    api.command({ action: "log", entry: { kind: "win", step: "Roxanne", deaths: [] } });
    api.command({ action: "log", entry: { kind: "win", step: "Maxie & Tabitha", deaths: [id] } });
    api.setTheme("League");
    // Put the three original cells side by side at native resolution for a pixel comparison.
    api.setTheme({ ...api.themes().current, art: "Sprites", fields: [], sections: ["boxes", "fallen"],
      timelineTrainers: true, timelineSprites: true, timelineNotes: true, css: `
        .result * { display:contents }
        .sprite, .bench-sprite { display:block; position:absolute; inset:0 auto auto 0; background:white; z-index:1 }
        .sprite { content:var(--emerald-sprite, normal); width:64px; height:64px }
        .boxed .bench-sprite { left:64px }
        .fallen .bench-sprite { left:96px }
      ` });
  });
  await synced(p);
  const matches = await p.evaluate(async (sources) => {
    const png = await createImageBitmap(await window.nuzlocke.v1.png());
    const c = new OffscreenCanvas(128, 64).getContext("2d");
    c.drawImage(png, 0, 0);
    return Promise.all(sources.map(async ([url, x]) => {
      const sprite = new Image();
      sprite.src = url;
      await sprite.decode();
      const n = sprite.width;
      const actual = c.getImageData(x, 0, n, n).data;
      c.fillStyle = "white";
      c.fillRect(x, 0, n, n);
      c.drawImage(sprite, x, 0);
      const expected = c.getImageData(x, 0, n, n).data;
      return actual.every((v, i) => v === expected[i]);
    }));
  }, [[data("normal/252"), 0], [data("icon/271"), 64], [data("icon/263"), 96]]);
  assert.deepEqual(matches, [true, true, true]);
  await p.evaluate(() => window.nuzlocke.v1.resultView("timeline"));
  await p.locator("#event-sheet .battle .partner").waitFor();
  const sources = await p.locator("#event-sheet img").evaluateAll(imgs => imgs.map(img => img.src));
  for (const key of ["normal/252", "normal/263", "trainer/roxanne", "trainer/maxie", "trainer/tabitha", "item/letter"])
    assert.ok(sources.includes(data(key)), key);
  assert.equal(await p.locator("#event-sheet .met .marker img").getAttribute("src"), data("item/greatball"));
});

test("the CSS editor syncs a full 256,000 characters without truncating", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const other = await f.page();
  await p.click("#style-tab");
  await p.getByText("Custom CSS", { exact: true }).click();
  const field = p.getByLabel("Custom CSS", { exact: true });
  const css = "/*" + "x".repeat(255_996) + "*/";
  assert.equal(await field.evaluate((el) => el.maxLength), css.length);
  await field.fill(css);
  await field.blur();
  await other.waitForFunction(() => window.nuzlocke.v1.themes().current.css.length === 256_000);
  assert.equal(await other.evaluate(() => window.nuzlocke.v1.themes().current.css), css);
});
