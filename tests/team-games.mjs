import { games } from "../src/games.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, synced } from "./browser-fixture.mjs";
import { level, rename, named, openLibrary, card, titleRun } from "./team-helpers.mjs";

test("a game profile previews on mobile, exports settings and starts a clean run offline", async (t) => {
  const p = await (await fixture(t)).page();
  await p.setViewportSize({ width: 366, height: 710 });
  await p.click("#menu-button");
  await p.click("#profiles-menu");
  const modal = p.locator("#game-profiles");
  const data = {
    format: "nuzlocke-game-profile", version: 1, game: "emerald",
    customGame: { name: "Cloudbreak", gen: 7 }, baseAreas: false,
    areas: ["Cove", "Summit"], checkpoints: [{ name: "Gale" }], levelCap: 16,
  };
  const open = (json) => modal.locator("#profiles-file").setInputFiles({
    name: "community.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(json)),
  });
  await open({ ...data, script: "alert(0)" });
  await modal.getByText(/Unknown field/).waitFor();
  assert(await p.locator("#profiles-create").isDisabled());
  await open(data);
  await modal.getByText(/2 areas/).waitFor();
  assert(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await modal.locator("#profiles-size").fill("4");
  const [file] = await Promise.all([p.waitForEvent("download"), p.click("#profiles-export")]);
  const { readFile } = await import("node:fs/promises");
  const profile = JSON.parse(await readFile(await file.path(), "utf8"));
  assert.equal(profile.partySize, 4);
  assert.deepEqual(profile.areas, data.areas);
  await p.context().setOffline(true);
  await p.click("#profiles-create");
  await modal.waitFor({ state: "hidden" });
  const read = () => p.evaluate(() => {
    const a = window.nuzlocke.v1;
    return [a.gameProfile(), a.get().members.length, a.get("red").members.length, a.runReport().next.cap, a.areas().total];
  });
  assert.deepEqual(await read(), [profile, 0, 6, 16, 2]);
  await p.context().setOffline(false);
  await synced(p);
  await p.reload();
  await synced(p);
  assert.deepEqual(await read(), [profile, 0, 6, 16, 2]);
  await p.click("#game-tab");
  await p.click("#profiles-game");
  await modal.getByText("Cloudbreak", { exact: true }).waitFor();
});

test("Chrome does not classify game search as an address field", async (t) => {
  const f = await fixture(t, { chromiumArgs: ["--enable-features=AutofillShowTypePredictions"] });
  const p = await f.page();
  await p.locator("#menu-button").click();
  await p.locator("#new-run").click();
  const search = p.getByRole("searchbox", { name: "Search games" });
  await search.click();
  // Chrome can offer saved states even with autocomplete off. Check its actual classification.
  await p.locator("#game-search[autofill-prediction]").waitFor();
  assert.doesNotMatch(await search.getAttribute("autofill-prediction"), /ADDRESS/);
  assert.equal(await search.getAttribute("autocomplete"), "off");
  assert.equal(await search.inputValue(), "");
  await search.fill("Kanto");
  await p.locator('#game-results [data-game="red"]').waitFor();
  await p.locator("#close-games").click();
  await p.locator("#menu-button").click();
  await p.locator("#new-run").click();
  assert.equal(await search.inputValue(), "");
});

test("new run filters and sorts all nine generations and preserves a draft on game changes", async (t) => {
  const p = await (await fixture(t, { quickCatch: true })).page();
  await p.locator("#menu-button").click();
  await p.locator("#new-run").click();
  const list = p.locator("#game-results");
  const search = p.locator("#game-search");
  assert.equal(await list.getByRole("button").count(), Object.keys(games).length);
  assert.deepEqual(await list.locator("h3").allTextContents(), [
    "Gen I",
    "Gen II",
    "Gen III",
    "Gen IV",
    "Gen V",
    "Gen VI",
    "Gen VII",
    "Gen VIII",
    "Gen IX",
    "ROM hacks",
  ]);
  await list.locator("img").evaluateAll((images) => Promise.all(images.map((i) => i.decode())));
  await p.locator("#game-sort").selectOption("latest");
  assert.equal(await list.locator("h3").first().innerText(), "Gen IX");
  assert.equal(await list.locator("h3").last().innerText(), "ROM hacks");
  await search.fill("Johto");
  await p.locator("#generation").selectOption("2");
  assert.deepEqual(await list.locator("button").allTextContents(), ["Gold", "Silver", "Crystal"]);
  await search.fill("Charizard");
  await p.getByRole("button", { name: "Clear filters" }).click();
  await search.fill("Charizard");
  assert.deepEqual(await list.locator("button").evaluateAll((buttons) => buttons.map((b) => b.dataset.name)), ["FireRed", "Red", "Radical Red", "Radical Red Hardcore"]);
  await p.locator("#game-sort").selectOption("name");
  assert.equal(await list.locator("button").first().getAttribute("data-game"), "firered");
  await search.fill("Pokémon Fire Red");
  await search.press("Enter");
  assert.equal(await p.locator("#run-title").inputValue(), "Pokémon FireRed");
  await p.locator("#run-title").fill("Rival");
  assert.deepEqual(
    await p.locator("#starters button").evaluateAll((all) => all.map((b) => b.value)),
    ["bulbasaur", "charmander", "squirtle"],
  );
  await p.setViewportSize({ width: 375, height: 720 });
  await p.locator("#chosen-game").click();
  assert.equal(await list.locator("[aria-current=true]").getAttribute("data-game"), "firered");
  await p.keyboard.press("Escape");
  await p.locator("#chosen-game").click();
  await p.locator("#generation").selectOption("9");
  assert.ok(await list.evaluate((l) => l.scrollWidth <= l.clientWidth));
  await list.getByRole("button", { name: "Violet" }).click();
  await p.locator("#starters [value=fuecoco]").click();
  await p.locator("#confirm-run").click();
  await synced(p);
  assert.equal(await p.locator("#switch").innerText(), "Rival");
  await named(p, "Fuecoco");
  assert.equal(await p.locator("#game-version").innerText(), "Violet");
  await p.reload();
  await synced(p);
  await p.getByRole("button", { name: "Game Version Violet" }).click();
  await search.fill("Pokémon X");
  await search.press("Enter");
  await synced(p);
  assert.equal(await p.locator("#game-version").innerText(), "X");
  assert.equal(await p.locator("#switch").innerText(), "Rival");
  await named(p, "Fuecoco");
});
test("shared game changes handle offline conflict without losing member edits", async (t) => {
  const f = await fixture(t);
  const a = await f.page(),
    b = await f.page();
  async function change(p, id) {
    await p.locator("#game-version").click();
    await p.locator('#game-results [data-game="' + id + '"]').click();
  }
  await a.context().setOffline(true);
  await a.getByText("Offline", { exact: true }).waitFor();
  await change(a, "gold");
  await a.getByText("Offline · saved here").waitFor();
  await change(b, "silver");
  await rename(b, "Scout");
  await synced(b);
  await a.context().setOffline(false);
  await a.getByText("Review edit").waitFor();
  assert.match(await a.locator("#conflict").innerText(), /Silver.*Gold/s);
  await a.locator("#mine").click();
  await b.locator("#game-version").getByText("Gold").waitFor();
  await named(a, "Scout");
  await synced(a);
});

test("custom games start empty, reuse their base and roster, and export their rules", async t => {
  const p = await (await fixture(t, { quickCatch: true })).page();
  const tab = name => p.getByRole("tab", { name, exact: true });
  const click = id => p.locator("#" + id).click();
  await p.setViewportSize({ width: 320, height: 720 });
  await openLibrary(p);
  await click("create-run");
  await p.locator("#game-search").fill("Unbound");
  await p.getByRole("button", { name: "Add “Unbound”" }).waitFor();
  await p.locator("#game-search").press("Enter");
  assert.equal(await p.locator("#custom-name").inputValue(), "Unbound");
  await p.getByLabel("Base game").selectOption("firered");
  await p.getByLabel("Roster generation").selectOption("9");
  await p.locator("#custom-game .primary").click();
  assert.equal(await p.locator("#run-title").inputValue(), "Unbound");
  assert.ok(await p.locator("#starters").isHidden());
  await click("confirm-run");
  await synced(p);
  assert.equal(await p.locator("#picker [data-species]").count(), 0);
  await tab("Pokémon").press("ArrowRight");
  await p.getByRole("tabpanel", { name: "Game", exact: true }).waitFor();
  assert.match(await p.locator("#game-base").innerText(), /FireRed.*Gen IX/);
  assert.ok(await p.locator("#details").evaluate(el => el.scrollWidth <= el.clientWidth));
  const dupes = p.getByLabel("Skip duplicate species");
  assert.ok(await dupes.isChecked());
  await dupes.uncheck();
  await p.getByLabel("Use level caps").check();
  await p.locator("#new-rule").fill("No gifts\nOne trade");
  await tab("Pokémon").click();
  await click("add-pokemon");
  await p.getByRole("searchbox", { name: "Search Pokémon" }).fill("Sprigatito");
  await p.getByRole("searchbox", { name: "Search Pokémon" }).press("Enter");
  await named(p, "Sprigatito");
  await tab("Met").click();
  assert.equal(await p.locator('[name=origin]').getAttribute("placeholder"), "Unbound");
  await synced(p);
  const verify = async () => {
    await tab("Game").click();
    assert.equal(await p.locator("#game-version").innerText(), "Unbound");
    assert.equal(await dupes.isChecked(), false);
    assert.ok(await p.getByLabel("Use level caps").isChecked());
    assert.ok(await p.getByRole("checkbox", {name:"No gifts"}).isChecked());
    assert.ok(await p.getByRole("checkbox", {name:"One trade"}).isChecked());
  };
  await openLibrary(p);
  await card(p, "Unbound").locator(".copy").click();
  await titleRun(p, "Second attempt");
  await synced(p);
  await verify();
  await click("game-version");
  await p.locator("#generation").selectOption("9");
  assert.equal(await p.locator("#game-results [data-custom]").count(), 1);
  await click("close-games");
  const download = p.waitForEvent("download");
  await click("menu-button");
  await click("export-run");
  const path = await (await download).path();
  const chooser = p.waitForEvent("filechooser");
  await click("menu-button");
  await click("import-run");
  await (await chooser).setFiles(path);
  await titleRun(p, "Restored");
  await synced(p);
  await verify();
  await click("edit-custom-game");
  await p.locator("#roster-gen").selectOption("3");
  await p.locator("#custom-game .primary").click();
  await tab("Pokémon").click();
  await named(p, "Sprigatito");
  await click("add-pokemon");
  await p.getByRole("searchbox", { name: "Search Pokémon" }).fill("Sprigatito");
  assert.equal(await p.locator("#pokemon-results button").count(), 0);
  await p.getByLabel("Include Pokémon after Gen III").check();
  await p.locator("#pokemon-results button").waitFor();
});

test("offline game and rules edits survive reload, sync and resolve conflicts", async t => {
  const f = await fixture(t);
  const a = await f.page(), b = await f.page();
  for (const p of [a,b]) await p.locator("#game-tab").click();
  await a.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await a.context().setOffline(true);
  await a.getByText("Offline", { exact:true }).waitFor();
  await a.locator("#edit-custom-game").click();
  await a.locator("#custom-name").fill("Red remix");
  await a.locator("#base-game").selectOption("red");
  await a.locator("#custom-game .primary").click();
  assert.ok(await a.locator("#guide").isHidden());
  await a.getByLabel("Use level caps").check();
  await a.getByText("Offline · saved here").waitFor();
  await a.reload();
  await a.locator("#game-tab").click();
  assert.ok(await a.getByLabel("Use level caps").isChecked());
  assert.equal(await a.locator("#game-version").innerText(),"Red remix");
  await b.getByLabel("Set battle style").check();
  await synced(b);
  await a.context().setOffline(false);
  await a.locator("#conflict p").getByText(/Set battle style.*Use level caps/s).waitFor();
  await a.locator("#mine").click();
  await synced(a);
  await b.waitForFunction(() => document.querySelector("#game-version").innerText === "Red remix" &&
    [...document.querySelectorAll("#rule-options label")].some(label =>
      label.innerText.includes("Use level caps") && label.querySelector("input").checked));
  await b.locator("#game-version").click();
  await b.locator('#game-results [data-game="red"]:not([data-custom])').click();
  await b.locator("#guide").waitFor();
  assert.ok(await b.getByLabel("Use level caps").isChecked());
});

test("ruleset packages preview, cancel, apply and retain edited clauses offline", async t => {
  const f = await fixture(t);
  const p = await f.page(), other = await f.page();
  await p.setViewportSize({ width: 320, height: 720 });
  await p.locator("#game-tab").click();
  await other.locator("#game-tab").click();
  const select = p.getByLabel("Ruleset package");
  const apply = p.getByRole("button", { name: "Apply ruleset" });
  const notes = p.locator("#new-rule");
  const gift = p.getByRole("checkbox", {name:"Only one gift"});
  const dupes = p.getByLabel("Skip duplicate species");
  assert.equal(await select.inputValue(), "Classic Nuzlocke");
  assert.ok(await dupes.isChecked());
  assert.equal(await select.locator("option:not(:disabled)").count(), 13);
  await notes.fill("Only one gift");
  await notes.press("Enter");
  assert.ok(await gift.isChecked());
  await gift.uncheck();
  await notes.fill("Another");
  await notes.blur();
  await p.getByLabel("Edit rule 2").fill("Changed");
  await p.getByLabel("Edit rule 2").press("Enter");
  assert.ok(await p.getByRole("checkbox", {name:"Changed"}).isChecked());
  await p.getByLabel("Remove rule 2").click();
  await synced(p);
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await select.selectOption("Tribelocke");
  assert.match(await p.locator("#ruleset-preview").innerText(), /tribe/i);
  await p.locator("#cancel-package").click();
  assert.equal(await select.inputValue(), "Classic Nuzlocke");
  await select.selectOption("Hardcore Nuzlocke");
  await apply.click();
  for (const label of ["Use level caps", "Set battle style", "No bag items in battle"])
    assert.ok(await p.getByLabel(label).isChecked());
  assert.ok(!await gift.isChecked());
  assert.equal(await p.locator("#custom-rules input").count(),1);
  await select.selectOption("Soul Link");
  await apply.click();
  const optional = p.getByLabel(/Optional: No Pokémon across both teams/);
  assert.ok(!await optional.isChecked());
  await optional.check();
  await dupes.uncheck();
  assert.equal(await select.locator("option:checked").innerText(), "Soul Link (edited)");
  assert.ok(await p.locator("#details").evaluate(el => el.scrollWidth <= el.clientWidth));
  await p.getByText("Offline · saved here").waitFor();
  await p.reload();
  await p.locator("#game-tab").click();
  assert.ok(await optional.isChecked());
  assert.ok(!await dupes.isChecked());
  assert.ok(!await gift.isChecked());
  assert.equal(await p.locator("#custom-rules input").count(),1);
  await p.context().setOffline(false);
  await synced(p);
  await other.waitForFunction(() => document.querySelector("#ruleset-package option:checked")?.text === "Soul Link (edited)");
  assert.ok(await other.getByLabel(/Optional: No Pokémon across both teams/).isChecked());
  await select.selectOption("Classic Nuzlocke");
  await apply.click();
  assert.ok(await dupes.isChecked());
  assert.equal(await p.locator("#package-clauses input").count(), 0);
  assert.ok(!await gift.isChecked());
  assert.equal(await p.locator("#custom-rules input").count(),1);
});

test("ROM hack coverage and unnumbered catches follow the game in both editing modes", async (t) => {
  const p = await (await fixture(t, { quickCatch: true })).page();
  await p.setViewportSize({ width: 320, height: 720 });
  await p.locator("#game-version").click();
  await p.locator("#game-search").fill("soupercell");
  const entry = p.locator('#game-results [data-game="radical-red"]');
  assert.equal(await entry.locator("[data-support]").count(), 5);
  assert.match(await entry.innerText(), /Encounters \(partial\)/);
  assert.match(await entry.innerText(), /v4.1 · Normal/);
  assert.match(await entry.innerText(), /Save import \(partial\)/);
  assert.ok(await entry.evaluate((e) => e.scrollWidth <= e.clientWidth));
  await entry.click();
  await synced(p);
  for (const strict of [false, true]) {
    if (strict) {
      await p.locator("#game-tab").click();
      await p.locator("#strict-option input").check();
      await synced(p);
      await p.getByRole("tab", { name: "Pokémon", exact: true }).click();
    }
    const species = await p.evaluate(() => window.nuzlocke.v1.roster().species);
    assert.equal(species.filter((s) => s.name === "Chillet").length, 1);
    await p.locator("#add-pokemon").click();
    await p.getByRole("searchbox", { name: "Search Pokémon" }).fill("Chillet");
    const choice = p.locator("#pokemon-results button");
    assert.equal(await choice.innerText(), "Chillet");
    await choice.click();
    await synced(p);
    assert.equal(await p.evaluate(() => window.nuzlocke.v1.get().members.at(-1).species), "Chillet");
  }
});

test("Renegade Platinum shows time-specific odds and its own type chart and evolutions", async (t) => {
  const p = await (await fixture(t, { quickCatch: true })).page();
  await p.evaluate(() => window.nuzlocke.v1.create({ game: "renegade-platinum", guided: true, strict: true, starter: "Turtwig" }));
  await synced(p);
  await p.locator("#stop").selectOption("Route 201");
  await p.getByLabel("Encounter method").selectOption("Night");
  const owl = p.getByRole("button", { name: "Catch Hoothoot", exact: true });
  assert.match(await owl.innerText(), /10%/);
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.guide().steps.find((s) => s.step === "Route 201").rates.Night.Hoothoot), 10);
  await p.getByLabel("Encounter method").selectOption("Day");
  assert.equal(await owl.count(), 0);
  await p.locator("#team-types").click();
  const dialog = p.getByRole("dialog", { name: "Team types" });
  await dialog.getByRole("button", { name: "Full chart" }).click();
  assert.equal(await dialog.getByLabel("Rules").inputValue(), "game");
  assert.equal(await dialog.getByLabel("Dragon on Fairy: No damage").count(), 1);
  assert.equal(await p.evaluate(async () => (await window.nuzlocke.v1.typeChart()).types.includes("Fairy")), true);
  await p.keyboard.press("Escape");
  await p.evaluate(() => window.nuzlocke.v1.command({ action: "add", species: "Eevee", level: 5 }));
  await synced(p);
  await p.locator("#picker [data-species=Eevee]").click();
  await p.locator("#evolve").click();
  const branches = p.getByRole("menu", {name: "Evolutions"});
  assert.equal(await branches.getByRole("menuitem").count(), 7);
  assert.match(await branches.innerText(), /Glaceon · Use Ice Stone/);
});

