import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium, firefox, webkit } from "playwright";
import { fixture, synced } from "./browser-fixture.mjs";
import { level, rename, named, openLibrary, card, titleRun } from "./team-helpers.mjs";

test("folders organize runs one level deep and preserve copies and trashed runs", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  await openLibrary(p);
  await p.locator("#new-folder").click();
  await p.locator("#folder-name").fill(" Kaizo Runs ");
  await p.locator("#confirm-folder").click();
  const folder = p.getByRole("button", { name: "Open folder Kaizo Runs" });
  assert.equal(await folder.locator("small").innerText(), "0");
  await card(p, "Pokémon Red").locator(".move").click();
  await p.locator("#move-destination").selectOption({ label: "Kaizo Runs" });
  await p.locator("#confirm-folder").click();
  assert.equal(await p.locator(".run-card").count(), 0);
  assert.equal(await folder.locator("small").innerText(), "1");
  await folder.click();
  assert.ok(await p.locator("#new-folder").isHidden());
  await card(p, "Pokémon Red").locator(".copy").click();
  assert.equal(await p.locator("#run-folder option:checked").innerText(), "Kaizo Runs");
  await titleRun(p, "Blue Kaizo");
  await synced(p);
  await p.reload();
  await synced(p);
  assert.equal(await p.locator("#game-crumb").innerText(), "Kaizo Runs");
  await openLibrary(p);
  assert.equal(await p.locator(".run-card").count(), 2);
  await card(p, "Blue Kaizo").locator(".delete").click();
  await p.locator("#confirm-run").click();
  await p.locator("#trash").click();
  await p.getByRole("button", { name: "Restore Blue Kaizo" }).click();
  await openLibrary(p);
  await p.locator("#rename-folder").click();
  await p.locator("#folder-name").fill("Challenges");
  await p.locator("#confirm-folder").click();
  assert.equal(await p.locator("#library-heading").innerText(), "Challenges");
  await card(p, "Pokémon Red").locator(".move").click();
  await p.locator("#move-destination").selectOption("");
  await p.locator("#confirm-folder").click();
  assert.equal(await p.locator(".run-card").count(), 1);
  await p.locator("#delete-folder").click();
  await p.locator("#confirm-folder").click();
  assert.equal(await p.locator(".folder-card").count(), 0);
  assert.equal(await p.locator(".run-card").count(), 2);
  await p.locator("#close-library").click();
  await p.locator("#undo").click();
  assert.equal(await p.locator("#game-crumb").innerText(), "Challenges");
  await p.locator("#redo").click();
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.folders()), []);
});

test("folder API works offline, rejects nesting and syncs only this browser's tabs", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const other = await f.page();
  const [tab] = await Promise.all([
    p.waitForEvent("popup"),
    p.evaluate(() => { window.open(location.href); }),
  ]);
  await synced(tab);
  const id = await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    const id = api.createFolder("Main", "red");
    api.renameFolder(id, "Kanto");
    api.folders()[0].runs.length = 0;
    return id;
  });
  await tab.locator("#game-crumb").getByText("Kanto").waitFor();
  assert.deepEqual(await other.evaluate(() => window.nuzlocke.v1.folders()), []);
  await p.context().setOffline(true);
  assert.deepEqual(await p.evaluate((id) => {
    const api = window.nuzlocke.v1;
    return [
      () => api.createFolder("   "),
      () => api.createFolder(" kAntO "),
      () => api.moveRun(id, id),
      () => api.moveRun("red", "gone"),
      () => api.createFolder("Nested", id),
    ].map((attempt) => {
      try { attempt(); } catch (e) { return e.status; }
    });
  }, id), [422, 409, 404, 404, 404]);
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.folders()), [
    { id, name: "Kanto", runs: ["red"] },
  ]);
  await p.setViewportSize({ width: 320, height: 680 });
  await openLibrary(p);
  await card(p, "Pokémon Red").locator(".move").click();
  await p.locator("#move-destination").selectOption("new");
  await p.locator("#folder-name").fill("A".repeat(64));
  await p.locator("#confirm-folder").click();
  await p.locator("#folder-back").click();
  assert.ok(await p.locator("#library").evaluate((el) => el.scrollWidth <= el.clientWidth));
  await p.locator(".folder-card").last().click();
  assert.ok(await p.locator("#library").evaluate((el) => el.scrollWidth <= el.clientWidth));
  assert.ok(await p.locator("#create-run").evaluate((el) =>
    el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight,
  ));
  await p.reload();
  await p.waitForFunction(() => window.nuzlocke?.v1);
  assert.deepEqual(await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    const [first, second] = api.folders();
    api.moveRun("red", first.id);
    api.deleteFolder(second.id);
    return api.folders();
  }), [{ id, name: "Kanto", runs: ["red"] }]);
});

