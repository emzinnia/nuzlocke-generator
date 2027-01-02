import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fixture, synced } from "./browser-fixture.mjs";
import { level, rename, named, openLibrary, titleRun } from "./team-helpers.mjs";

test("Log fight lists the current game's Pokémon and saves only the trainer's name", async (t) => {
  const p = await (await fixture(t)).page();
  const menu = p.getByRole("combobox", { name: "Opponent", exact: true });
  const open = async (game, step) => {
    await p.evaluate((game) => window.nuzlocke.v1.create({ game, guided: true }), game);
    await synced(p);
    await p.locator("#stop").selectOption(step);
    await p.locator("#fight").click();
    await menu.click();
  };
  await p.setViewportSize({ width: 560, height: 815 });
  await open("black", "Celestial Tower");
  const micki = menu.getByRole("option", { name: "Psychic Micki — Yamask, Golett", exact: true });
  await micki.waitFor();
  const rect = await micki.boundingBox();
  assert.ok(rect.x >= 0 && rect.x + rect.width <= p.viewportSize().width);
  assert.equal(await micki.locator("img").count(), 2);
  await micki.getByText("Yamask", { exact: true }).click();
  assert.equal(await menu.inputValue(), "Psychic Micki");
  assert.deepEqual(await p.locator("#versus-team img").evaluateAll((imgs) => imgs.map((img) => img.alt)), ["Yamask", "Golett"]);
  await p.locator("#event-dialog [type=submit]").click();
  await synced(p);
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.get().journal.at(-1).opponent), "Psychic Micki");

  await open("black-2", "Celestial Tower");
  assert.equal(await menu.locator('[value="Psychic Micki"]').textContent(), "Psychic Micki — Espeon");
  assert.equal(await menu.locator('[value="other"]').textContent(), "Other trainer…");
  await p.keyboard.press("Escape");
  await p.locator("#event-dialog .close").click();
  await open("red", "Route 21");
  await menu.getByRole("option", { name: "Fisherman 2 — Magikarp ×6", exact: true }).click();
  assert.equal(await p.locator("#versus-team img[alt=Magikarp]").count(), 6);
});

test("Log fight previews area trainers offline, keeps edits and saves a side fight after reconnecting", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => window.nuzlocke.v1.create({ game: "black", guided: true, starter: "Oshawott" }));
  await synced(p);
  const open = async (step) => {
    await p.locator("#stop").selectOption(step);
    await p.locator("#fight").click();
  };
  const menu = p.locator("#area-trainer");
  const team = () => p.locator("#versus-team img").evaluateAll((els) => els.map((e) => e.alt));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  const trainers = await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    const fromMap = () => api.areas().areas.find((a) => a.name === "Route 7").trainers;
    const fromGuide = () => api.guide().steps.find((s) => s.step === "Route 7").trainers;
    fromMap()[0].team[0].level = 1;
    fromGuide().length = 0;
    return [fromMap(), fromGuide()];
  });
  assert.deepEqual(trainers[0], trainers[1]);
  assert.equal(trainers[0][0].team[0].level, 31);
  await open("Route 7");
  assert.ok(await menu.evaluate((el) => el === document.activeElement && el.validity.valueMissing));
  assert.deepEqual(await menu.locator("option").evaluateAll((opts) => opts.map((o) => o.value)),
    ["", ...trainers[0].map((t) => t.name), "other"]);
  assert.equal(await menu.locator('[value="Youngster Mikey"]').textContent(), "Youngster Mikey — Dwebble, Simisage");
  assert.ok(await p.locator("#opponent").isHidden());
  await menu.selectOption("Youngster Mikey");
  assert.deepEqual(await team(), ["Dwebble", "Simisage"]);
  assert.deepEqual(await p.locator("#versus-team small").allTextContents(), ["Lv. 30", "Lv. 30"]);
  await p.locator("#event-note").fill("Almost a wipe");
  const fallen = p.locator("#fallen input").first();
  await fallen.check();
  await p.locator("#causes input").first().fill("Rock Blast");
  await menu.selectOption("Youngster Parker");
  assert.deepEqual(await team(), ["Palpitoad", "Scolipede", "Shelmet"]);
  assert.equal(await p.locator("#event-note").inputValue(), "Almost a wipe");
  assert.ok(await fallen.isChecked());
  assert.equal(await p.locator("#causes input").first().inputValue(), "Rock Blast");
  await fallen.uncheck();
  await menu.selectOption("other");
  assert.ok(await p.locator("#opponent").evaluate((el) => el === document.activeElement && el.required));
  assert.ok(await p.locator("#versus").isHidden());
  await p.locator("#opponent").fill("Old name");
  await menu.selectOption("Youngster Parker");
  await p.locator("#event-dialog [type=submit]").click();
  await p.getByText("Offline · saved here").waitFor();
  await p.context().setOffline(false);
  await synced(p);
  await p.reload();
  await synced(p);
  const entry = await p.evaluate(() => window.nuzlocke.v1.get().journal.at(-1));
  assert.deepEqual(entry, { id: entry.id, kind: "win", step: "Route 7", opponent: "Youngster Parker", note: "Almost a wipe", deaths: [] });
  await open("Route 2");
  assert.equal(await menu.inputValue(), "");
  assert.equal(await menu.locator('[value="Bianca"]').textContent(), "Bianca — Lillipup, Tepig");
  assert.ok(await p.locator("#versus").isHidden());
  await menu.selectOption("Bianca");
  assert.deepEqual(await team(), ["Lillipup", "Tepig"]);
  await p.locator("#event-dialog .close").click();
  await open("Bianca · Route 2");
  assert.ok(await menu.isHidden());
  assert.equal(await p.locator("#versus-name").innerText(), "Bianca");
});