test("Odyssey picks a lead, starts both partners, and keeps Aether and Picnic rules offline", async (t) => {
  const p = await (await fixture(t, { quickCatch: true })).page();
  await p.setViewportSize({ width: 375, height: 800 });
  await p.locator("#menu-button").click();
  await p.locator("#new-run").click();
  await p.locator("#game-search").fill("Odyssey");
  assert.equal(await p.locator("#game-results [data-game]").count(), 3);
  await p.locator('#game-results [data-game="odyssey-hard"]').click();
  assert.match(await p.locator("#starter-field legend").innerText(), /Plusle and Minun/);
  await p.locator("#starters [value=minun]").click();
  await p.locator("#confirm-run").click();
  await synced(p);
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.get().members.map(m => m.species)), ["Minun", "Plusle"]);
  assert.match(await p.locator("#next-cap").innerText(), /Karin Lv. 18/);
  await p.locator("#stop").selectOption("Karin");
  assert.equal(await p.locator("#stage-info .encounter").count(), 5);
  await p.locator("#game-tab").click();
  assert.equal(await p.locator("#game-reference a").getAttribute("href"), "https://dexdb.io/odyssey/");
  await p.locator("#open-areas").click();
  await p.locator("#areas").getByRole("button", { name: "Map", exact: true }).click();
  await p.locator("#map-tabs button").nth(1).click();
  await p.locator('[data-map="odyssey-grove"] .terrain .trail').waitFor();
  await p.locator("#map-tabs button").nth(2).click();
  await p.locator('[data-map="odyssey-depths"] .terrain .trail').waitFor();
  await p.keyboard.press("Escape");
  await p.waitForFunction(() => !!navigator.serviceWorker.controller, undefined, { timeout: 20000 });
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await p.locator("#game-version").click();
  await p.locator('#game-results [data-game="odyssey-picnic"]').click();
  await p.getByText("Offline · saved here").waitFor();
  assert.match(await p.locator("#next-cap").innerText(), /No level cap/);
  await p.locator("#stop").selectOption("Karin");
  assert.equal(await p.locator("#stage-info .encounter").count(), 4);
  assert.match(await p.locator("#stage-info").innerText(), /Estimated team/);
  const data = await p.evaluate(async () => {
    const api = window.nuzlocke.v1;
    return [api.guide().cap, (await api.typeChart()).types.includes("Aether"),
      (await api.analysis({ step: "Karin" })).opponents.length,
      api.roster().species.find(s => s.name === "Yggdreon").number];
  });
  assert.deepEqual(data, [null, true, 4, 298]);
  await p.locator("#stop").selectOption("Fibernia Woods");
  await p.getByLabel("Encounter method").selectOption("Headbutt");
  const pick = p.getByRole("button", { name: "Catch Hoothoot", exact: true });
  assert.match(await pick.innerText(), /20%/);
  await pick.click();
  await p.context().setOffline(false);
  await synced(p);
  await p.reload();
  await synced(p);
  assert.deepEqual(await p.evaluate(() => {
    const r = window.nuzlocke.v1.get();
    return [r.game, r.members.at(-1).species, window.nuzlocke.v1.guide().cap];
  }), ["odyssey-picnic", "Hoothoot", null]);
});