test("new, save shortcut, rename, copy, trash and restore across profiles", async (t) => {
  const f = await fixture(t, { quickCatch: true });
  const a = await f.page(),
    b = await f.page();
  await openLibrary(a);
  await a.locator("#create-run").click();
  await a.locator('#game-results [data-game="leafgreen"]').click();
  await a.locator("#starters").getByRole("button", { name: "Bulbasaur" }).click();
  await titleRun(a, "Green");
  await named(a, "Bulbasaur");
  await a.locator("#name").fill("Sprout");
  await a.keyboard.press("Control+s");
  await named(a, "Sprout");
  await synced(a);
  await openLibrary(b);
  await card(b, "Green").locator(".open-run").click();
  await named(b, "Sprout");
  await openLibrary(a);
  await card(a, "Green").locator(".rename").click();
  await titleRun(a, "Leaves");
  await b.locator("#switch").getByText("Leaves").waitFor();
  await card(a, "Leaves").locator(".copy").click();
  await titleRun(a, "Autumn");
  assert.equal(await a.locator("#game-version").innerText(), "LeafGreen");
  await named(a, "Sprout");
  await a.locator("#up").click();
  await synced(a);
  await level(a, 6);
  await level(b, 5);
  await a.reload();
  await synced(a);
  await level(a, 6);
  await a.setViewportSize({ width: 375, height: 720 });
  await openLibrary(a);
  await card(a, "Leaves").locator(".delete").click();
  await a.locator("#cancel-run").click();
  await card(a, "Leaves").locator(".delete").click();
  await a.locator("#confirm-run").click();
  await b.locator("#empty").waitFor();
  await a.locator("#trash").click();
  await a.getByRole("button", { name: "Restore Leaves" }).click();
  await named(a, "Sprout");
  await b.locator("main").waitFor();
  await openLibrary(a);
  await card(a, "Pokémon Red").locator(".open-run").click();
  await named(a, "Pip");
});
test("offline library changes survive reload, switching runs and a server restart", async (t) => {
  const f = await fixture(t, { quickCatch: true });
  const a = await f.page();
  await a.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await f.stop();
  await a.getByText("Offline", { exact: true }).waitFor();
  await openLibrary(a);
  await a.locator("#create-run").click();
  await a.locator('#game-results [data-game="moon"]').click();
  await titleRun(a, "Night");
  await a.getByRole("img", { name: "Empty party" }).waitFor();
  await a.getByRole("button", { name: "Choose Rowlet", exact: true }).click();
  await named(a, "Rowlet");
  await rename(a, "Moon");
  await a.getByText("Offline · saved here").waitFor();
  await openLibrary(a);
  await card(a, "Pokémon Red").locator(".open-run").click();
  await rename(a, "Sunny");
  await a.getByText("Offline · saved here").waitFor();
  await a.context().setOffline(true);
  await a.reload();
  await named(a, "Sunny");
  await a.locator("#game-version").click();
  for (const [game, mascot] of [["scarlet", "koraidon"], ["violet", "miraidon"]]) {
    const image = a.locator(`#game-results [data-game="${game}"] img`);
    const bytes = await image.evaluate(async (img) => {
      await img.decode();
      return Array.from(new Uint8Array(await (await fetch(img.currentSrc)).arrayBuffer()));
    });
    assert.deepEqual(
      Buffer.from(bytes),
      await readFile(`src/assets/icons/pokemon/regular/${mascot}.png`),
    );
  }
  await a.keyboard.press("Escape");
  await openLibrary(a);
  await card(a, "Night").locator(".open-run").click();
  await named(a, "Moon");
  await f.start();
  await a.context().setOffline(false);
  await synced(a);
  const b = await f.page();
  await named(b, "Sunny");
  await openLibrary(b);
  await card(b, "Night").locator(".open-run").click();
  await named(b, "Moon");
  assert.equal(await b.locator("#game-version").innerText(), "Moon");
});