test("Log fight fits a long trainer and a full team on a narrow screen and falls back to manual entry", async (t) => {
  const p = await (await fixture(t)).page();
  await p.setViewportSize({ width: 320, height: 620 });
  await p.evaluate(() => window.nuzlocke.v1.create({ game: "sun", guided: true, starter: "Rowlet" }));
  await synced(p);
  await p.locator("#stop").selectOption("Poni Gauntlet");
  await p.locator("#fight").click();
  const menu = p.locator("#area-trainer");
  await menu.click();
  const duo = menu.getByRole("option", { name: /^Veteran Duo Tsunekazu and Nobuko/ });
  await duo.scrollIntoViewIfNeeded();
  assert.equal(await duo.locator("img").count(), 6);
  assert.ok(await duo.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await duo.click();
  assert.equal(await menu.inputValue(), "Veteran Duo Tsunekazu and Nobuko");
  assert.equal(await p.locator("#versus-team img").count(), 6);
  for (const el of [menu, p.locator("#event-dialog form")])
    assert.ok(await el.evaluate((node) => node.scrollWidth <= node.clientWidth));
  await p.locator("#event-dialog .close").click();
  await p.evaluate(() => window.nuzlocke.v1.create({ game: "red", guided: true, starter: "Squirtle" }));
  await synced(p);
  await p.locator("#stop").selectOption("Route 1");
  await p.locator("#fight").click();
  assert.ok(await menu.isHidden());
  assert.equal(await menu.locator("option").count(), 0);
  assert.ok(await p.locator("#opponent").evaluate((el) => el === document.activeElement && el.required));
});

test("Black advances from Skyla through Cheren to Twist Mountain", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => window.nuzlocke.v1.create({ game: "black", guided: true, starter: "Oshawott" }));
  await synced(p);
  const step = p.locator("#stop");
  await step.selectOption("Route 7");
  await p.locator("#fight").click();
  const cheren = p.locator("#area-trainer option[value=Cheren]");
  assert.equal(await cheren.textContent(), "Cheren — Unfezant, Simipour, Liepard, Servine");
  await p.locator("#event-dialog .close").click();
  await step.selectOption("Skyla");
  for (const next of ["Cheren · Twist Mountain", "Twist Mountain"]) {
    await p.locator("#fight").click();
    await p.locator("#event-dialog [type=submit]").click();
    await synced(p);
    assert.equal(await step.inputValue(), next);
  }
  await p.reload();
  await synced(p);
  assert.equal(await step.inputValue(), "Twist Mountain");
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.guide().next), "Twist Mountain");
});

test("Route 7 shows Boldore for the Emolga trade only, including offline", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => window.nuzlocke.v1.create({ game: "black", guided: true, starter: "Oshawott" }));
  await synced(p);
  await p.locator("#open-areas").click();
  await p.locator("#areas").getByRole("button", { name: "Map", exact: true }).click();
  await p.locator('#areas .place[aria-label^="Route 7 ·"]').click();
  const rows = p.locator("#map-area li").filter({ hasText: "Emolga" });
  assert.equal(await rows.count(), 2);
  assert.deepEqual(await rows.locator(".trade-request").allTextContents(), ["Give Boldore"]);
  assert.match(await rows.filter({ hasText: "Give Boldore" }).innerText(), /Lv\. 30/);
  await p.getByRole("button", { name: "Open in timeline Route 7", exact: true }).click();
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  assert.deepEqual(await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    const fromMap = () => api.areas().areas.find((a) => a.name === "Route 7").trades;
    const fromGuide = () => api.guide().steps.find((s) => s.step === "Route 7").trades;
    fromMap().Emolga.give.length = 0;
    fromGuide().Emolga.give[0] = "Geodude";
    return [fromMap(), fromGuide()];
  }), [{ Emolga: { give: ["Boldore"] } }, { Emolga: { give: ["Boldore"] } }]);
  await p.setViewportSize({ width: 320, height: 640 });
  const method = p.getByLabel("Encounter method");
  const emolga = p.getByRole("button", { name: "Catch Emolga", exact: true });
  await method.selectOption("Trade");
  assert.equal(await emolga.locator(".trade-request").innerText(), "Give Boldore");
  assert.equal(await emolga.getAttribute("aria-description"), "Give Boldore");
  assert.ok(await p.locator("#stage-info .choices").evaluate((el) => el.scrollWidth <= el.clientWidth));
  await emolga.click();
  assert.equal(await p.locator("#catch-trade").innerText(), "Give Boldore");
  await p.getByRole("button", { name: "Cancel catch" }).click();
  await method.selectOption("Rustling Grass");
  assert.ok(!(await emolga.innerText()).includes("Boldore"));
  assert.equal(await emolga.getAttribute("aria-description"), null);
  await emolga.click();
  assert.ok(await p.locator("#catch-trade").isHidden());
  assert.equal(await p.locator("#catch-trade").textContent(), "");
});

test("guided Red follows a starter, offline encounter, gym death and portable journal", async (t) => {
  const f = await fixture(t, { quickCatch: true });
  const p = await f.page();
  await openLibrary(p);
  await p.locator("#create-run").click();
  await p.locator('#game-results [data-game="red"]').click();
  assert.equal(await p.locator("#starters button").count(), 3);
  await titleRun(p, "Kanto");
  await synced(p);
  assert.equal(await p.locator("#picker [data-species]").count(), 0);
  assert.ok(await p.locator("#member-form").isHidden());
  await p.getByRole("button", { name: "Choose Charmander", exact: true }).click();
  await named(p, "Charmander");
  await level(p, 5);
  await synced(p);
  assert.equal(await p.locator("#stop").inputValue(), "Rival · Lab");
  assert.match(await p.locator("#stage-info").innerText(), /Squirtle/);
  const save = p.locator("#event-dialog [type=submit]");
  await p.locator("#fight").click();
  await save.click();
  await synced(p);
  assert.equal(await p.locator("#stop").inputValue(), "Route 1");
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await p.getByLabel("Pidgey encounter level").selectOption("3");
  await p.getByRole("button", { name: "Catch Pidgey", exact: true }).click();
  await named(p, "Pidgey");
  await level(p, 3);
  assert.equal(await p.locator('#profile [name="met"]').getAttribute("placeholder"), "Route 1");
  assert.equal(await p.locator('#profile [name="metLevel"]').getAttribute("placeholder"), "3");
  await p.getByText("Offline · saved here").waitFor();
  await p.reload();
  await p.locator("#picker [data-species=Pidgey]").waitFor();
  await p.locator("#badges button").first().click();
  assert.match(await p.locator("#stage-info").innerText(), /Onix/);
  await p.locator("#fight").click();
  await p.locator("#fallen label").filter({ hasText: "Pidgey" }).locator("input").check();
  await p.locator("#event-note").fill("Critical hit");
  await save.click();
  const dead = p.locator("#picker [aria-label=Dead] [data-species=Pidgey]");
  await dead.waitFor();
  await p.getByText("Offline · saved here").waitFor();
  await p.context().setOffline(false);
  await synced(p);
  const pending = p.waitForEvent("download");
  await p.locator("#menu-button").click();
  await p.locator("#export-run").click();
  const buffer = await readFile(await (await pending).path());
  const chooser = p.waitForEvent("filechooser");
  await p.locator("#menu-button").click();
  await p.locator("#import-run").click();
  await (await chooser).setFiles({ name: "red.nuz", mimeType: "application/octet-stream", buffer });
  await titleRun(p, "Restored Red");
  await synced(p);
  await p.reload();
  await synced(p);
  await dead.waitFor();
  assert.match(await p.locator("#next-cap").innerText(), /Misty Lv. 21/);
  assert.equal(await p.locator("#badges [data-earned=true]").count(), 1);
  assert.equal(await p.locator("#journey-log [role=listitem]").count(), 4);
  assert.match(await p.locator("#journey-log").innerText(), /Boulder Badge\s+Died · Pidgey\s+Critical hit/);
});

