import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { unzipSync } from "fflate";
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
const current = (p, id) => p.locator(`#picker [data-member="${id}"][aria-pressed="true"]`).waitFor();
// Click a point given in image pixels.
async function clickImage(p, x, y, method = "click") {
  const at = await p.locator("#stage canvas").evaluate((c, [x, y]) => {
    const r = c.getBoundingClientRect();
    return [r.x + (x * r.width) / c.width, r.y + (y * r.height) / c.height];
  }, [x, y]);
  await p.mouse[method](...at);
  return at;
}

test("clicking a Pokémon in any style opens it in the editor", async (t) => {
  const p = await (await fixture(t)).page();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.setViewportSize({ width: 1280, height: 800 });
  const party = await p.evaluate(() => nuzlocke.v1.get().members.filter((m) => m.slot).map((m) => [m.slot, m.id]));
  assert.ok(party.length > 3);
  // A boxed Pokémon joins the strip under the team.
  const boxed = await p.evaluate(() => nuzlocke.v1.command({ action: "add", species: "Snorlax", destination: "0" }).id);
  const style = (theme) => p.evaluate((theme) => nuzlocke.v1.setTheme({ ...nuzlocke.v1.themes().presets[0], ...theme }), theme);
  const drawn = (w, h) => p.waitForFunction(([w, h]) => {
    const c = document.querySelector("#stage canvas");
    return c.width === w && c.height >= h;
  }, [w, h]);

  // Classic: known positions. The Style tab gives way to the Pokémon tab.
  await p.waitForTimeout(400);
  await p.locator("#style-tab").click();
  for (const [slot, id] of party) {
    await clickImage(p, 280 + 440 * ((slot - 1) % 3), slot > 3 ? 600 : 170);
    await current(p, id);
  }
  assert.equal(await p.locator("#roster-tab").getAttribute("aria-selected"), "true");
  await clickImage(p, 5, 5);
  await current(p, party.at(-1)[1]);

  const ring = () => p.locator("#viewport").evaluate((el) => getComputedStyle(el).outlineStyle);
  assert.equal(await ring(), "none", "no focus ring after a click");
  await p.keyboard.press("0");
  assert.notEqual(await ring(), "none", "the keyboard brings it back");

  // A drag from one Pokémon to another only pans.
  const [x, y] = await clickImage(p, 280, 170, "move");
  await p.locator("#viewport.over-pokemon").waitFor();
  await p.mouse.down();
  await p.mouse.move(x + 60, y + 40, { steps: 4 });
  await p.mouse.up();
  await current(p, party.at(-1)[1]);
  await p.locator("#zoom-reset").click();

  // Custom CSS decides where cards go, and stays out of the editor.
  await style({ background: "#ee3322", css: `
    header { display:none }
    .party { direction: rtl }
    .result { background-image: url(https://example.invalid/x.png) }` });
  const requests = [];
  const outside = (r) => r.url().includes("example.invalid");
  p.on("requestfailed", (r) => outside(r) && r.failure().errorText === "csp" && requests.pop());
  p.on("request", (r) => outside(r) && requests.push(r.url()));
  await p.waitForTimeout(400);
  await drawn(1440, 1080);
  await clickImage(p, 1200, 200);
  await current(p, party.find(([slot]) => slot === 1)[1]);
  await clickImage(p, 240, 200);
  await current(p, party.find(([slot]) => slot === 3)[1]);
  assert.ok(await p.locator("header").isVisible());
  assert.deepEqual(requests, [], "blocked before reaching the network");
  assert.equal(await p.locator("iframe").count(), 0);

  // The strip's sprite opens a folded box in a sidebar that was hidden.
  await style({});
  await p.waitForTimeout(400);
  await p.locator("#picker details:has([data-member='" + boxed + "']) summary h2").click();
  await p.evaluate(() => nuzlocke.v1.panel("details", { collapsed: true }));
  await p.waitForTimeout(200);
  const strip = await p.evaluate(() => document.querySelector("#stage canvas").width / 2);
  await clickImage(p, strip + 30, 985);
  await current(p, boxed);
  assert.ok(await p.locator(`#picker [data-member="${boxed}"]`).isVisible());
  assert.deepEqual(errors, []);
});