test("game file picker previews a route, saves it offline, shares it as JSON and restores a catch", async t => {
  const p = await (await fixture(t, { quickCatch: true })).page();
  await p.setViewportSize({ width: 375, height: 810 });
  await p.locator("#menu-button").click();
  await p.locator("#new-run").click();
  await p.locator("#open-definition").click();
  const dialog = p.locator("#game-definition");
  const input = p.locator("#definition-upload");
  const file = await p.evaluate(() => window.nuzlocke.v1.catalog().gameDefinitions.example);
  const example = { name: "route.game.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(file)) };
  await input.setInputFiles({ ...example, buffer: Buffer.from('{"format":"old"}') });
  await p.locator("#definition-error").waitFor();
  assert.ok(await p.locator("#definition-apply").isDisabled());
  await input.setInputFiles(example);
  await dialog.getByRole("heading", { name: "Quartz Coast" }).waitFor();
  await p.locator("#definition-preview summary").click();
  assert.match(await p.locator("#definition-preview ol").innerText(), /Marin.*Wingull/s);
  assert.ok(await dialog.evaluate(d => d.scrollWidth <= d.clientWidth + 1));
  await p.locator("#definition-apply").click();
  await p.locator('#starters [value="mudkip"]').click();
  await p.locator("#confirm-run").click();
  await synced(p);
  assert.match(await p.locator("#next-cap").innerText(), /Marin Lv. 14/);
  await p.waitForFunction(() => !!navigator.serviceWorker.controller);
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  const lotad = p.getByRole("button", { name: "Catch Lotad", exact: true });
  assert.match(await lotad.innerText(), /70%/);
  await lotad.click();
  await p.getByText("Offline · saved here").waitFor();
  await p.reload();
  await p.locator("#guide").waitFor();
  assert.deepEqual(await p.evaluate(async () => {
    const a = window.nuzlocke.v1;
    const data = a.gameDefinition();
    const { summary } = a.previewGameDefinition(data);
    data.name = "Edited";
    const { double, opponents } = await a.analysis({ step: "Marin" });
    return [a.gameDefinition().name, summary.maps, a.guide().next, a.get().members.map(m => m.species),
      double, opponents[1].moves[0].name];
  }), ["Quartz Coast", 1, "Quartz Pier", ["Mudkip", "Lotad"], true, "Wing Attack"]);
  await p.locator("#game-tab").click();
  await p.locator("#edit-custom-game").click();
  const download = p.waitForEvent("download");
  await p.locator("#definition-export").click();
  const saved = await download;
  assert.equal(saved.suggestedFilename(), "quartz-coast.game.json");
  const { readFile } = await import("node:fs/promises");
  assert.deepEqual(JSON.parse(await readFile(await saved.path(), "utf8")), file);
  await p.keyboard.press("Escape");
  await p.locator("#profiles-game").click();
  assert.equal(await p.locator("#profiles-title").inputValue(), "Quartz Coast");
  assert.ok(await p.locator("#profiles-base").isDisabled());
  assert.ok(await p.locator("#profiles-gen").isDisabled());
  assert.ok(await p.locator("#profiles-strict").isDisabled());
  await p.locator("#profiles-size").fill("5");
  const [shared] = await Promise.all([p.waitForEvent("download"), p.locator("#profiles-export").click()]);
  const profile = JSON.parse(await readFile(await shared.path(), "utf8"));
  assert.deepEqual(profile.customGame.definition, file);
  assert.equal(profile.partySize, 5);
  assert.equal(profile.members, undefined);
  await p.keyboard.press("Escape");
  await p.context().setOffline(false);
  await synced(p);
  await p.reload();
  await synced(p);
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.gameDefinition()), file);
});

