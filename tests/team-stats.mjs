import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, synced } from "./browser-fixture.mjs";

test("attempt picks stay local, react to other editors and start a clean attempt offline", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const [first, current] = await p.evaluate(() => {
    const a = window.nuzlocke.v1;
    const game = { game: "emerald", guided: true, starter: "Treecko" };
    const first = a.create({ ...game, title: "Practice" }).run;
    a.create({ ...game, title: "Backup" });
    const active = a.create({ ...game, title: "Challenge", trainer: { levelCap: "44", notes: "Private" } }).run;
    return [first.id, active.id];
  });
  await synced(p);
  const other = await f.page();
  await other.evaluate(([first, current]) => {
    const a = window.nuzlocke.v1;
    a.open(current);
    if (a.attemptSelection().length) throw Error("Another browser's choices");
    a.open(first);
  }, [first, current]);
  await p.setViewportSize({ width: 360, height: 775 });
  await p.click("#game-tab");
  await p.click("#game-report");
  await p.click("#report-attempts");
  const r = p.locator("#run-report");
  await r.getByLabel(/Practice/).check();
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.attemptSelection()), [first]);
  await other.evaluate(() => {
    const a = window.nuzlocke.v1;
    a.command({ action: "event", event: { kind: "battle", result: "wipe", step: "Brawly",
      deaths: [{ member: a.get().members[0].id, cause: "Arm Thrust" }] } });
  });
  await synced(other);
  await r.getByText("Arm Thrust", { exact: true }).waitFor();
  assert.equal(await r.locator(".attempt-results").getByText("Backup").count(), 0);
  await r.getByText("Start a fresh attempt", { exact: true }).click();
  await r.getByLabel("New run name").fill("Try again");
  await r.getByLabel("Starter", { exact: true }).selectOption("Mudkip");
  assert(await r.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await r.getByRole("button", { name: "Create attempt" }).click();
  await r.waitFor({ state: "hidden" });
  const before = await p.evaluate(() => {
    const a = window.nuzlocke.v1, run = a.get();
    return [run.title, run.members.map((m) => m.species), run.trainer?.levelCap ?? null, a.attemptSelection(), a.compareAttempts().totals.deaths];
  });
  assert.deepEqual(before, ["Try again", ["Mudkip"], null, [current, first], 1]);
  await p.context().setOffline(false);
  await synced(p);
  await p.reload();
  await synced(p);
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.attemptSelection()), [current, first]);
  await other.waitForFunction(() => window.nuzlocke.v1.list().some((r) => r.title === "Try again"));
  assert.deepEqual(await other.evaluate(() => window.nuzlocke.v1.attemptSelection()), []);
});

test("a Generationlocke keeps past deaths in storage and starts the next report at zero", async (t) => {
  const p = await (await fixture(t)).page();
  const ids = await p.evaluate(() => {
    const a = window.nuzlocke.v1;
    const first = a.create({ game: "emerald", guided: true, starter: "Torchic" }).run;
    const member = first.members[0].id;
    a.command({ action: "event", event: { kind: "death", deaths: [{ member, cause: "Poison" }] } });
    const next = a.command({ action: "next", game: "black", starter: "Snivy", members: [member] }).run;
    return [first.id, next.id, member];
  });
  await synced(p);
  await p.click("#game-tab");
  await p.click("#game-report");
  const report = p.locator("#run-report");
  await report.getByRole("button", { name: "Deaths", exact: true }).click();
  await report.getByText("No deaths recorded.", { exact: true }).waitFor();
  assert.deepEqual(await p.evaluate(([first, next, member]) => {
    const a = window.nuzlocke.v1;
    a.open(first);
    const previous = a.runReport().deaths;
    a.open(next);
    return [previous, a.runReport().deaths, a.get().journal.find((e) => e.id === member).causes[member]];
  }, ids), [1, 0, "Poison"]);
});