test("clicking through the team keeps your place, and a phone scrolls to the editor", async (t) => {
  const p = await (await fixture(t)).page();
  await p.setViewportSize({ width: 1280, height: 600 });
  await p.waitForTimeout(300);
  const party = await p.evaluate(() => nuzlocke.v1.get().members.filter((m) => m.slot).map((m) => m.id));
  const top = () => p.locator("#details").evaluate((el) => el.scrollTop);
  await p.locator("#details").evaluate((el) => (el.scrollTop = 300));
  const before = await top();
  assert.ok(before > 100);
  await clickImage(p, 720, 170);
  await current(p, party[1]);
  assert.equal(await top(), before);

  await p.setViewportSize({ width: 390, height: 700 });
  await p.waitForTimeout(300);
  assert.ok((await p.locator("#member-form").boundingBox()).y > 600);
  await clickImage(p, 1160, 170);
  await current(p, party[2]);
  await p.waitForFunction(() => {
    const r = document.querySelector(".member-heading").getBoundingClientRect();
    return r.top >= 0 && r.bottom < innerHeight;
  });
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

test("the result flips locally, follows journal edits and downloads the complete timeline", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const toggle = p.locator("#flip-result");
  const history = p.locator("#result-history");
  await toggle.click();
  await history.getByText(/No events yet/).waitFor();
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ game: "red", title: "New journey", guided: true, starter: "Squirtle" });
    api.command({ action: "log", entry: { kind: "skip", step: "Route 1" } });
    api.command({ action: "log", entry: { kind: "win", step: "Route 22", opponent: "Youngster", deaths: [] } });
    const id = api.command({ action: "add", species: "Pidgey" }).id;
    api.command({ action: "log", entry: { kind: "win", step: "Brock", note: "That was close!",
      deaths: [id], causes: { [id]: "Bide" } } });
  });
  await history.getByText("Bide", { exact: true }).waitFor();
  const other = await f.page();
  await other.evaluate((id) => window.nuzlocke.v1.open(id), await p.evaluate(() => window.nuzlocke.v1.get().id));
  assert.equal(await other.evaluate(() => window.nuzlocke.v1.resultView()), "team");
  assert.equal(await history.locator('[data-kind="death"]').count(), 1);
  assert.equal(await history.getByText(/Skipped|Youngster/).count(), 0);
  assert.equal(await history.locator('[data-kind="win"]').count(), 1);
  assert.equal(await history.locator(".battle .trainer").count(), 1);
  assert.equal(await history.locator(".battle .casualty").count(), 1);
  await history.getByText("Boulder Badge").waitFor();
  await history.getByText("That was close!").waitFor();
  await other.evaluate(() => window.nuzlocke.v1.command({
    action: "log", entry: { kind: "note", step: "Route 3", note: "Hello <img> & friends" },
  }));
  await history.getByText("Hello <img> & friends").waitFor();
  assert.equal(await history.locator(".comment img").count(), 0);
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.resultView()), "timeline");
  assert.equal(await p.locator("#viewport").evaluate((el) => el.inert), true);
  const [download] = await Promise.all([p.waitForEvent("download"), p.click("#download")]);
  assert.equal(download.suggestedFilename(), "nuzlocke-timeline.png");
  const timeline = await readFile(await download.path());
  assert.equal(timeline.readUInt32BE(16), 1440);
  const sizes = await p.evaluate(async () => {
    const api = window.nuzlocke.v1;
    const image = await createImageBitmap(await api.timelinePng());
    const team = await createImageBitmap(await api.png());
    return [image.height, team.height];
  });
  assert.deepEqual(sizes, [timeline.readUInt32BE(20), 1080]);
  await p.setViewportSize({ width: 390, height: 844 });
  await p.emulateMedia({ reducedMotion: "reduce" });
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  assert.equal(await p.evaluate(async () =>
    (await createImageBitmap(await window.nuzlocke.v1.timelinePng())).height), sizes[0]);
  assert.ok(await history.evaluate((el) => el.scrollWidth === el.clientWidth && el.scrollHeight > el.clientHeight));
  await toggle.press("Enter");
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.resultView()), "team");
  await p.click("#zoom-in");
  const state = () => p.evaluate(() => window.nuzlocke.v1.viewport());
  const before = await state();
  await p.evaluate(() => window.nuzlocke.v1.resultView("timeline"));
  assert.equal(await toggle.getAttribute("aria-pressed"), "true");
  await toggle.click();
  assert.deepEqual(await state(), before);
  await assert.rejects(p.evaluate(() => window.nuzlocke.v1.resultView("unknown")), /Unknown result view/);
});