test("game file replacement reaches a second editor and conflicts with a pending offline catch", async t => {
  const f = await fixture(t, { quickCatch: true });
  const a = await f.page(), b = await f.page();
  await a.evaluate(() => {
    const api = window.nuzlocke.v1;
    const { choice } = api.previewGameDefinition(api.catalog().gameDefinitions.example);
    api.command({ action: "game", ...choice });
  });
  await synced(a);
  await b.waitForFunction(() => window.nuzlocke.v1.get().customGame?.definition?.version === "1.0");
  await b.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await b.context().setOffline(true);
  await b.getByText("Offline", { exact: true }).waitFor();
  await b.locator("#stop").selectOption("Salt Marsh");
  await b.getByRole("button", { name: "Catch Lotad", exact: true }).click();
  await b.getByText("Offline · saved here").waitFor();
  await a.locator("#game-tab").click();
  await a.locator("#edit-custom-game").click();
  await a.locator("#definition-json summary").click();
  const json = a.locator("#definition-json textarea");
  const def = JSON.parse(await json.inputValue());
  def.version = "1.1";
  def.steps[2].cap = 19;
  await json.fill(JSON.stringify(def));
  assert.ok(await a.locator("#definition-apply").isDisabled());
  await a.locator("#definition-check").click();
  await a.locator("#definition-apply").click();
  await synced(a);
  await b.context().setOffline(false);
  await b.locator("#conflict p").getByText(/Salt Marsh changed/).waitFor();
  await b.locator("#theirs").click();
  await synced(b);
  await b.waitForFunction(() => window.nuzlocke.v1.guide().cap === 19);
  assert.match(await b.locator("#next-cap").innerText(), /Marin Lv. 19/);
  assert.equal(await a.evaluate(() => window.nuzlocke.v1.get().members.some(m => m.species === "Lotad")), false);
  assert.ok(await a.evaluate(() => window.nuzlocke.v1.undo()));
  await synced(a);
  await b.waitForFunction(() => window.nuzlocke.v1.guide().cap === 14);
});