test("guided Red preserves both players' catches when the same route is claimed offline", async (t) => {
  const f = await fixture(t, { quickCatch: true });
  const a = await f.page(), b = await f.page();
  await a.context().setOffline(true);
  await a.getByText("Offline", { exact: true }).waitFor();
  await a.locator("#stop").selectOption("Route 1");
  // The test party already has a Pidgey and a Rattata, so each is a dupe.
  await a.getByRole("button", { name: "Catch Pidgey", exact: true }).click();
  await a.getByRole("button", { name: "Catch anyway" }).click();
  await rename(a, "Falcon");
  await a.getByText("Offline · saved here").waitFor();
  await b.locator("#stop").selectOption("Route 1");
  await b.getByRole("button", { name: "Catch Rattata", exact: true }).click();
  await b.getByRole("button", { name: "Catch anyway" }).click();
  await synced(b);
  await a.context().setOffline(false);
  await a.locator("#mine").filter({ hasText: "Keep in box" }).click();
  await synced(a);
  await b.locator('#picker [aria-label="Box 1"] [data-species=Pidgey]').click();
  await named(b, "Falcon");
  assert.equal(await b.locator("#journey-log [role=listitem]").count(), 1);
  assert.match(await b.locator("#journey-log").innerText(), /Rattata/);
});

test("guided Red handles mobile onboarding, misses, optional battles and notes", async (t) => {
  const f = await fixture(t, { quickCatch: true });
  const p = await f.page();
  await p.setViewportSize({ width: 375, height: 800 });
  await openLibrary(p);
  await p.locator("#create-run").click();
  await p.locator('#game-results [data-game="red"]').click();
  await p.locator('#starters [aria-label="Squirtle"]').click();
  await titleRun(p, "Turtle");
  await synced(p);
  await named(p, "Squirtle");
  assert.match(await p.locator("#stage-info").innerText(), /Bulbasaur/);
  await p.locator("#skip").click();
  await p.getByRole("button", { name: "Missed encounter" }).click();
  await p.locator("#fight").click();
  await p.locator("#area-trainer").selectOption("other");
  await p.locator("#opponent").fill("Youngster");
  const won = p.getByRole("radio", { name: "Won", exact: true });
  assert.ok(await won.isChecked());
  await p.getByRole("radio", { name: "Lost", exact: true }).check();
  assert.ok(!(await won.isChecked()));
  await p.locator("#event-note").fill("Picked up a Potion");
  await p.locator("#event-dialog [type=submit]").click();
  await synced(p);
  await p.reload();
  await synced(p);
  assert.equal(await p.locator("#stop").inputValue(), "Route 22");
  const journal = await p.locator("#journey-log").innerText();
  assert.match(journal, /Lost · Youngster/);
  assert.match(journal, /Picked up a Potion/);
  await p.getByRole("button", { name: "Log", exact: true }).click();
  await p.locator("#journey-log").getByText("Route 1", { exact: true }).click();
  assert.match(await p.locator("#stage-info").innerText(), /Missed encounter/);
  assert.equal(await p.locator("#stage-info .choices").count(), 0);
});

test("individual death causes sync from the fight and can be corrected in details", async (t) => {
  const f = await fixture(t);
  const a = await f.page(), b = await f.page();
  await a.setViewportSize({ width: 320, height: 640 });
  await a.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await a.context().setOffline(true);
  await a.getByText("Offline", { exact: true }).waitFor();
  await a.locator("#stop").selectOption("Brock");
  await a.locator("#fight").click();
  const check = (name) => a.getByRole("checkbox", { name });
  const count = a.locator("#death-count");
  assert.equal(await a.locator("#causes input:visible").count(), 0);
  assert.equal(await count.innerText(), "Select anyone who died");
  await check(/Pip/).check();
  await a.getByLabel(/Cause of death for Pip/).fill("Bide");
  await check(/Fern/).check();
  await a.getByLabel(/Cause of death for Fern/).fill("Critical hit");
  await check(/Watt/).check();
  await a.getByLabel(/Cause of death for Watt/).fill("Ignore");
  assert.equal(await count.innerText(), "3 died");
  await check(/Watt/).uncheck();
  assert.equal(await count.innerText(), "2 died");
  assert.equal(await a.locator("#causes input:visible").count(), 2);
  const form = a.locator("#event-dialog form");
  assert.ok(await form.evaluate(el => el.scrollWidth <= el.clientWidth));
  await a.locator("#event-note").fill("Last potion");
  await a.locator("#event-dialog [type=submit]").click();
  await a.getByText("Offline · saved here").waitFor();
  await a.reload();
  for (const page of [a, b]) await page.getByRole("button", { name: "Log", exact: true }).click();
  await a.locator("#journey-log").getByText(/Pip — Bide/).waitFor();
  assert.doesNotMatch(await a.locator("#journey-log").innerText(), /Ignore|Watt/);
  await a.locator("#picker [data-member=pidgey]").click();
  await a.getByRole("tab", { name: "Run", exact: true }).click();
  assert.equal(await a.getByLabel("Date of death").count(), 0);
  assert.equal(await a.locator("#cause").inputValue(), "Bide");
  await a.locator("#cause").fill("Onix used Bide");
  await a.locator("#cause").press("Enter");
  await a.getByText("Offline · saved here").waitFor();
  await a.context().setOffline(false);
  await synced(a);
  await b.locator("#journey-log").getByText(/Pip — Onix used Bide/).waitFor();
  assert.match(await b.locator("#journey-log").innerText(), /Fern — Critical hit\s+Last potion/);
  await b.locator("#picker [data-member=bulbasaur]").click();
  await b.getByRole("tab", { name: "Run", exact: true }).click();
  assert.equal(await b.locator("#cause").inputValue(), "Critical hit");
  await b.locator("#cause").fill("");
  await b.locator("#cause").press("Enter");
  await synced(b);
  await a.waitForFunction(() => !document.querySelector("#journey-log").innerText.includes("Critical hit"));
  assert.match(await a.locator("#journey-log").innerText(), /Pip — Onix used Bide/);
  await b.locator("#picker [data-member=pikachu]").click();
  assert.ok(await b.locator("#cause").isVisible());
  assert.ok(await b.locator("#cause").isDisabled());
  await b.locator("#slot").selectOption({ label: "Dead" });
  await b.locator("#cause").fill("Poison on Route 3");
  await b.locator("#cause").press("Enter");
  await synced(b);
  await a.locator("#journey-log").getByText(/Watt — Poison on Route 3/).waitFor();
  assert.equal(await a.locator("#stop").inputValue(), "Route 3");
});

