import { test } from "node:test";
import assert from "node:assert/strict";
import { unzipSync } from "fflate";
import { chromium, firefox, webkit } from "playwright";
import { fixture, synced } from "./browser-fixture.mjs";

async function example(p) {
  await p.emulateMedia({ reducedMotion: "reduce" });
  const id = await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    const { id } = api.create({ game: "black", guided: true, starter: "Oshawott" });
    const patrat = api.command({ action: "add", species: "Patrat", name: "Adams" }).id;
    api.command({ action: "set", member: patrat, field: "met", value: "Route 1" });
    api.command({ action: "log", entry: { kind: "skip", step: "Route 1" } });
    api.command({ action: "log", entry: { kind: "note", step: "Route 2", note: "First note" } });
    api.command({ action: "log", entry: { kind: "win", step: "Lenora", note: "Close call",
      deaths: [patrat], causes: { [patrat]: "Take Down" } } });
    return id;
  });
  await synced(p);
  return id;
}

const bytes = async (p, method, arg) => Buffer.from(await p.evaluate(async ([method, arg]) => {
  const blob = await window.nuzlocke.v1[method](arg ?? undefined);
  const data = new Uint8Array(await blob.arrayBuffer());
  let result = "";
  for (let i = 0; i < data.length; i += 16384) result += String.fromCharCode(...data.subarray(i, i + 16384));
  return btoa(result);
}, [method, arg]), "base64");
const current = (p) => p.evaluate(() => window.nuzlocke.v1.themes().current);

test("timeline styles switch the preview, sync, reset separately and leave the Classic team intact", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  await p.setViewportSize({ width: 1520, height: 960 });
  const runId = await example(p);
  const other = await f.page();
  await other.evaluate(id => window.nuzlocke.v1.open(id), runId);
  const team = await bytes(p, "png");
  const events = () => p.evaluate(() => window.nuzlocke.v1.journal().events);
  const original = await events();
  const history = p.locator("#result-history");
  const options = p.locator("#timeline-options");
  const density = options.locator("[name=timelineDensity]");
  await p.evaluate(() => window.nuzlocke.v1.panel("details", { collapsed: true }));
  await p.click("#flip-result");
  await p.getByRole("button", { name: "Style timeline" }).click();
  await options.waitFor();
  await history.getByText("First note").waitFor();
  const at = (value) => history.locator('[data-density="' + value + '"]').waitFor();
  await at("Compact");
  const compact = await bytes(p, "timelinePng");
  await density.selectOption("Roomy");
  await at("Roomy");
  const roomy = await bytes(p, "timelinePng");
  assert.ok(compact.readUInt32BE(20) < roomy.readUInt32BE(20) * .82);
  await density.selectOption("Compact");
  await options.getByRole("button", { name: "Cards" }).click();
  await history.locator('[data-layout="Cards"]').waitFor();
  const columns = () => history.locator(".event").evaluateAll(([first, second]) =>
    first.offsetTop === second.offsetTop && first.offsetLeft < second.offsetLeft);
  assert.ok(await columns());
  await options.getByRole("button", { name: "Paper" }).click();
  const catalog = await p.evaluate(() => window.nuzlocke.v1.catalog().timeline);
  const palette = async (name) => {
    const style = await current(p);
    for (const [key, value] of Object.entries(catalog.palettes[name])) assert.equal(style[key], value);
  };
  await palette("Paper");
  await p.click("#undo");
  await palette("Night");
  await p.click("#redo");
  await palette("Paper");
  await options.locator("[name=timelineFont]").selectOption("Modern");
  await options.locator("[name=timelineWidth]").selectOption("1920");
  await options.locator("[name=timelineHeader]").selectOption("None");
  for (const key of Object.keys(catalog.parts)) await options.locator('[name="' + key + '"]').uncheck();
  await history.getByText("First note").waitFor({ state: "detached" });
  assert.equal(await history.locator(".summary, .mast, .trainer, .winners, .marker img, .event.catch .facts").count(), 0);
  assert.equal(await history.getByText("Close call").count(), 0);
  await history.locator(".battle .casualty").getByText("Take Down").waitFor();
  assert.deepEqual(await events(), original);
  await synced(p);
  await other.waitForFunction(() => window.nuzlocke.v1.get().style?.timelineNotes === false);
  assert.equal(await other.evaluate(() => window.nuzlocke.v1.resultView()), "team");
  assert.deepEqual(await current(other), await current(p));
  const styled = await bytes(p, "timelinePng");
  assert.equal(styled.readUInt32BE(16), 1920);
  assert.ok(styled.equals(await bytes(other, "timelinePng")));
  assert.ok(team.equals(await bytes(p, "png")));
  await p.evaluate(() => window.nuzlocke.v1.saveTheme("My cards"));
  await p.reload();
  await synced(p);
  await p.click("#style-tab");
  await p.locator("#result-preset").selectOption("League");
  await p.locator("#style-face").getByText("Timeline").click();
  await history.locator('[data-layout="Cards"][data-font="Modern"]').waitFor();
  assert.equal((await current(p)).timelineNotes, false);
  await p.click("#reset-style");
  await history.getByText("First note").waitFor();
  assert.equal((await current(p)).design, "League");
  assert.equal((await current(p)).timelineLayout, "Trail");
  await p.locator("#saved-styles select").selectOption({ label: "My cards" });
  await history.locator('[data-layout="Cards"]').waitFor();
  assert.ok(styled.equals(await bytes(p, "timelinePng")));
  await p.setViewportSize({ width: 320, height: 720 });
  assert.ok(!(await columns()));
  for (const el of [history, p.locator("#details")])
    assert.ok(await el.evaluate(node => node.scrollWidth <= node.clientWidth));
  await options.getByRole("button", { name: "List" }).click();
  await history.locator('[data-layout="List"]').waitFor();
  await p.locator("#style-face").getByText("Team").click();
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.resultView()), "team");
  assert.ok(await options.isHidden());
  assert.ok(await p.locator("#style-options").isVisible());
});