test("game files refresh story battles for the same base game and handle a route without opponents", async t => {
  const p = await (await fixture(t, { quickCatch: true })).page();
  const custom = (trainer) => p.evaluate((trainer) => {
    const a = window.nuzlocke.v1;
    const def = a.catalog().gameDefinitions.example;
    if (trainer) def.steps[2].trainer = trainer;
    else def.steps.pop();
    const { choice } = a.previewGameDefinition(def);
    return a.create({ ...choice, starter: "Treecko" }).id;
  }, trainer);
  for (const opponent of ["Marin", "Scout Quinn", ""]) {
    await custom(opponent);
    await synced(p);
    await p.locator("#analysis").click();
    const panel = p.locator("#match-analysis");
    await panel.waitFor();
    if (opponent) {
      assert.ok(await panel.getByRole("option", { name: opponent, exact: true }).count());
      assert.ok(await p.locator("#badges img").evaluate(i => !!i.naturalWidth));
    } else {
      assert.ok(await panel.locator("#scout-species").isVisible());
    }
    await panel.getByLabel("Close analysis").click();
  }
});

test("a game file Pokédex stays pinned when Strict mode changes and when a new form is caught offline", async t => {
  const p = await (await fixture(t, { quickCatch: true })).page();
  await p.setViewportSize({ width: 375, height: 812 });
  await p.click("#menu-button");
  await p.click("#new-run");
  await p.click("#open-definition");
  await p.click("#definition-dex-example");
  await p.click("#definition-preview .definition-dex summary");
  const dex = p.locator("#definition-preview .definition-dex");
  assert.match(await dex.innerText(), /Glimfin.*Lumaray.*Eevee \(Reef\)/s);
  assert.ok(await p.locator("#game-definition").evaluate(d => d.scrollWidth <= d.clientWidth + 1));
  await p.click("#definition-apply");
  await p.click('#starters [value="glimfin"]');
  await p.click("#confirm-run");
  await synced(p);
  await p.click("#game-tab");
  await p.check("#strict-mode");
  await synced(p);
  assert.match(await p.locator("#strict-description").innerText(), /Prism Isles/);
  const inspect = () => p.evaluate(async () => {
    const a = window.nuzlocke.v1;
    const chart = await a.typeChart();
    const result = await a.analysis({ step: "Mira" });
    return [a.get().strict, a.gameDefinition().id, a.roster().species.length,
      chart.factors[chart.types.indexOf("Electric")][chart.types.indexOf("Prism")],
      result.matchups[0].deal[1].damage.max, result.party[0].types,
      a.catchMoves({ species: "Glimfin", level: 8 }), a.gameProfile().strict];
  });
  const expected = [true, "prism-isles", 5, 0, 12, ["Water", "Prism"], ["Tackle", "Prism Burst", "Water Gun"], true];
  assert.deepEqual(await inspect(), expected);
  await p.waitForFunction(() => !!navigator.serviceWorker.controller);
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await p.getByRole("button", { name: "Catch Eevee (Reef)", exact: true }).click();
  await p.getByText("Offline · saved here").waitFor();
  await p.reload();
  await p.locator("#guide").waitFor();
  assert.deepEqual(await inspect(), expected);
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.get().members[1].details.form), "Reef");
  await p.context().setOffline(false);
  await synced(p);
  await p.reload();
  await synced(p);
  assert.deepEqual(await inspect(), expected);
});

