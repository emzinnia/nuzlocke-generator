import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, synced } from "./browser-fixture.mjs";

test("strict level clicks offer one batch, save multiple moves together and undo without losing levels", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => {
    window.nuzlocke.v1.create({
      game: "black", strict: true, guided: true, starter: "Oshawott",
      starterProfile: { name: "Jackson", details: { move1: "Tackle", move2: "Tail Whip" } },
    });
  });
  await synced(p);
  const dialog = p.locator("#learn-dialog");
  const current = dialog.locator("#learn-current button");
  const offers = dialog.locator("#learn-offers button");
  for (let i = 0; i < 12; i++) {
    await p.click("#up");
    assert.ok(await dialog.isHidden());
  }
  await dialog.waitFor();
  assert.equal(await p.locator("#level").inputValue(), "17");
  assert.match(await p.locator("#learn-title").innerText(), /Jackson · Lv. 17/);
  assert.deepEqual(await offers.evaluateAll((nodes) => nodes.map((n) => n.firstChild.textContent)),
    ["Water Gun", "Water Sport", "Focus Energy", "Razor Shell"]);
  await p.setViewportSize({ width: 320, height: 568 });
  assert.ok(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth));
  assert.ok((await current.first().boundingBox()).x < (await offers.first().boundingBox()).x);
  await offers.first().click();
  await offers.last().click();
  await offers.nth(2).click();
  assert.ok(await p.locator("#learn-save").isDisabled());
  await current.nth(1).click();
  await p.click("#learn-save");
  await synced(p);
  const moves = () => p.evaluate(() => window.nuzlocke.v1.get().members[0].details);
  assert.deepEqual(await moves(), { move1: "Tackle", move2: "Focus Energy", move3: "Water Gun", move4: "Razor Shell" });
  await p.evaluate(() => window.nuzlocke.v1.undo());
  await synced(p);
  assert.deepEqual(await moves(), { move1: "Tackle", move2: "Tail Whip" });
  assert.equal(await p.locator("#level").inputValue(), "17");
  await p.waitForTimeout(950);
  assert.ok(await dialog.isHidden());
});

test("strict evolution combines both stages, handles empty levels and keeps moves when dismissed", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ game: "black", strict: true, guided: true });
    api.command({ action: "add", species: "Dewott", level: 35,
      details: { move1: "Tackle", move2: "Tail Whip", move3: "Water Gun", move4: "Razor Shell" } });
  });
  await synced(p);
  await p.click("#up");
  await p.click("#evolve");
  const dialog = p.locator("#learn-dialog");
  await dialog.waitFor();
  const offers = dialog.locator("#learn-offers button");
  assert.equal(await offers.count(), 2);
  assert.match(await offers.first().innerText(), /Encore/);
  assert.match(await offers.last().innerText(), /Slash/);
  await p.click("#learn-current button:first-child");
  await offers.last().click();
  await p.click("#learn-keep");
  await synced(p);
  const member = await p.evaluate(() => window.nuzlocke.v1.get().members[0]);
  assert.equal(member.level, 36);
  assert.equal(member.species, "Samurott");
  assert.equal(member.details.move1, "Tackle");
  await p.click("#up");
  await p.waitForTimeout(950);
  assert.ok(await dialog.isHidden());

  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ game: "sword", strict: true, guided: true });
    api.command({ action: "add", species: "Magikarp", level: 20 });
  });
  await p.click("#evolve");
  await dialog.waitFor();
  assert.equal(await offers.count(), 1);
  assert.match(await offers.first().innerText(), /Bite[\s\S]*Evolution/);
  assert.deepEqual(await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    return api.learnedMoves({ member: api.get().members[0].id, from: "evolution" });
  }), [{ level: 0, move: "Bite" }]);
  await offers.first().click();
  await p.click("#learn-save");
  await p.context().setOffline(false);
  await synced(p);
  await p.reload();
  await synced(p);
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.get().members[0].details.move1), "Bite");
});

test("typed level jumps respect corrections, strict mode and moves changed in another editor", async (t) => {
  const f = await fixture(t);
  const a = await f.page(), b = await f.page();
  const dialog = a.locator("#learn-dialog");
  const setLevel = async (n) => {
    await a.fill("#level", String(n));
    await a.press("#level", "Enter");
  };
  await setLevel(30);
  await a.waitForTimeout(950);
  assert.ok(await dialog.isHidden());

  const id = await a.evaluate(() => window.nuzlocke.v1.create({
    game: "black", strict: true, guided: true, starter: "Oshawott",
  }).id);
  await synced(a);
  await b.waitForFunction((id) => window.nuzlocke.v1.list().some((run) => run.id === id), id);
  await b.evaluate((id) => window.nuzlocke.v1.open(id), id);
  await setLevel(29);
  await a.click("#down");
  await dialog.waitFor();
  const offers = dialog.locator("#learn-offers button");
  assert.equal(await offers.count(), 7);
  assert.match(await offers.last().innerText(), /Revenge/);
  assert.ok(await b.locator("#learn-dialog").isHidden());
  await offers.nth(1).click();
  await b.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.command({ action: "moves", member: api.get().members[0].id, moves: ["Water Gun"] });
  });
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual(await a.evaluate(() => window.nuzlocke.v1.get().members[0].details), { move1: "Water Gun" });
  await a.click("#up");
  await dialog.waitFor();
  assert.equal(await offers.count(), 1);
  assert.match(await offers.first().innerText(), /Aqua Jet/);
  await a.keyboard.press("Escape");
  assert.ok(await dialog.isHidden());
  assert.equal(await a.inputValue("#level"), "29");
});