async function sizeTimeline(p, width) {
  await p.setViewportSize({ width, height: 844 });
  // The split pane updates its width after the viewport changes.
  await p.waitForFunction(wide => {
    const size = document.querySelector("#event-sheet").clientWidth;
    return wide ? size > 655 : size > 250 && size <= 455;
  }, width > 655);
}

test("Unova victories show leader portraits with the battle note and casualties together", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  await p.emulateMedia({ reducedMotion: "reduce" });
  await p.setViewportSize({ width: 390, height: 844 });
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ game: "black", guided: true, starter: "Oshawott" });
    const id = api.command({ action: "add", species: "Patrat" }).id;
    api.command({ action: "log", entry: { kind: "win", step: "Cilan", deaths: [] } });
    api.command({ action: "log", entry: { kind: "win", step: "Lenora", deaths: [id],
      note: "Close call", causes: { [id]: "Take Down" } } });
    api.resultView("timeline");
  });
  const history = p.locator("#result-history");
  const fights = history.locator(".battle");
  await fights.last().locator(".casualty").getByText("Take Down").waitFor();
  assert.equal(await fights.count(), 2);
  assert.equal(await history.locator(".event.death").count(), 0);
  assert.equal(await fights.first().locator(".casualty").count(), 0);
  assert.match(await fights.last().innerText(), /Lenora[\s\S]+Basic Badge[\s\S]+Close call[\s\S]+Patrat/);
  for (const fight of await fights.all()) {
    const team = fight.locator(".winners");
    assert.deepEqual(await team.locator("img").evaluateAll(imgs => imgs.map(img => img.alt)), ["Oshawott", "Patrat"]);
  }
  for (const width of [390, 1440]) {
    await sizeTimeline(p, width);
    for (const fight of await fights.all()) {
      const team = await fight.locator(".winners").boundingBox();
      const portrait = await fight.locator(".trainer").boundingBox();
      assert.ok(team.x >= portrait.x + portrait.width - 1);
      assert.ok(team.y < portrait.y + portrait.height && portrait.y < team.y + team.height);
    }
    assert.ok(await history.evaluate((el) => el.scrollWidth === el.clientWidth));
  }
  assert.equal(await history.locator(".summary .badge:not(.unearned)").count(), 2);
  const portraits = await fights.locator(".trainer").evaluateAll(async (images) =>
    Promise.all(images.map(async (img) => { await img.decode(); return [img.naturalWidth, img.naturalHeight]; })));
  assert.deepEqual(portraits, [[256, 128], [256, 128]]);
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.command({ action: "style", style: {
      design: "League", aside: "Top", title: true, sections: ["trainer", "badges"],
      css: ".profile{height:175px;background:#15263a}",
    } });
  });
  const banner = history.locator(".banner");
  await banner.waitFor();
  assert.equal(await banner.evaluate(async img => { await img.decode(); return img.naturalHeight; }), 175);
  assert.equal(await p.evaluate(async () =>
    (await createImageBitmap(await window.nuzlocke.v1.timelinePng())).width), 1440);
});

test("the journal and timeline separate extra battles from the story trainer at that stop", async (t) => {
  const p = await (await fixture(t)).page();
  await p.emulateMedia({ reducedMotion: "reduce" });
  const step = "N · Nimbasa City";
  const event = await p.evaluate((step) => {
    const api = window.nuzlocke.v1;
    api.create({ game: "black", guided: true, starter: "Oshawott" });
    const id = api.command({ action: "add", species: "Herdier", name: "Monroe" }).id;
    const other = api.command({ action: "add", species: "Roggenrola" }).id;
    api.command({ action: "log", entry: { kind: "win", step, deaths: [other] } });
    api.command({ action: "log", entry: { kind: "win", step, opponent: "Lady Colette",
      deaths: [id], causes: { [id]: "Emolga’s Pursuit at Nimbasa City Gym" } } });
    api.resultView("timeline");
    return api.journal().events.find(e => e.kind === "death" && e.member === id);
  }, step);
  assert.equal(event.step, step);
  assert.equal(event.opponent, "Lady Colette");
  const battle = p.locator("#result-history .battle").filter({ hasText: "Monroe" });
  await battle.waitFor();
  assert.equal(await battle.locator(".opponent strong").innerText(), "Lady Colette");
  assert.equal(await battle.locator(".opponent .facts").innerText(), "Nimbasa City");
  assert.match(await battle.locator(".casualty").innerText(), /Emolga’s Pursuit at Nimbasa City Gym/);
  const story = p.locator("#result-history .battle").filter({ hasText: "Roggenrola" });
  const fontSize = (el) => el.evaluate(node => parseFloat(getComputedStyle(node).fontSize));
  for (const width of [1440, 320]) {
    await sizeTimeline(p, width);
    const header = battle.locator(".match");
    assert.ok((await header.boundingBox()).height < (await story.locator(".match").boundingBox()).height);
    assert.ok(await fontSize(battle.locator(".opponent strong")) < await fontSize(story.locator(".opponent strong")));
    assert.equal(await fontSize(battle.locator(".casualty strong")), await fontSize(story.locator(".casualty strong")));
    assert.ok(await header.evaluate(el => el.scrollWidth <= el.clientWidth));
  }
  const log = p.locator("#journey-log [role=listitem]").filter({ hasText: "Monroe" });
  assert.equal(await log.locator("button").textContent(), "Nimbasa City");
  assert.equal(await p.locator("#journey-log button").getByText(step, { exact: true }).count(), 1);
});