test("timeline CSS is isolated and its last pixels survive offline preview, PNG and ZIP", async (t) => {
  const p = await (await fixture(t)).page();
  await example(p);
  const team = await bytes(p, "png");
  const requests = [];
  // Chromium also reports rejected CSP attempts as request events. Only a
  // request reaching the network layer would get as far as this route.
  await p.route("https://timeline.invalid/**", route => {
    requests.push(route.request().url());
    return route.abort();
  });
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.click("#style-tab");
  await p.locator("#style-face").getByText("Timeline").click();
  const panel = p.locator("#timeline-options");
  await panel.locator("summary").click();
  const css = `
    @import url("https://timeline.invalid/style.css");
    :host, header, #details { display:none }
    .lead strong { background-image: url("https://timeline.invalid/image.png") }
    .events { padding-bottom: 233px }
    .result::after { content:""; display:block; height:14px; background:#17cb84 }
  `;
  await panel.locator("textarea").fill(css);
  await panel.locator("textarea").blur();
  const image = p.locator('#event-sheet img[src^="data:image/svg+xml"]');
  await image.waitFor();
  assert.ok(await p.locator("#details").isVisible());
  assert.ok(await p.locator("header").isVisible());
  assert.equal((await current(p)).css, "");
  assert.ok(await image.evaluate(async img => {
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0);
    const [r, g, b] = ctx.getImageData(50, canvas.height - 5, 1, 1).data;
    return r === 23 && g === 203 && b === 132;
  }));
  const timeline = await bytes(p, "timelinePng");
  assert.equal(timeline.readUInt32BE(20), await image.evaluate(img => img.naturalHeight));
  const plain = await bytes(p, "timelinePng", { ...await current(p), timelineCss: "", timelineWidth: 1080 });
  assert.equal(plain.readUInt32BE(16), 1080);
  assert.equal((await current(p)).timelineCss, css);
  const archive = unzipSync(await bytes(p, "checkpointZip", "Styled"));
  assert.ok(timeline.equals(archive["Styled-timeline.png"]));
  assert.ok(team.equals(archive["Styled-team.png"]));
  assert.deepEqual(requests, []);
});

// TEST_TIMELINE_BROWSERS=all also exercises WebKit's positioned HTML inside SVG.
const engines = process.env.TEST_TIMELINE_BROWSERS === "all" ? [chromium, firefox, webkit] : [chromium];
for (const engine of engines) test("timeline rows resize and fill the exported width in " + engine.name(), async (t) => {
  const p = await (await fixture(t, { engine })).page();
  await example(p);
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.setTheme({
      ...api.themes().current, timelineLayout: "List", timelineFont: "Rounded",
      timelineSprites: false, timelineDetails: false, timelineNotes: false, timelineWidth: 1080,
    });
    api.resultView("timeline");
  });
  const first = p.locator("#event-sheet .event.catch").first();
  await first.waitFor();
  for (const width of [320, 1512, 640, 641, 1280]) {
    await p.setViewportSize({ width, height: 880 });
    await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const height = await first.evaluate(el => el.offsetHeight);
    assert.ok(height <= 48, width + "px viewport produced a " + height + "px row");
  }
  const results = await p.evaluate(async () => {
    const api = window.nuzlocke.v1;
    const checks = [];
    // At 8,344px, rounding the scaled height up can overshoot the image cap.
    const tall = ".result{height:8344px;display:flex;flex-direction:column}.events{flex:1}";
    for (const spacing of ["", ".events{padding-bottom:5500px}", tall]) {
      const timelineCss = spacing +
        ".event:last-child{border-bottom:18px solid #ab1780}" +
        ".result::after{content:'';display:block;height:24px;background:#12ab89}";
      const image = await createImageBitmap(await api.timelinePng({ ...api.themes().current, timelineCss }));
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(image, 0, 0);
      const line = ctx.getImageData(Math.floor(image.width * .8), 0, 1, image.height).data;
      let marker = false;
      for (let i = 0; i < line.length; i += 4)
        if (line[i] === 171 && line[i + 1] === 23 && line[i + 2] === 128) marker = true;
      checks.push({ width: image.width, height: image.height, marker, footer: [...line.slice(-24, -20)] });
      image.close();
    }
    return checks;
  });
  assert.equal(results[0].width, 1080);
  assert.equal(results[1].height, 10000);
  assert.equal(results[2].height, 10000);
  for (const { marker, footer } of results) {
    assert.ok(marker, "last battle reaches the right side");
    assert.deepEqual(footer, [18, 171, 137, 255]);
  }

  // Cold export, with no preview or second draw to warm the image cache.
  const photoPixel = await p.evaluate(async () => {
    const api = window.nuzlocke.v1;
    const league = api.themes().presets.find((theme) => theme.design === "League");
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 640;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#d8467d";
    ctx.fillRect(0, 0, 640, 640);
    const image = await createImageBitmap(await api.timelinePng({
      ...league, sections: [], photo: canvas.toDataURL(), timelineWidth: 1440,
      css: ".profile{height:100px}.snapshot{height:400px}",
    }));
    ctx.drawImage(image, -720, -220);
    image.close();
    return [...ctx.getImageData(0, 0, 1, 1).data];
  });
  assert.deepEqual(photoPixel, [216, 70, 125, 255]);
});
