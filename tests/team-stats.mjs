import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, synced } from "./browser-fixture.mjs";

test("run stats follow edits, and custom stats reach other tabs, undo and the image", async (t) => {
  const f = await fixture(t);
  const [p, other] = [await f.page(), await f.page()];
  await p.getByRole("tab", { name: "Trainer" }).click();
  const stats = p.locator("#run-stats");
  assert.match(await stats.textContent(), /Average level.*Common types/);
  const cap = p.locator("#trainer-levelCap");
  await cap.fill("abc");
  await cap.press("Enter");
  assert.match(await p.locator("#trainer-error").textContent(), /1 to 255/);
  assert.equal(await cap.inputValue(), "");
  await cap.fill("8");
  await cap.press("Enter");
  await stats.getByText(/Mabel \(10\), Rocky \(9\)/).waitFor();
  const own = p.getByRole("textbox", { name: "Your stats" });
  await own.fill("Wipes: 2\nFavorite: <Pip>");
  await own.blur();
  await synced(p);
  await other.waitForFunction(() => window.nuzlocke.v1.stats().custom.length === 2);
  await p.getByRole("tab", { name: "Style" }).click();
  await p.locator("#image-sections").getByLabel("Record").check();
  const hash = () => p.evaluate(async () => {
    const png = await (await window.nuzlocke.v1.png()).arrayBuffer();
    return [...new Uint8Array(await crypto.subtle.digest("SHA-256", png))].join();
  });
  // Stats sit in Record, and one with markup in it still draws.
  const withStats = await hash();
  await p.evaluate(() => window.nuzlocke.v1.command({ action: "trainer", key: "stats", value: "" }));
  assert.notEqual(await hash(), withStats);
  await p.locator("header #undo").click();
  await p.waitForFunction(() => window.nuzlocke.v1.stats().custom.length === 2);
  assert.equal(await hash(), withStats);
});

test("run report explains a wipe, filters the memorial and reacts to undo at phone width", async (t) => {
  const p = await (await fixture(t)).page();
  const data = await p.evaluate(() => {
    const a = window.nuzlocke.v1;
    a.create({ game: "black", starter: "Oshawott", title: "Report", guided: true });
    const tracker = a.tracking;
    tracker.startLive({ source: "custom" });
    const party = [{ key: "a", species: "Oshawott", level: 17, hp: 40, maxHp: 40 },
      { key: "b", name: "Pip", species: "Pidove", hp: 12, maxHp: 28, level: 13, area: "Route 3", metLevel: 10 }];
    tracker.apply(tracker.push({ party, badges: [], missed: ["Route 2"] }).pending.id);
    const review = tracker.push({ party, badges: [], wipe: true }).pending;
    tracker.apply(review.id, [{ member: review.party[1].member, cause: "Retaliate" }], { result: "wipe", step: "Lenora" });
    tracker.disconnect();
    const copy = a.runReport();
    copy.memorial[0].name = "Changed";
    return a.runReport();
  });
  assert.equal(data.deaths, 1);
  assert.equal(data.memorial[0].name, "Pip");
  assert.equal(data.encounters.percent, 50);
  await synced(p);
  await p.getByRole("tab", { name: "Game", exact: true }).click();
  await p.getByRole("button", { name: "Run report", exact: true }).click();
  const modal = p.locator("#run-report");
  await modal.getByText("Deaths and retries").waitFor();
  await modal.getByRole("button", { name: "Battles", exact: true }).click();
  await modal.getByLabel("Show records").selectOption("wipe");
  await modal.getByText("Lenora", { exact: true }).waitFor();
  assert.equal(await modal.locator(".report-icons img.fallen").count(), 1);
  await p.setViewportSize({ width: 338, height: 672 });
  for (const section of ["Overview", "Encounters", "Battles", "Deaths"]) {
    await modal.getByRole("button", { name: section, exact: true }).click();
    assert(await modal.evaluate((node) => node.scrollWidth <= node.clientWidth));
  }
  await modal.getByLabel("Search report").fill("retaliate");
  await modal.getByText("Pip · Pidove").waitFor();
  await p.evaluate(() => window.nuzlocke.v1.undo());
  await modal.getByText("No matching records.").waitFor();
  await modal.getByLabel("Search report").fill("");
  await modal.getByText("No deaths recorded.").waitFor();
  await modal.getByRole("button", { name: "Close" }).click();
  await p.getByRole("tab", { name: "Trainer", exact: true }).click();
  await p.getByText("View report", { exact: true }).click();
  await modal.getByText("1 of 2 caught").waitFor();
});