test("a portable file restores an independent run and rejects damaged input", async (t) => {
  const p = await (await fixture(t)).page();
  const menu = async (id) => {
    await p.locator("#menu-button").click();
    await p.locator(id).click();
  };
  await p.locator("#game-version").click();
  await p.locator('#game-results [data-game="emerald"]').click();
  await rename(p, "Sparrow");
  await synced(p);
  const pending = p.waitForEvent("download");
  await menu("#export-run");
  const download = await pending;
  assert.equal(download.suggestedFilename(), "Pokémon Emerald.nuz");
  const bytes = await readFile(await download.path());
  await p.locator("#game-version").click();
  await p.locator('#game-results [data-game="red"]').click();
  await rename(p, "Original");
  await synced(p);
  const load = async (buffer) => {
    const picking = p.waitForEvent("filechooser");
    await menu("#import-run");
    await (
      await picking
    ).setFiles({ name: "team.nuz", mimeType: "application/octet-stream", buffer });
  };
  await load(bytes.subarray(0, bytes.length - 1));
  await p
    .getByRole("dialog", { name: "Save file error" })
    .getByRole("button", { name: "Close" })
    .click();
  await named(p, "Original");
  await load(bytes);
  await p.locator("#run-preview .save-slot").getByText("Sparrow", { exact: true }).waitFor();
  assert.equal(await p.locator("#run-preview .save-slot").count(), 6);
  assert.equal(await p.locator("#run-preview .save-trainer").innerText(), "Emerald");
  await titleRun(p, "Restored");
  await named(p, "Sparrow");
  assert.equal(await p.locator("#game-version").innerText(), "Emerald");
  await synced(p);
  assert.equal(await p.locator("ol li").first().innerText(), "Pip → Sparrow");
  await openLibrary(p);
  await card(p, "Pokémon Red").locator(".open-run").click();
  await named(p, "Original");
});