test("ROM hack support follows the edition on a phone and works offline with a game file", async t => {
  const p = await (await fixture(t)).page();
  await p.setViewportSize({ width: 320, height: 700 });
  const gameTab = p.locator("#game-tab");
  const panel = p.locator("#hack-support");
  const open = async () => {
    await gameTab.click();
    await panel.locator("summary").click();
    await panel.locator("dl").waitFor();
    assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    return panel.innerText();
  };
  await gameTab.click();
  assert.ok(await panel.isHidden());
  const id = await p.evaluate(() => window.nuzlocke.v1.create({ game: "radical-red-hardcore", guided: true }).id);
  await synced(p);
  const red = await open();
  assert.match(red, /Hardcore · v4\.1/);
  assert.match(red, /25 PC boxes/);
  assert.match(red, /Review each/);
  assert.match(red, /mGBA 0\.10\.5/);
  assert.deepEqual(await p.evaluate(() => {
    const a = window.nuzlocke.v1;
    const report = a.romHack();
    report.saveInfo.formats.length = 0;
    report.support.save = "yes";
    return [a.romHack().saveInfo.formats, a.romHack().support.save];
  }), [[".sav", ".srm"], "partial"]);
  await p.waitForFunction(() => !!navigator.serviceWorker.controller);
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await p.evaluate(() => {
    const a = window.nuzlocke.v1;
    a.create(a.previewGameDefinition(a.catalog().gameDefinitions.example).choice);
  });
  const file = await open();
  assert.match(file, /Standard · v1\.0/);
  assert.match(file, /Connect game → Layout/);
  assert.doesNotMatch(file, /25 PC|mGBA|\.sav/);
  assert.deepEqual(await p.evaluate(id => {
    const a = window.nuzlocke.v1;
    const report = a.romHack();
    return [report.source, report.exports.definition, report.support.save, a.romHack(id).liveInfo.adapter];
  }, id), ["game-file", true, "no", "radical-red-4.1"]);
  await p.evaluate(() => window.nuzlocke.v1.open("red"));
  await gameTab.click();
  assert.ok(await panel.isHidden());
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.romHack()), null);
});