test("one offline checkpoint download contains both full images and the same portable save", async (t) => {
  const p = await (await fixture(t)).page();
  await p.setViewportSize({ width: 320, height: 715 });
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await p.locator("#zoom-in").click();
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.command({ action: "set", member: "pidgey", field: "name", value: "Local edit" });
    api.resultView("timeline");
  });
  const dialog = p.getByRole("dialog", { name: "Download checkpoint" });
  const name = dialog.getByRole("textbox");
  await p.locator("#download-checkpoint").click();
  assert.equal(await name.inputValue(), "01");
  await name.fill("../unsafe");
  const download = dialog.getByRole("button", { name: "Download ZIP" });
  assert.ok(await download.isDisabled());
  await name.fill("009");
  const files = ["009-team.png", "009-timeline.png", "009.nuz"];
  assert.deepEqual(await dialog.locator("dd").allTextContents(), files);
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
  const [file] = await Promise.all([p.waitForEvent("download"), name.press("Enter")]);
  assert.equal(file.suggestedFilename(), "009.zip");
  const archive = unzipSync(await readFile(await file.path()));
  assert.deepEqual(Object.keys(archive), files);
  const hashes = await p.evaluate(async () => {
    const api = window.nuzlocke.v1;
    const bytes = [await (await api.png()).arrayBuffer(), await (await api.timelinePng()).arrayBuffer(), api.exportRun()];
    return Promise.all(bytes.map(async data =>
      Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", data))).join()));
  });
  assert.deepEqual(files.map(f => [...createHash("sha256").update(archive[f]).digest()].join()), hashes);
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.resultView()), "timeline");
  await p.getByRole("button", { name: "Menu", exact: true }).click();
  await p.locator("#export-checkpoint").click();
  assert.equal(await name.inputValue(), "010");
  await dialog.getByText("Cancel").click();
  const imported = await p.evaluate(bytes => {
    const api = window.nuzlocke.v1;
    const run = api.importRun(new Uint8Array(bytes), "Restored").run;
    return [run.members.some(m => m.name === "Local edit"), api.nextCheckpointName()];
  }, [...archive["009.nuz"]]);
  assert.deepEqual(imported, [true, "01"]);
});

test("checkpoint ZIP API validates filenames and freezes the run before rendering", async (t) => {
  const p = await (await fixture(t)).page();
  const result = await p.evaluate(async () => {
    const api = window.nuzlocke.v1;
    const rejected = [];
    for (const bad of ["", "   ", "../file", "A\\B", "aux", "a".repeat(65), 1]) {
      try { await api.checkpointZip(bad); } catch (error) { rejected.push(error.status); }
    }
    const bytes = api.exportRun();
    const pending = api.checkpointZip("  Élite 04  ");
    api.command({ action: "set", member: "pidgey", field: "name", value: "Later" });
    const file = await pending;
    const archive = await new Promise(resolve => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(",")[1]);
      reader.readAsDataURL(file);
    });
    return { rejected, bytes: [...bytes], archive, name: file.name, type: file.type, next: api.nextCheckpointName() };
  });
  assert.deepEqual(result.rejected, Array(7).fill(422));
  assert.equal(result.name, "Élite 04.zip");
  assert.equal(result.type, "application/zip");
  assert.equal(result.next, "01");
  const files = unzipSync(Buffer.from(result.archive, "base64"));
  assert.deepEqual([...files["Élite 04.nuz"]], result.bytes);
});