test("Red shows the matching VS sprite for every battle offline and in the journal", async (t) => {
  const p = await (await fixture(t)).page();
  const { trainers } = await import("../src/red/journey.ts");
  const expected = {
    "Rival · Lab": "rival1",
    "Rival · Route 22": "rival1",
    "Rival · Cerulean": "rival1",
    "Rival · S.S. Anne": "rival2",
    "Rival · Tower": "rival2",
    "Rival · Silph Co.": "rival2",
    "Rival · Route 22 rematch": "rival2",
    Champion: "rival3",
    "Giovanni · Hideout": "giovanni",
    "Giovanni · Silph Co.": "giovanni",
    "Lt. Surge": "lt.surge",
  };
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.reload();
  await p.getByText("Offline", { exact: true }).waitFor();
  const step = p.locator("#stop");
  await p.getByRole("separator", { name: "Run timeline" }).press("Home");
  const portrait = p.locator("#stage-info .trainer-sprite");
  for (const name of Object.keys(trainers)) {
    await step.selectOption(name);
    const bytes = await portrait.evaluate(async (img) => {
      await img.decode();
      return Array.from(new Uint8Array(await (await fetch(img.currentSrc)).arrayBuffer()));
    });
    const key = expected[name] ?? name.toLowerCase();
    assert.deepEqual(Buffer.from(bytes), await readFile("src/red/trainers/" + key + ".png"), name);
    assert.ok(await p.locator(".matchup").evaluate(el => el.scrollWidth <= el.clientWidth));
  }
  await step.selectOption("Route 1");
  assert.equal(await portrait.count(), 0);
  await step.selectOption("Brock");
  assert.ok(await p.locator("#fight").evaluate(el => el.scrollWidth <= el.clientWidth));
  const brock = await portrait.getAttribute("src");
  await p.locator("#fight").click();
  const versus = p.locator("#versus"), opponent = p.locator("#opponent");
  assert.equal(await versus.locator(".trainer-sprite").getAttribute("src"), brock);
  assert.deepEqual(await versus.locator("#versus-team img").evaluateAll(els => els.map(el => el.alt)), ["Geodude", "Onix"]);
  await p.waitForFunction(() => [...document.querySelectorAll("#event-dialog img")].every(el => el.complete && el.naturalWidth));
  assert.match(await versus.innerText(), /Brock\s*Boulder Badge/);
  assert.ok(await opponent.isHidden());
  await p.getByRole("radio", { name: "Lost", exact: true }).check();
  assert.equal(await p.locator("#event-dialog [type=submit]").innerText(), "Save loss");
  await p.getByRole("radio", { name: "Won", exact: true }).check();
  await p.locator("#event-dialog [type=submit]").click();
  assert.equal(await p.locator("#journey-log .trainer-sprite").getAttribute("src"), brock);
  await p.getByRole("button", { name: "Log", exact: true }).click();
  await p.locator("#journey-log button").first().click();
  assert.equal(await portrait.getAttribute("src"), brock);
  await p.locator("#fight").click();
  assert.ok(await versus.isHidden());
  await p.locator("#opponent").fill("Hiker");
  await p.locator("#event-dialog [type=submit]").click();
  assert.equal(await p.locator("#journey-log .trainer-sprite").count(), 1);
});

test("the dupes clause grays out families already caught, and still allows a catch", async (t) => {
  const p = await (await fixture(t, { quickCatch: true })).page();
  await openLibrary(p);
  await p.locator("#create-run").click();
  await p.locator('#game-results [data-game="red"]').click();
  await titleRun(p, "Dupes");
  await p.getByRole("button", { name: "Choose Bulbasaur", exact: true }).click();
  await named(p, "Bulbasaur");
  await p.locator("#stop").selectOption("Route 1");
  await p.getByRole("button", { name: "Catch Pidgey", exact: true }).click();
  await named(p, "Pidgey");
  await p.locator("#stop").selectOption("Route 2");
  const pidgey = p.getByRole("button", { name: "Catch Pidgey", exact: true });
  const rattata = p.getByRole("button", { name: "Catch Rattata", exact: true });
  assert.equal(await pidgey.getAttribute("aria-description"), "Already caught");
  assert.ok(await pidgey.locator("xpath=..").evaluate((row) => row.classList.contains("dupe")));
  assert.equal(await rattata.getAttribute("aria-description"), null);
  // A first click only warns.
  await pidgey.click();
  await p.getByRole("alert").getByText("You've already caught this Pokémon!").waitFor();
  assert.equal(await p.locator("#picker [data-species=Pidgey]").count(), 1);
  // Catching anyway records it.
  await p.getByRole("button", { name: "Catch anyway" }).click();
  await p.locator("#picker [data-species=Pidgey]").nth(1).waitFor();
  await synced(p);
});

test("the opponent and their whole team share one line when logging any fight", async (t) => {
  const p = await (await fixture(t)).page();
  const { trainers } = await import("../src/red/journey.ts");
  for (const [width, height] of [[1180, 860], [375, 740], [320, 640]]) {
    await p.setViewportSize({ width, height });
    let largest = 0;
    for (const name of Object.keys(trainers)) {
      await p.locator("#stop").selectOption(name);
      await p.locator("#fight").click();
      const row = await p.locator("#versus").evaluate((el) => {
        const box = el.getBoundingClientRect();
        const team = [...el.querySelectorAll("#versus-team > div")].map((m) => m.getBoundingClientRect());
        const text = el.querySelector("#versus-name").parentElement.getBoundingClientRect();
        return {
          size: team.length,
          height: box.height,
          tops: new Set(team.map((m) => m.top)).size,
          clear: team[0].left - text.right,
          spill: Math.round(team.at(-1).right - box.right),
          sideways: el.closest("form").scrollWidth - el.closest("form").clientWidth,
          cut: [...el.querySelectorAll("strong, #versus-badge")].some((n) => n.scrollWidth > n.clientWidth),
        };
      });
      const at = name + " at " + width;
      assert.equal(row.tops, 1, at);
      assert.ok(row.height <= 64, at + ": " + row.height);
      assert.ok(row.clear >= 0, at + ": " + row.clear);
      assert.ok(row.spill <= 0, at + ": " + row.spill);
      assert.equal(row.sideways, 0, at);
      assert.ok(!row.cut, at);
      largest = Math.max(largest, row.size);
      await p.keyboard.press("Escape");
    }
    assert.equal(largest, 6);
  }
});

