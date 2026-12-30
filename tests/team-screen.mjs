import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, synced } from "./browser-fixture.mjs";

async function prepare(p) {
  const id = await p.evaluate(() => {
    const a = window.nuzlocke.v1;
    return a.create({ game: "violet", title: "Challenge", guided: true, starter: "Sprigatito" }).id;
  });
  await synced(p);
  await p.locator("#game-tab").click();
  await p.locator("#connect-game").click();
  const d = p.locator("#tracking");
  await d.getByRole("button", { name: "Team image" }).click();
  return { id, d };
}

test("a local screenshot reads name, level and HP, isolates a crop, stays optional and works offline on a second read", async (t) => {
  const p = await (await fixture(t)).page();
  const { d } = await prepare(p);
  await p.evaluate(async () => { await navigator.serviceWorker.ready; });
  await p.waitForFunction(() => navigator.serviceWorker.controller);
  const cached = () => p.evaluate(async () => {
    const names = await caches.keys();
    const requests = await Promise.all(names.map(async (n) => (await caches.open(n)).keys()));
    return requests.flat().filter((r) => /team-ocr-|eng\.traineddata-/.test(r.url)).length;
  });
  assert.equal(await cached(), 0);
  const requests = [];
  p.context().on("request", (r) => {
    if (!["blob:", "data:"].some((v) => r.url().startsWith(v)))
      requests.push([new URL(r.url()).origin, r.method()]);
  });
  // A synthetic list uses ordinary system text. No fixture, game image or
  // outside model service is needed to exercise real OCR in the browser.
  const image = await p.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 520; c.height = 170;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = "#111";
    ctx.font = "26px Arial";
    ctx.fillText("Sprigatito     Lv. 14      40/40", 26, 46);
    ctx.fillText("Lechonk       Lv. 13      0/38", 26, 93);
    ctx.fillText("Pawmi          Lv. 12      21/30", 26, 140);
    return c.toDataURL().split(",")[1];
  });
  await d.locator(".screen-picker input[type=file]").setInputFiles({
    name: "team.png", mimeType: "image/png", buffer: Buffer.from(image, "base64"),
  });
  await d.getByText("Possible faint", { exact: true }).waitFor({ timeout: 20000 });
  assert.equal(await d.locator(".screen-row").count(), 3);
  assert.equal(await d.getByLabel("Level 1", { exact: true }).inputValue(), "14");
  assert.equal(await d.getByLabel("Species 2").inputValue(), "Lechonk");
  assert.equal(await d.getByLabel("Record death 2").isChecked(), false);
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.get().members.length), 1);
  assert.equal(await cached(), 2);
  for (const request of requests) assert.deepEqual(request, [new URL(p.url()).origin, "GET"]);
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  const frame = d.locator(".screen-frame");
  await frame.scrollIntoViewIfNeeded();
  const b = await frame.boundingBox();
  await p.mouse.move(b.x + 2, b.y + 1);
  await p.mouse.down();
  await p.mouse.move(b.x + b.width - 4, b.y + b.height * .38, { steps: 6 });
  await p.mouse.up();
  await d.getByRole("button", { name: "Read selection" }).click();
  await d.getByLabel("Level 1", { exact: true }).waitFor({ timeout: 20000 });
  assert.equal(await d.locator(".screen-row").count(), 1);
  await d.getByRole("button", { name: "Preview changes" }).click();
  await d.getByRole("button", { name: "Apply changes" }).click();
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.get().members.map((m) => [m.species, m.level])),
    [["Sprigatito", 14]]);
  await p.context().setOffline(false);
  await synced(p);
});

test("image matches require review, keep deaths unchecked, sync and undo together and refuse stale edits", async (t) => {
  const f = await fixture(t), p = await f.page();
  await p.setViewportSize({ width: 360, height: 790 });
  const { id, d } = await prepare(p);
  const other = await f.page();
  await other.evaluate((id) => window.nuzlocke.v1.open(id), id);
  const text = "Sprigatito Lv. 12 33/33\nSalty Lv. 11\n0/31\nPawmi Lv. 14 26/26";
  const draft = await p.evaluate((text) => window.nuzlocke.v1.tracking.readTeamScreen({ text }), text);
  assert.equal(draft.rows[1].possibleLoss, true);
  await d.getByLabel("Team text").fill(text);
  await d.getByRole("button", { name: "Review team" }).click();
  assert.equal(await d.getByLabel("Match 1").inputValue(), draft.rows[0].member);
  assert.equal(await d.getByLabel("Match 2").inputValue(), "");
  await d.getByLabel("Match 2").selectOption("new");
  await d.getByLabel("Species 2").fill("Nacli");
  assert.equal(await d.getByLabel("Nickname 2").inputValue(), "Salty");
  await d.getByLabel("Record death 2").check();
  await d.getByLabel("Cause 2").fill("Low Kick");
  await d.getByRole("button", { name: "Preview changes" }).click();
  await d.getByText("Salty (Nacli)").waitFor();
  await d.getByRole("button", { name: "Edit matches" }).click();
  assert.equal(await d.getByLabel("Cause 2").inputValue(), "Low Kick");
  assert(await d.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await d.getByRole("button", { name: "Preview changes" }).click();
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.get().members.length), 1);
  await d.getByRole("button", { name: "Confirm 1 death" }).click();
  await synced(p);
  await other.waitForFunction(() => window.nuzlocke.v1.runReport().deaths === 1);
  const after = await other.evaluate(() => {
    const a = window.nuzlocke.v1;
    return [a.get().members.map((m) => [m.name, m.slot]), a.runReport().memorial[0].cause];
  });
  assert.deepEqual(after, [[["Sprigatito", 1], ["Salty", 0], ["Pawmi", 2]], "Low Kick"]);
  await p.evaluate(() => window.nuzlocke.v1.undo());
  await synced(p);
  await other.waitForFunction(() => window.nuzlocke.v1.get().members.length === 1);
  assert.equal(await other.evaluate(() => window.nuzlocke.v1.runReport().deaths), 0);
  await p.locator("#connect-game").click();
  await d.getByLabel("Team text").fill(text);
  await d.getByRole("button", { name: "Review team" }).click();
  await d.getByRole("button", { name: "Preview changes" }).click();
  await other.evaluate(() => window.nuzlocke.v1.command({ action: "event", event: { kind: "note", note: "New note" } }));
  await synced(other);
  await p.waitForFunction(() => window.nuzlocke.v1.get().journal.at(-1).note === "New note");
  await d.getByRole("button", { name: "Apply changes" }).click();
  await d.locator(".screen-caution").filter({ hasText: /changed/i }).waitFor();
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.get().members.length), 1);
});