test("Start next game carries the winning team to a new Nuzlocke as Champs, offline too", async (t) => {
  const p = await (await fixture(t, { quickCatch: true })).page();
  const api = (fn, arg) => p.evaluate(fn, arg);
  const ids = await api(() => {
    const api = window.nuzlocke.v1;
    const { run } = api.create({ title: "Johto", game: "heartgold", guided: true, starter: "Cyndaquil" });
    api.moveRun(run.id, api.createFolder("Generationlocke"));
    api.command({ action: "set", member: run.members[0].id, field: "name", value: "Ember" });
    const boxed = api.command({ action: "add", species: "Mareep", destination: "0" }).id;
    const [first, second] = ["Geodude", "Oshawott"].map((species) => api.command({ action: "add", species }).id);
    api.command({ action: "log", entry: { kind: "win", step: "Falkner", deaths: [first, second], causes: { [first]: "Gust" } } });
    const dead = api.get().boxes.find((b) => b.name === "Dead").id;
    api.command({ action: "box", boxId: dead, name: "Graveyard", style: { background: "snow", inheritFrom: "Dead" } });
    return { run: run.id, starter: run.members[0].id, boxed, first, second };
  });
  const won = p.locator("#game-won");
  assert.ok(await won.isHidden());
  await api(() => window.nuzlocke.v1.command({ action: "log", entry: { kind: "win", step: "Lance", deaths: [] } }));
  await won.getByText("You beat HeartGold!").waitFor();
  await synced(p);
  await api(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  const before = await api(() => window.nuzlocke.v1.get());
  await won.getByRole("button", { name: "Start next game…" }).click();
  await p.locator('#game-results [data-game="black"]').click();
  const form = p.getByRole("dialog", { name: "Next Nuzlocke" });
  assert.equal(await form.locator("#run-title").inputValue(), "Pokémon Black");
  assert.equal(await form.locator("#run-folder option:checked").innerText(), "Generationlocke");
  const team = form.getByRole("group", { name: "Party" }).getByRole("button");
  assert.equal(await team.getAttribute("aria-pressed"), "true");
  const spare = form.getByRole("group", { name: "Box 1" }).getByRole("button");
  assert.equal(await spare.getAttribute("aria-pressed"), "false");
  await spare.click();
  const lost = form.getByRole("group", { name: "Graveyard" });
  assert.equal(await lost.locator('[aria-pressed="false"]').count(), 2);
  await lost.getByRole("button", { name: "Select all: Graveyard" }).click();
  assert.equal(await lost.locator('[aria-pressed="true"]').count(), 2);
  await lost.getByRole("button", { name: "Select none: Graveyard" }).waitFor();
  await form.locator("#starters").getByRole("button", { name: "Oshawott" }).click();
  for (const width of [1280, 320]) {
    await p.setViewportSize({ width, height: 700 });
    assert.ok(await form.evaluate((el) => el.scrollWidth <= el.clientWidth));
  }
  await titleRun(p, "Unova");
  await named(p, "Oshawott");
  const next = await api(() => window.nuzlocke.v1.get());
  const hall = next.boxes.find((b) => b.name === "Champs").id;
  assert.deepEqual(next.members.filter((m) => m.box === hall).map((m) => [m.id, m.name]), [
    [ids.starter, "Ember"], [ids.boxed, "Mareep"],
  ]);
  const grave = next.boxes.find((b) => b.name === "Graveyard" && b.style.background === "snow").id;
  assert.deepEqual(next.members.filter((m) => m.box === grave).map((m) => [m.id, m.details.extra]), [
    [ids.first, "Died at: Falkner, HeartGold"], [ids.second, "Died at: Falkner, HeartGold"],
  ]);
  // Their deaths aren't part of this game's timeline, and their lines are free to catch.
  assert.equal(await p.locator("#journey-log").getByText("Died").count(), 0);
  assert.ok(!(await p.locator("#journey-log").innerText()).includes("Gust"));
  assert.equal(await p.locator("#game-version").innerText(), "Black");
  assert.ok(await won.isHidden());
  assert.deepEqual(await api((id) => window.nuzlocke.v1.get(id), ids.run), before);
  assert.deepEqual(await api(() => window.nuzlocke.v1.folders()[0].runs), [ids.run, next.id]);
  await p.context().setOffline(false);
  await synced(p);
  // The other two ways in, and an ordinary new Nuzlocke has no Champs to choose.
  for (const open of [["#menu-button", "#next-game"], ["#game-tab", "#next-game-tab"]]) {
    for (const selector of open) await p.locator(selector).click();
    await p.locator("#close-games").click();
  }
  await p.locator("#menu-button").click();
  await p.locator("#new-run").click();
  await p.locator('#game-results [data-game="x"]').click();
  assert.ok(await p.locator("#champs-field").isHidden());
});

test("run cards show the game, party and badges", async (t) => {
  const { page } = await fixture(t);
  const p = await page();
  await openLibrary(p);
  const red = card(p, "Pokémon Red");
  const badges = red.locator(".run-badges img");
  assert.equal(await badges.count(), 8);
  const earned = await red.locator(".run-badges [data-earned]").count();
  assert.equal(await red.locator(".open-run").getAttribute("aria-description"), earned + " of 8 badges earned");
  assert.ok(await red.locator(".current-run").isVisible());
  assert.ok(await red.locator(".banner img").evaluateAll((all) =>
    Promise.all(all.map((img) => img.decode())).then(() => all.length > 1 && all.every((img) => img.naturalWidth)),
  ));
  await p.evaluate(() => {
    const id = window.nuzlocke.v1.createFolder("Kanto");
    window.nuzlocke.v1.moveRun("red", id);
  });
  const mascot = p.locator(".folder-games img");
  assert.equal(await mascot.count(), 1);
  const previous = await mascot.getAttribute("src");
  await p.evaluate(() => window.nuzlocke.v1.command({ action: "game", game: "blue", strict: false }));
  assert.notEqual(await mascot.getAttribute("src"), previous);
  await p.setViewportSize({ width: 320, height: 680 });
  assert.ok(await p.locator("#library").evaluate((el) => el.scrollWidth <= el.clientWidth));
});

test("a Generations folder keeps all three game banners, parties and progress on reload", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    const folder = api.createFolder("Generations Locke");
    for (const [game, title, species] of [
      ["white", "Pokémon White", ["Snivy"]],
      ["soulsilver", "SoulSilver Nuzlocke", ["Raikou", "Venomoth", "Persian", "Mamoswine", "Dunsparce", "Lanturn"]],
      ["black", "Pokémon Black", ["Samurott", "Cofagrigus", "Simisear", "Conkeldurr", "Excadrill", "Liepard"]],
    ]) {
      const { run } = api.create({ game, title, guided: true });
      if (game === "black") {
        const lost = api.command({ action: "add", species: "Cottonee" }).id;
        api.command({ action: "log", entry: { kind: "win", step: "Lenora", deaths: [lost] } });
      }
      for (const name of species) api.command({ action: "add", species: name });
      api.moveRun(run.id, folder);
    }
  });
  await synced(p);
  await p.reload();
  await synced(p);
  await openLibrary(p);
  assert.equal(await p.locator("#library-heading").innerText(), "Generations Locke");
  const banners = p.locator("#cards .banner-mascot");
  await banners.first().waitFor();
  assert.equal(await banners.evaluateAll((imgs) => new Set(imgs.map((i) => i.src)).size), 3);
  const black = card(p, "Pokémon Black");
  assert.ok(await black.locator(".current-run").isVisible());
  assert.equal(await black.locator(".lineup img").count(), 6);
  assert.equal(await black.locator(".run-badges [data-earned]").count(), 1);
  assert.match(await black.locator("small").innerText(), /6 in party · 1 dead/);
  assert.equal(await card(p, "Pokémon White").locator(".lineup img").count(), 1);
  assert.equal(await card(p, "SoulSilver Nuzlocke").locator(".run-badges img").count(), 16);
  await p.setViewportSize({ width: 320, height: 720 });
  assert.ok(await p.locator("#library-content").evaluate((el) => el.scrollWidth <= el.clientWidth));
  await p.locator("#folder-back").click();
  assert.equal(await p.locator(".folder-games img").count(), 3);
});