test("the Champs subclause counts champions but leaves earlier losses available in the guide and Log event", async (t) => {
  const p = await (await fixture(t)).page();
  const { encodeSave } = await import("../src/save.ts");
  const hall = crypto.randomUUID();
  const dead = crypto.randomUUID();
  const file = encodeSave({
    title: "Second gen", game: "red", activity: [],
    boxes: [
      { id: "0", name: "Box 1" },
      { id: hall, name: "Gen 1", style: { inheritFrom: "Champs", background: "route-1" } },
      { id: dead, name: "Memorial", style: { inheritFrom: "Dead", background: "sky" } },
    ],
    members: [
      { id: crypto.randomUUID(), species: "Beedrill", name: "Stinger", level: 60, slot: 0, box: hall },
      { id: crypto.randomUUID(), species: "Pidgeot", name: "Sky", level: 40, slot: 0, box: dead, details: { origin: "Blue" } },
      { id: crypto.randomUUID(), species: "Raticate", name: "Chip", level: 24, slot: 0, box: dead },
    ],
  });
  await p.evaluate((data) => window.nuzlocke.v1.importRun(new Uint8Array(data)), [...file]);
  await synced(p);
  await p.locator("#stop").selectOption("Route 2");
  const weedle = p.getByRole("button", { name: "Catch Weedle", exact: true });
  const pidgey = p.getByRole("button", { name: "Catch Pidgey", exact: true });
  const rattata = p.getByRole("button", { name: "Catch Rattata", exact: true });
  assert.equal(await weedle.getAttribute("aria-description"), null);
  assert.equal(await pidgey.getAttribute("aria-description"), null);
  assert.equal(await rattata.getAttribute("aria-description"), "Already caught: Raticate");
  // The subclause shows only under the dupes clause, and bans the Champ's line.
  await p.locator("#game-tab").click();
  const sub = p.getByRole("checkbox", { name: "Count Champs' lines as dupes" });
  await sub.check();
  await synced(p);
  assert.equal(await weedle.getAttribute("aria-description"), "Already caught: Beedrill");
  assert.equal(await pidgey.getAttribute("aria-description"), null);
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.guide().steps.find(s => s.step === "Route 2").dupes),
    { Weedle: "Beedrill", Rattata: "Raticate" });
  await p.click("#game-event");
  const dialog = p.locator("#manual-event");
  await dialog.getByLabel("Event location").selectOption("Route 2");
  const species = dialog.getByLabel("Caught species");
  await species.selectOption("Weedle");
  await dialog.getByText(/Already caught Beedrill/).waitFor();
  await species.selectOption("Pidgey");
  assert.equal(await dialog.getByText(/Already caught/).count(), 0);
  await species.selectOption("Rattata");
  await dialog.getByText(/Already caught Raticate/).waitFor();
  await p.keyboard.press("Escape");
  await p.getByRole("checkbox", { name: "Skip duplicate species" }).uncheck();
  assert.ok(await sub.isHidden());
  await synced(p);
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.get().rules.enabled.filter((k) => k.startsWith("dupe"))), []);
  assert.equal(await weedle.getAttribute("aria-description"), null);
  assert.equal(await rattata.getAttribute("aria-description"), null);
});

test("other games guide their own encounters, badges and fights offline", async (t) => {
  const f = await fixture(t, { quickCatch: true });
  const p = await f.page();
  await openLibrary(p);
  await p.locator("#create-run").click();
  await p.locator('#game-results [data-game="soulsilver"]').click();
  assert.deepEqual(
    await p.locator("#starters button").evaluateAll((all) => all.map((b) => b.ariaLabel)),
    ["Chikorita", "Cyndaquil", "Totodile"],
  );
  await p.locator('#starters [aria-label="Cyndaquil"]').click();
  await titleRun(p, "Johto");
  await named(p, "Cyndaquil");
  await synced(p);
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.reload();
  await p.getByText("Offline", { exact: true }).waitFor();
  const badges = p.locator("#badges button");
  assert.equal(await badges.count(), 16);
  assert.equal(await p.locator("#badges").getAttribute("aria-label"), "Johto badges");
  assert.match(await p.locator("#next-cap").innerText(), /Falkner Lv\. 13/);
  await p.waitForFunction(() => [...document.querySelectorAll("#badges img")].every((i) => i.complete && i.naturalWidth));
  await p.locator("#stop").selectOption("Route 29");
  await p.getByRole("button", { name: "Catch Sentret", exact: true }).first().click();
  await named(p, "Sentret");
  // The rival answers this run's starter, so there is nothing to choose.
  await p.locator("#stop").selectOption("Silver · Cherrygrove City");
  assert.match(await p.locator("#stage-info").innerText(), /Totodile/);
  assert.equal(await p.getByLabel("Preview starter").count(), 0);
  assert.equal(await p.locator("#stage-info .trainer-sprite").count(), 0);
  await badges.first().click();
  assert.equal(await p.locator("#stop").inputValue(), "Falkner");
  await p.locator("#fight").click();
  assert.match(await p.locator("#versus").innerText(), /Falkner\s*Zephyr Badge/);
  await p.locator("#event-dialog [type=submit]").click();
  assert.match(await p.locator("#journey-log").innerText(), /Falkner[\s\S]*Zephyr Badge/);
  assert.match(await p.locator("#next-cap").innerText(), /Bugsy/);
  await p.locator("#analysis").click();
  const modal = p.locator("#match-analysis");
  await modal.waitFor();
  await modal.getByLabel("Analysis opponent").selectOption("Whitney");
  assert.equal(await modal.locator(".foe").last().getAttribute("aria-label"), "Miltank · Lv. 19");
  await modal.getByLabel("Opponent team").selectOption("");
  assert.ok(await modal.locator("#scout-fields").isVisible());
  assert.ok(await modal.getByLabel("Analysis opponent").isHidden());
});

test("every game's timeline opens with its awards drawn and no sideways scroll", async (t) => {
  const p = await (await fixture(t)).page();
  const { games } = await import("../src/games.ts");
  const { journeyFor } = await import("../src/journey.ts");
  await p.setViewportSize({ width: 375, height: 740 });
  for (const game of Object.keys(games)) {
    const { badges, steps } = journeyFor(game);
    const { run } = await p.evaluate(
      (game) => window.nuzlocke.v1.create({ game, guided: true, title: game }),
      game,
    );
    await p.waitForFunction((id) => window.nuzlocke.v1.get().id === id, run.id);
    await p.waitForFunction((n) => document.querySelectorAll("#stop option").length === n, steps.length);
    const strip = await p.locator("#badges").evaluate(async (el) => {
      const images = [...el.querySelectorAll("img")];
      await Promise.all(images.map((i) => i.decode()));
      return { count: images.length, wide: el.scrollWidth > el.clientWidth };
    });
    assert.equal(strip.count, Object.keys(badges).length, game);
    assert.ok(!strip.wide, game);
    const text = await p.locator("#stage-info").innerText();
    for (const name of journeyFor(game).starters) assert.ok(text.includes(name), game + " " + name);
  }
});

test("a regional catch keeps its form and artwork", async (t) => {
  const p = await (await fixture(t, { quickCatch: true })).page();
  await p.evaluate(() => window.nuzlocke.v1.create({ game: "moon", guided: true, starter: "Litten", title: "Alola" }));
  await named(p, "Litten");
  await p.locator("#stop").selectOption("Route 1");
  await p.getByRole("button", { name: "Catch Rattata (Alolan)", exact: true }).first().click();
  await named(p, "Rattata");
  const run = await p.evaluate(() => window.nuzlocke.v1.get());
  assert.deepEqual(run.members[1].details, { form: "Alolan" });
});

