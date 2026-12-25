import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, synced } from "./browser-fixture.mjs";

test("Battle analysis compares both teams in a modal without changing the timeline", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const other = await f.page();
  const panel = p.getByRole("dialog", { name: "Battle analysis" });
  const step = p.locator("#stop");
  const cells = panel.locator(".match-cell");
  const launch = p.getByRole("button", { name: "Analysis", exact: true });
  await step.selectOption("Brock");
  await launch.click();
  await panel.waitFor();
  assert.ok(await panel.evaluate(el => el.matches(":modal")));
  assert.equal(await cells.count(), 12);
  await cells.nth(3).click();
  assert.match(await panel.locator(".pair").innerText(), /Bulbasaur[\s\S]*Onix/);
  assert.match(await panel.innerText(), /Bide/);
  assert.match(await panel.innerText(), /estimated/);
  assert.match(await panel.locator(".verdict").innerText(), /One-on-one, your party beats/);
  assert.match(await cells.first().getAttribute("aria-label"), /wins in|KO|needs|usually wins/);
  assert.equal(await panel.locator(".stat-track").count(), 10);
  await panel.locator(".fighter img").evaluateAll(imgs => Promise.all(imgs.map(img => img.decode())));
  assert.equal(await panel.locator('.fighter img[src^="/portraits/"]').count(), 2);
  const butterfree = await p.evaluate(
    () => window.nuzlocke.v1.get().members.find((m) => m.species === "Butterfree").id,
  );
  await panel.locator(`.bench button[data-id="${butterfree}"]`).click();
  assert.match(await panel.locator(".pair").innerText(), /Butterfree/);
  assert.match(await panel.locator(".move-impact").first().innerText(), /22–27%/);
  await panel.locator("summary").click();
  assert.match(await panel.locator("details").innerText(), /4×/);
  await panel.getByText("Your attacks").click();
  await other.getByRole("tab", { name: "Battle" }).click();
  await other.locator("#move-input").fill("Surf");
  await other.locator("#move-input").press("Enter");
  await cells.first().filter({hasText:"4×"}).waitFor();
  await panel.getByText("Their attacks").click();
  assert.equal(await cells.first().innerText(),"1×");
  await other.locator("#slot").selectOption("0");
  await cells.nth(10).waitFor({state:"detached"});
  assert.equal(await cells.count(),10);
  await p.setViewportSize({width:320,height:740});
  await panel.getByLabel("Analysis opponent").selectOption("Champion");
  assert.equal(await cells.count(),30);
  await cells.last().click();
  assert.match(await panel.innerText(),/Charizard/);
  await panel.getByLabel("Analysis starter").selectOption("Charmander");
  await cells.last().click();
  assert.match(await panel.innerText(),/Blastoise/);
  assert.ok(await panel.locator(".analysis-content").evaluate(el=>el.scrollWidth<=el.clientWidth));
  await panel.getByLabel("Close analysis").click();
  assert.ok(await panel.isHidden());
  assert.equal(await step.inputValue(),"Brock");
  assert.ok(await launch.evaluate(el=>document.activeElement===el));
  await launch.click();
  await panel.waitFor();
  await p.keyboard.press("Escape");
  await panel.waitFor({ state: "hidden" });
  assert.equal(await p.locator("#stage-info .encounter").count(),2);
  assert.equal(await p.locator("#journey-log [role=listitem]").count(),0);
});

test("Analysis can scout an opponent offline with an empty party", async (t) => {
  const p = await (await fixture(t)).page();
  for (let i = 0; i < 6; i++) {
    await p.locator("#picker [data-location=party] button").last().click();
    await p.locator("#slot").selectOption("0");
  }
  await synced(p);
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await p.locator("#stop").selectOption("Brock");
  await p.locator("#analysis").click();
  const panel = p.locator("#match-analysis");
  await panel.locator(".foe").last().click();
  await panel.locator(".fighter img.pixel").waitFor();
  assert.match(await panel.innerText(), /Empty party/);
  assert.match(await panel.innerText(), /Bide/);
  assert.equal(await panel.locator(".match-cell").count(), 0);
  await p.mouse.click(1,1);
  assert.ok(await panel.isHidden());
});