const browsers = process.env.TEST_LIBRARY_BROWSERS === "all" ? [chromium, firefox, webkit] : [chromium];
for (const engine of browsers) test("long lists use small cards with their actions in a menu in " + engine.name(), async (t) => {
  const { page } = await fixture(t, { engine });
  const p = await page();
  const add = (count) => p.evaluate((count) => {
    for (let i = 0; i < count; i++) window.nuzlocke.v1.create({ title: "Run " + i, starter: "Squirtle" });
  }, count);
  await add(7);
  await openLibrary(p);
  await p.waitForFunction(() => document.querySelectorAll(".run-card").length === 8);
  assert.equal(await p.locator(".more").count(), 0);
  await add(1);
  if (!(await p.locator("#library").isVisible())) await openLibrary(p);
  await p.waitForFunction(() => document.querySelectorAll(".run-card").length === 9);
  assert.ok(await p.locator("#cards[data-compact]").isVisible());
  const red = card(p, "Pokémon Red");
  assert.ok(!(await red.locator(".rename").isVisible()));
  for (const width of [900, 320]) {
    await p.setViewportSize({ width, height: 680 });
    assert.ok(await p.locator("#library").evaluate((el) => el.scrollWidth <= el.clientWidth));
    await red.locator(".more").click();
    const box = await red.locator(".actions").boundingBox();
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= 680);
    const last = await red.locator(".delete").boundingBox();
    assert.ok(box.height <= last.height * 5, "The menu should fit its four actions");
    await red.locator(".more").click();
    assert.ok(!(await red.locator(".actions").isVisible()));
    await red.locator(".more").click();
    await p.keyboard.press("Escape");
    assert.ok(!(await red.locator(".actions").isVisible()));
    assert.ok(await p.locator("#library").isVisible());
    assert.ok(await red.locator(".more").evaluate((b) => b === document.activeElement));
  }
  // An edit from elsewhere waits for the menu to close.
  const other = await page();
  await red.locator(".more").click();
  await other.evaluate(() => window.nuzlocke.v1.open("red"));
  await rename(other, "Elsewhere");
  await synced(other);
  await p.waitForFunction(() => window.nuzlocke.v1.get("red").members.some((m) => m.name === "Elsewhere"));
  assert.ok(await red.locator(".actions").isVisible());
  await red.locator(".rename").click();
  await titleRun(p, "Renamed");
  await card(p, "Renamed").waitFor();
});