test("the route draws forks and side trips with the run on them", async (t) => {
  const p = await (await fixture(t)).page();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ game: "red", guided: true, starter: "Squirtle", title: "Kanto" });
    api.command({ action: "log", entry: { step: "Route 1", kind: "catch", species: "Pidgey", method: "Grass", level: 3 } });
    api.command({ action: "log", entry: { step: "Route 22", kind: "skip" } });
  });
  const route = p.locator("#route");
  const row = (name) => route.getByRole("button", { name });
  await row("Route 1 · Caught Pidgey").waitFor();
  await row("Route 22 · Skipped · Optional").waitFor();
  assert.equal(await route.locator("details[open]").count(), 1);
  assert.equal(await route.locator("[aria-current=step]").count(), 1);
  // A chapter opens on demand, and any stop can be chosen from it.
  await route.locator("summary", { hasText: "Koga and Sabrina" }).click();
  assert.deepEqual(await route.locator(".fork-label").allInnerTexts(), ["Either way", "Any order"]);
  await row("Route 16").click();
  assert.equal(await p.locator("#stop").inputValue(), "Route 16");
  await p.getByRole("button", { name: "Full map" }).click();
  const map = p.getByRole("dialog", { name: "Red route" });
  assert.equal(await map.locator(".chapter").count(), 9);
  assert.match(await map.locator("#map-summary").innerText(), /2 catches · 0 wins · 0 deaths/);
  await map.getByRole("button", { name: /^Brock · / }).click();
  assert.equal(await map.count(), 0);
  assert.equal(await p.locator("#stop").inputValue(), "Brock");
  // Notes attach to the step on screen, and the choice of view survives a reload.
  await p.getByRole("button", { name: "Log", exact: true }).click();
  await p.getByLabel("Add a note to this step").fill("Grind to 12 first");
  await p.keyboard.press("Enter");
  await p.locator("#journey-log").getByText("Grind to 12 first").waitFor();
  assert.equal(await p.getByLabel("Add a note to this step").inputValue(), "");
  const { markdown, entries } = await p.evaluate(() => window.nuzlocke.v1.journal());
  assert.match(markdown, /## Brock\n\n- Grind to 12 first/);
  assert.equal(entries.at(-1).step, "Brock");
  await p.waitForFunction(() => document.body.innerText.includes("Synced"));
  await p.reload();
  await p.locator("#journey-log").getByText("Grind to 12 first").waitFor();
  assert.equal(await route.isVisible(), false);
  assert.deepEqual(errors, []);
});

test("parallel stories get a lane each and the map fits a phone", async (t) => {
  const p = await (await fixture(t)).page();
  await p.setViewportSize({ width: 390, height: 780 });
  await p.evaluate(() => window.nuzlocke.v1.create({ game: "scarlet", guided: true, title: "Paldea" }));
  await p.locator("#open-map").evaluate((button) => button.click());
  const map = p.locator("#route-map");
  await map.locator(".chapter").first().waitFor();
  assert.deepEqual(await map.locator(".fork-label span").allInnerTexts(), ["Victory Road", "Path of Legends", "Starfall Street"]);
  const box = await map.boundingBox();
  assert(box.x >= 0 && box.x + box.width <= 390, JSON.stringify(box));
});

test("Radical Red is chosen as a ROM hack and plays through its own data", async (t) => {
  const p = await (await fixture(t, { quickCatch: true })).page();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.evaluate(() => window.nuzlocke.v1.create({ game: "emerald", guided: true, title: "Hack" }));
  await p.locator("#game-version").click();
  const picker = p.locator("#game-picker");
  assert.equal(await picker.locator("h3").last().innerText(), "ROM hacks");
  await picker.locator('[data-game="radical-red"]').click();
  await p.waitForFunction(() => window.nuzlocke.v1.get().game === "radical-red");
  assert.equal(await p.locator("#stage-info .encounter").count(), 27);
  await p.getByRole("button", { name: "Choose Sprigatito" }).click();
  await p.locator("#stop").selectOption("Blue · Route 22");
  // Which starter Blue has is a choice, and it stays for the next fight.
  await p.getByLabel("Preview starter").selectOption("Blue’s Charmander");
  await p.locator("#stage-info .encounter").first().waitFor();
  await p.locator("#stop").selectOption("Blue · Cerulean City");
  assert.equal(await p.getByLabel("Preview starter").inputValue(), "Blue’s Charmander");
  await p.locator("#analysis").click();
  await p.locator("#match-analysis").getByText("Radical Red Showdown").waitFor();
  await p.locator("#close-analysis").click();
  // Gifts have no known level, so it's asked for.
  await p.locator("#stop").selectOption("Route 5");
  await p.getByLabel("Encounter method").selectOption("Gift");
  await p.getByRole("button", { name: "Catch Eevee" }).click();
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.get().members.length), 1);
  await p.getByLabel("Eevee encounter level").fill("20");
  await p.getByRole("button", { name: "Catch Eevee" }).click();
  await p.waitForFunction(() => window.nuzlocke.v1.get().members.some((m) => m.species === "Eevee" && m.level === 20));
  assert.deepEqual(errors, []);
});

test("optional catch prompt saves a guided encounter offline as a single edit", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const other = await f.page();
  await other.locator("#menu-button").click();
  await other.locator("#open-settings").click();
  assert.ok(await other.locator("#catch-prompt").isChecked());
  await other.locator("#catch-prompt").uncheck();
  await other.locator("#settings [value=save]").click();
  await other.reload();
  await synced(other);
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.catchPrompt()), true);
  assert.equal(await other.evaluate(() => window.nuzlocke.v1.catchPrompt()), false);
  const id = await p.evaluate(() => window.nuzlocke.v1.create({ game: "red", strict: true }).run.id);
  await synced(p);
  await other.waitForFunction((id) => window.nuzlocke.v1.list().some((r) => r.id === id), id);
  await other.evaluate((id) => window.nuzlocke.v1.open(id), id);
  const dialog = p.locator("#catch-dialog");
  await p.getByRole("button", { name: "Choose Charmander", exact: true }).click();
  assert.ok(await dialog.locator("fieldset.gender").isHidden());
  assert.ok(await dialog.locator("#catch-ability-options").isHidden());
  assert.ok(await dialog.locator("input[list=catch-abilities]").isHidden());
  await dialog.locator("#catch-cancel").click();
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.get().members.length), 0);
  await p.getByRole("button", { name: "Choose Charmander", exact: true }).click();
  await dialog.locator("[type=submit]").click();
  await named(p, "Charmander");
  await p.locator("#fight").click();
  await p.locator("#event-dialog [type=submit]").click();
  await synced(p);
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await p.getByLabel("Pidgey encounter level").selectOption("3");
  await p.getByRole("button", { name: "Catch Pidgey", exact: true }).click();
  assert.equal(await dialog.locator("[name=level]").inputValue(), "3");
  assert.equal(await dialog.locator("[name=move1]").inputValue(), "Gust");
  await dialog.locator("[name=nickname]").fill("Breeze");
  await dialog.locator("[name=level]").selectOption("2");
  await dialog.locator("[type=submit]").click();
  await named(p, "Breeze");
  await p.evaluate(() => window.nuzlocke.v1.undo());
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.get().members.length), 1);
  await p.evaluate(() => window.nuzlocke.v1.redo());
  await p.getByText("Offline · saved here").waitFor();
  await p.reload();
  await p.locator("#picker [data-species=Pidgey]").waitFor();
  await p.context().setOffline(false);
  await synced(p);
  // Offline catch, undo and redo can arrive in separate frames. Reading after
  // the first catch can land on the undo, when Charmander is the last member.
  const revision = await p.evaluate(() => window.nuzlocke.v1.get().revision);
  await other.waitForFunction((revision) => window.nuzlocke.v1.get().revision >= revision, revision);
  const run = await other.evaluate(() => window.nuzlocke.v1.get());
  assert.equal(run.members.at(-1).name, "Breeze");
  assert.equal(run.members.at(-1).species, "Pidgey");
  assert.equal(run.members.at(-1).details.move1, "Gust");
  assert.equal(run.journal.at(-1).level, 2);
  assert.equal(run.journal.at(-1).id, run.members.at(-1).id);
});