test("Analysis follows game generations offline and keeps ROM hack mechanics independent of the roster", async (t) => {
  const p = await (await fixture(t)).page();
  const modal = p.locator("#match-analysis");
  const launch = p.locator("#analysis");
  const generation = modal.locator("#analysis-generation");
  const opponent = modal.locator("#scout-species");
  const moves = modal.locator("#scout-moves");
  const foe = modal.locator(".move-list").last();
  async function game(id) {
    await p.locator("#game-version").click();
    await p.locator('#game-results [data-game="' + id + '"]').click();
    await launch.click();
    await modal.waitFor();
    if (id !== "red") await modal.getByLabel("Opponent team").selectOption("");
  }
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await game("firered");
  assert.equal(await generation.innerText(), "Gen III");
  assert.equal(await modal.locator(".stat-track").count(), 12);
  await opponent.fill("Gyarad");
  await modal.getByRole("option", { name: "Gyarados", exact: true }).click();
  await moves.fill("Bite");
  await moves.press("Enter");
  assert.match(await foe.innerText(), /Special · 60 BP/);
  await modal.getByLabel("Close analysis").click();
  await game("platinum");
  assert.equal(await generation.innerText(), "Gen IV");
  await moves.fill("Bite");
  await moves.press("Enter");
  assert.match(await foe.innerText(), /Physical · 60 BP/);
  await modal.getByLabel("Close analysis").click();
  await p.locator("#game-tab").click();
  await p.locator("#edit-custom-game").click();
  await p.locator("#custom-name").fill("Radical Red");
  await p.getByLabel("Base game").selectOption("firered");
  await p.getByLabel("Roster generation").selectOption("9");
  await p.locator("#custom-game .primary").click();
  await launch.click();
  await modal.waitFor();
  const gen = modal.getByLabel("Battle generation");
  assert.equal(await gen.inputValue(), "3");
  await opponent.fill("Clefairy");
  await opponent.press("Enter");
  await moves.fill("Moonblast");
  await moves.press("Enter");
  assert.match(await foe.innerText(), /unavailable/);
  await gen.selectOption("9");
  assert.match(await foe.innerText(), /Special · 95 BP/);
  assert.match(await modal.locator(".pair").innerText(), /Fairy/);
  await p.setViewportSize({ width: 320, height: 740 });
  assert.ok(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await modal.getByLabel("Close analysis").click();
  await launch.click();
  await modal.waitFor();
  assert.equal(await gen.inputValue(), "9");
  await modal.getByLabel("Close analysis").click();
  await game("red");
  assert.equal(await generation.innerText(), "Gen I");
  assert.ok(await opponent.isHidden());
  assert.equal(await modal.locator(".stat-track").count(), 10);
});

test("A small box can be the opposing team outside Red without moving its members", async (t) => {
  const p = await (await fixture(t)).page();
  await p.locator("#slot").selectOption("0");
  await p.locator("#picker [data-species=Pikachu]").click();
  await p.locator("#slot").selectOption("0");
  await p.locator("#game-version").click();
  await p.locator('#game-results [data-game="gold"]').click();
  await p.locator("#analysis").click();
  await p.getByLabel("Opponent team").selectOption("0");
  assert.equal(await p.locator(".match-cell").count(), 8);
  assert.ok(await p.locator("#scout-fields").isHidden());
  await p.locator(".foe").last().click();
  assert.match(await p.locator(".pair").innerText(), /Pikachu/);
  await p.locator("#close-analysis").click();
  assert.equal(await p.locator("#slot").inputValue(), "0");
});

test("Analysis plans the next fight and follows the party, and the timeline just lists it", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ game: "emerald", guided: true, title: "Emerald" });
    api.command({ action: "add", species: "Shroomish", level: 22 });
  });
  await p.locator("#stop").selectOption("Wattson");
  assert.equal(await p.locator("#stage-info .encounter").count(), 4);
  await p.locator("#analysis").click();
  const verdict = p.locator("#match-analysis .verdict");
  assert.match(await verdict.innerText(), /beats \d of 4/);
  await p.evaluate(() => window.nuzlocke.v1.command({ action: "add", species: "Marshtomp", level: 26 }));
  await verdict.getByText("beats every opponent").waitFor();
  assert.match(await p.locator("#match-analysis .bench button").first().innerText(), /Marshtomp/);
  assert.equal(await p.locator("#stage-info :is(.verdict, .answer)").count(), 0);
  const plan = await p.evaluate(() => window.nuzlocke.v1.analysis({ step: "Wattson" }));
  assert.equal(plan.plan.covered, 4);
  assert.deepEqual(plan.opponents[3].moves.map((m) => m.name), ["Quick Attack", "Thunder Wave", "Shock Wave", "Howl"]);
});

test("Analysis notes stay below the fight when the window is short", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() =>
    window.nuzlocke.v1.create({ game: "radical-red-hardcore", guided: true, title: "Short", starter: "Sprigatito" }),
  );
  await p.locator("#stop").selectOption("Brock");
  await p.locator("#analysis").click();
  await p.locator("#match-analysis .match-cell").first().waitFor();
  for (const [width, height] of [[1280, 720], [1280, 600], [1440, 950], [900, 700], [375, 720]]) {
    await p.setViewportSize({ width, height });
    const overlap = await p.locator("#match-analysis .assumptions").evaluate((note) => {
      // A closed section's contents keep a size, though they aren't shown.
      const shown = [...note.parentElement.querySelectorAll("*")].filter(
        (el) => el !== note && !note.contains(el) && el.getClientRects().length && !el.closest("details:not([open]) > :not(summary)"),
      );
      return Math.max(...shown.map((el) => el.getBoundingClientRect().bottom)) - note.getBoundingClientRect().top;
    });
    assert.ok(overlap <= 1, `${width}x${height}: ${overlap}px`);
  }
});