test("Log event follows route, method and species in strict runs and warns about the dupes clause", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => {
    const a = window.nuzlocke.v1;
    a.create({ game: "red", guided: true, strict: true, starter: "Squirtle" });
    a.command({ action: "add", species: "Pidgeotto", level: 22 });
  });
  await synced(p);
  await p.click("#game-tab");
  await p.click("#game-event");
  const d = p.locator("#manual-event");
  await d.getByLabel("Event location").selectOption("Route 1");
  await d.getByText(/Already caught Pidgeotto/).waitFor();
  const options = (label) => d.getByLabel(label).locator("option").evaluateAll((o) => o.map((opt) => opt.value));
  assert.deepEqual(await options("Encounter method"), ["Grass"]);
  assert.deepEqual(await options("Caught species"), ["Pidgey", "Rattata"]);
  await d.getByLabel("Caught species").selectOption("Rattata");
  assert.deepEqual(await options("Catch level"), ["2", "3", "4"]);
  assert.equal(await d.getByText(/Already caught/).count(), 0);
  await d.getByLabel("Catch level").selectOption("4");
  await d.getByLabel("Catch nickname").fill("Crumb");
  await p.click("#event-submit");
  await d.waitFor({ state: "hidden" });
  await synced(p);
  const m = await p.evaluate(() => window.nuzlocke.v1.get().members.at(-1));
  assert.deepEqual([m.name, m.species, m.level, m.details.method, m.details.met], ["Crumb", "Rattata", 4, "Grass", "Route 1"]);
});

test("manual event recording on a community map works offline and reaches another editor", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const id = await p.evaluate(() => window.nuzlocke.v1.create({
    game: "emerald", customGame: { name: "Cloudbreak", gen: 3 },
    trainer: { areas: "Summit\nSeashore", checkpoints: "[ ] Gale" },
  }).run.id);
  await synced(p);
  const other = await f.page();
  await other.evaluate((id) => window.nuzlocke.v1.open(id), id);
  await p.setViewportSize({ width: 354, height: 725 });
  await p.click("#game-tab");
  const d = p.locator("#manual-event");
  const pick = (key) => d.locator('[value="' + key + '"]').first().click();
  const confirm = async () => {
    assert(await d.evaluate((el) => el.scrollWidth <= el.clientWidth));
    await p.click("#event-submit");
    await d.waitFor({ state: "hidden" });
  };
  const open = async (kind) => { await p.click("#game-event"); await pick(kind); };
  await open("catch");
  await d.getByLabel("Event location").selectOption("Seashore");
  await d.getByLabel("Caught species").fill("Wingull");
  await d.getByLabel("Catch level").fill("12");
  await d.getByLabel("Catch nickname").fill("Scout");
  await confirm();
  await synced(p);
  await other.waitForFunction(() => window.nuzlocke.v1.get().members.length === 1);
  await open("miss");
  await other.evaluate(() => window.nuzlocke.v1.command({ action: "rename", title: "New title" }));
  await d.getByText(/Your run has changed/).waitFor();
  assert(await p.locator("#event-submit").isDisabled());
  await d.getByRole("button", { name: "Refresh", exact: true }).click();
  await d.getByLabel("Event location").selectOption("Summit");
  await confirm();
  await synced(p);
  await p.context().setOffline(true);
  await open("checkpoint");
  await d.getByLabel("New level cap").fill("17");
  await confirm();
  await open("battle");
  await d.getByLabel("Battle result").selectOption("wipe");
  await d.locator(".tracking-battle-fields select").last().selectOption("Summit");
  await d.getByPlaceholder("Trainer or wild Pokémon").fill("Avi");
  await d.locator(".event-loss input[type=checkbox]").check();
  await d.getByLabel("Cause of death for Scout").fill("Rock Slide");
  await confirm();
  await p.click("#game-report");
  const report = p.locator("#run-report");
  await report.getByText("Gale", { exact: true }).waitFor();
  await report.getByText("Events", { exact: true }).click();
  await report.getByText(/Scout — Rock Slide/).waitFor();
  await p.click("#report-event");
  await pick("note");
  await d.getByLabel("Event note").fill("A close call");
  await confirm();
  await report.getByText("A close call").waitFor();
  await p.context().setOffline(false);
  await synced(p);
  await other.waitForFunction(() => window.nuzlocke.v1.runReport().events.length === 5);
  const remote = await other.evaluate(() => window.nuzlocke.v1.runReport());
  assert.deepEqual([remote.next.cap, remote.deaths, remote.fights.wipes, remote.encounters.missed], [17, 1, 1, 1]);
  await p.evaluate(() => window.nuzlocke.v1.undo());
  await report.getByText("A close call").waitFor({ state: "hidden" });
});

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