test("manual catch and starter prompts respect levels, profile edits and cancellation on mobile", async (t) => {
  const p = await (await fixture(t)).page();
  await p.setViewportSize({ width: 360, height: 720 });
  await openLibrary(p);
  await p.locator("#create-run").click();
  await p.locator('#game-results [data-game="sword"]').click();
  await p.locator('#starters [aria-label="Grookey"]').click();
  await titleRun(p, "Galar");
  const dialog = p.locator("#catch-dialog");
  await dialog.getByRole("radio", { name: "Male", exact: true }).check();
  await dialog.locator("[name=nickname]").fill("Leaf");
  await dialog.locator("[type=submit]").click();
  await named(p, "Leaf");
  await synced(p);
  await p.locator("#add-pokemon").click();
  await p.getByRole("searchbox", { name: "Search Pokémon" }).fill("Pikachu");
  await p.locator('#pokemon-results [aria-label="Pikachu"]').click();
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await dialog.locator("[name=level]").fill("16");
  const firstMove = dialog.locator("[name=move1]");
  assert.ok(await firstMove.evaluate((el) => el.scrollWidth <= el.clientWidth));
  const expected = await p.evaluate(() => window.nuzlocke.v1.catchMoves({ species: "Pikachu", level: 16 }));
  assert.deepEqual(await dialog.locator("input[name^=move]").evaluateAll((els) => els.map((el) => el.value)), expected);
  await dialog.locator("[name=move1]").fill("Surf");
  await dialog.locator("[name=level]").fill("20");
  assert.equal(await dialog.locator("[name=move1]").inputValue(), "Surf");
  await dialog.locator("#catch-reset").click();
  assert.equal(await dialog.locator("[name=move1]").inputValue(), "Double Team");
  await dialog.locator("[name=move4]").fill("Thunderbolt");
  const gender = dialog.getByRole("group", { name: "Gender" });
  assert.ok(await gender.getByRole("radio", { name: "None" }).isChecked());
  await gender.getByRole("radio", { name: "Neutral" }).check();
  assert.equal(await gender.locator("input:checked").inputValue(), "Genderless");
  await gender.getByRole("radio", { name: "Female", exact: true }).check();
  assert.ok(await p.locator('#gender [value="Male"]').isChecked());
  await dialog.locator("[name=nickname]").fill("Spark");
  await dialog.locator("[name=nature]").selectOption("Jolly");
  await dialog.locator("[name=shiny]").check();
  await dialog.locator("[type=submit]").click();
  await named(p, "Spark");
  await synced(p);
  const member = await p.evaluate(() => window.nuzlocke.v1.get().members.at(-1));
  assert.equal(member.level, 20);
  assert.deepEqual(member.details, {
    move1: "Double Team", move2: "Electro Ball", move3: "Feint", move4: "Thunderbolt",
    gender: "Female", nature: "Jolly", shiny: "1",
  });
});

test("Skip for now keeps Nacrene fossils open across reloads and a later catch", async (t) => {
  const p = await (await fixture(t)).page();
  await p.setViewportSize({ width: 320, height: 640 });
  await p.evaluate(() => window.nuzlocke.v1.create({ game: "black", guided: true, starter: "Oshawott" }));
  await synced(p);
  const step = p.locator("#stop");
  const skip = p.getByRole("button", { name: "Skip for now", exact: true });
  const state = () => p.evaluate(() => {
    const api = window.nuzlocke.v1;
    return {
      area: api.areas().areas.find((a) => a.name === "Nacrene City").state,
      skipped: api.guide().steps.find((s) => s.step === "Nacrene City").skipped,
      count: api.get().members.length,
    };
  });
  await step.selectOption("Nacrene City");
  assert.equal(await p.getByLabel("Encounter method").inputValue(), "Fossil");
  await skip.click();
  await synced(p);
  assert.equal(await step.inputValue(), "N · Nacrene City");
  await p.reload();
  await synced(p);
  assert.equal(await step.inputValue(), "N · Nacrene City");
  assert.deepEqual(await state(), { area: "open", skipped: true, count: 1 });
  await step.selectOption("Nacrene City");
  assert.match(await step.locator("option:checked").innerText(), /Skipped/);
  const fossil = p.getByRole("button", { name: "Catch Archen", exact: true });
  await fossil.click();
  const dialog = p.locator("#catch-dialog");
  const buttons = dialog.locator(".form-actions button");
  const tops = await buttons.evaluateAll((items) => items.map((el) => el.offsetTop));
  assert.equal(new Set(tops).size, 1);
  await dialog.locator("[name=nickname]").fill("Discard");
  await dialog.getByRole("button", { name: "Skip for now" }).click();
  await synced(p);
  assert.equal(await step.inputValue(), "N · Nacrene City");
  assert.deepEqual(await state(), { area: "open", skipped: true, count: 1 });
  await step.selectOption("Nacrene City");
  await fossil.click();
  assert.equal(await dialog.locator("[name=nickname]").inputValue(), "");
  await dialog.locator("[type=submit]").click();
  await synced(p);
  assert.deepEqual(await state(), { area: "caught", skipped: false, count: 2 });
  await step.selectOption("Nacrene City");
  assert.ok(await skip.isHidden());
});

test("strict catches select a sole gender and reset for mixed species and free edit", async (t) => {
  const p = await (await fixture(t)).page();
  const dialog = p.locator("#catch-dialog");
  const options = dialog.locator(".gender");
  const selected = () => options.locator("input:checked").inputValue();
  const add = async (species) => {
    await p.locator("#add-pokemon").click();
    await p.getByRole("searchbox", { name: "Search Pokémon" }).fill(species);
    await p.locator("#pokemon-results").getByRole("button", { name: species, exact: true }).click();
  };
  const save = async (expected) => {
    await dialog.locator("[type=submit]").click();
    await synced(p);
    assert.equal(await p.evaluate(() => window.nuzlocke.v1.get().members.at(-1).details.gender), expected);
    assert.equal(await p.locator("#gender input:checked").inputValue(), expected);
  };
  await p.setViewportSize({ width: 360, height: 720 });
  const defaults = await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ game: "black", strict: true, guided: true, starter: "Oshawott" });
    return api.roster().schema.fixedGenders;
  });
  await synced(p);
  assert.equal(defaults.Vullaby, "Female");
  await p.locator("#stop").selectOption("Route 10");
  await p.getByLabel("Encounter method").selectOption("Dark Grass");
  const catchBird = p.getByRole("button", { name: "Catch Vullaby", exact: true });
  await catchBird.click();
  assert.equal(await selected(), "Female");
  assert.equal(await options.locator("input:enabled").count(), 1);
  await dialog.locator("#catch-cancel").click();
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.get().members.length), 1);
  await catchBird.click();
  await dialog.locator("[name=level]").selectOption("41");
  assert.equal(await selected(), "Female");
  await save("Female");
  for (const [species, value] of [["Rufflet", "Male"], ["Magnemite", "Genderless"]]) {
    await add(species);
    assert.equal(await selected(), value);
    assert.equal(await options.locator("input:enabled").count(), 1);
    await save(value);
  }
  await add("Oshawott");
  assert.equal(await selected(), "");
  assert.equal(await options.locator("input:enabled").count(), 4);
  await options.getByRole("radio", { name: "Male", exact: true }).check();
  await save("Male");
  await p.evaluate(() => window.nuzlocke.v1.command({ action: "game", game: "black", strict: false }));
  await add("Vullaby");
  assert.equal(await selected(), "");
  assert.equal(await options.locator("input:enabled").count(), 4);
  await options.getByRole("radio", { name: "Male", exact: true }).check();
  await save("Male");
});

test("quick strict catches keep their gender offline, through undo, reload and sync", async (t) => {
  const f = await fixture(t, { quickCatch: true });
  const p = await f.page(), other = await f.page();
  const id = await p.evaluate(() => window.nuzlocke.v1.create({ game: "black", guided: true, strict: true }).run.id);
  await synced(p);
  await other.waitForFunction((id) => window.nuzlocke.v1.list().some(r => r.id === id), id);
  await other.evaluate((id) => window.nuzlocke.v1.open(id), id);
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await p.locator("#stop").selectOption("Route 10");
  await p.getByLabel("Encounter method").selectOption("Dark Grass");
  await p.getByRole("button", { name: "Catch Vullaby", exact: true }).click();
  const genders = (page) => page.evaluate(() => window.nuzlocke.v1.get().members.map(m => m.details?.gender));
  assert.deepEqual(await genders(p), ["Female"]);
  await p.evaluate(() => window.nuzlocke.v1.undo());
  assert.deepEqual(await genders(p), []);
  await p.evaluate(() => window.nuzlocke.v1.redo());
  await p.locator("#add-pokemon").click();
  await p.getByRole("searchbox", { name: "Search Pokémon" }).fill("Rufflet");
  await p.locator("#pokemon-results").getByRole("button", { name: "Rufflet", exact: true }).click();
  await p.getByText("Offline · saved here").waitFor();
  await p.reload();
  await p.locator("#picker [data-species=Rufflet]").waitFor();
  assert.deepEqual(await genders(p), ["Female", "Male"]);
  await p.context().setOffline(false);
  await synced(p);
  await other.waitForFunction(() => window.nuzlocke.v1.get().members.length === 2);
  assert.deepEqual(await genders(other), ["Female", "Male"]);
  await p.locator("#picker [data-species=Rufflet]").click();
  const species = p.locator("#profile [name=species]");
  await species.fill("Magnemite");
  await species.press("Enter");
  await synced(p);
  assert.equal(await p.locator("#gender input:checked").inputValue(), "Genderless");
  await other.waitForFunction(() => window.nuzlocke.v1.get().members[1].species === "Magnemite");
  assert.deepEqual(await genders(other), ["Female", "Genderless"]);
  await p.evaluate(() => window.nuzlocke.v1.undo());
  await synced(p);
  await other.waitForFunction(() => window.nuzlocke.v1.get().members[1].species === "Rufflet");
  assert.deepEqual(await genders(other), ["Female", "Male"]);
});

test("catch abilities fill Mummy, preserve strict choices and allow free edits", async (t) => {
  const p = await (await fixture(t)).page();
  const dialog = p.locator("#catch-dialog");
  const group = dialog.getByRole("group", { name: "Ability" });
  const ability = name => group.getByRole("radio", { name, exact: true });
  const open = async species => {
    await p.locator("#stop").selectOption("Relic Castle");
    await p.getByRole("button", { name: "Catch " + species, exact: true }).click();
    await dialog.waitFor();
  };
  const start = strict => p.evaluate(strict => {
    const api = window.nuzlocke.v1;
    api.create({ game: "black", guided: true, strict, starter: "Oshawott" });
    return api.catchAbilities({ species: "Yamask" });
  }, strict);
  await p.setViewportSize({ width: 320, height: 640 });
  assert.deepEqual(await start(true), { choices: ["Mummy"], ability: "Mummy" });
  await open("Sandile");
  assert.ok(await ability("Unknown").isChecked());
  assert.ok(await dialog.locator("input[list=catch-abilities]").isHidden());
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
  await ability("Moxie").check();
  await dialog.getByRole("radio", { name: "Female", exact: true }).check();
  assert.ok(await ability("Moxie").isChecked());
  await dialog.locator("[type=submit]").click();
  await synced(p);
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.get().members.at(-1).details.ability), "Moxie");
  await start(true);
  await open("Yamask");
  assert.ok(await ability("Mummy").isChecked());
  assert.equal(await ability("Moxie").count(), 0);
  await dialog.getByRole("radio", { name: "Female", exact: true }).check();
  await dialog.locator("[name=level]").selectOption("19");
  await dialog.locator("[type=submit]").click();
  await synced(p);
  const caught = await p.evaluate(() => window.nuzlocke.v1.get().members.at(-1));
  assert.equal(caught.species, "Yamask");
  assert.equal(caught.details.ability, "Mummy");
  assert.equal(caught.details.move4, "Hex");

  await start(false);
  await open("Yamask");
  const field = dialog.getByRole("combobox", { name: "Ability" });
  assert.equal(await field.inputValue(), "Mummy");
  await field.fill("Custom");
  await dialog.getByRole("radio", { name: "Male", exact: true }).check();
  assert.equal(await field.inputValue(), "Custom");
  await dialog.locator("#catch-cancel").click();
  await open("Sandile");
  assert.equal(await field.inputValue(), "");
});
