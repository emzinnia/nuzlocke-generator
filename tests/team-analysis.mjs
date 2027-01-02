import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium, firefox, webkit } from "playwright";
import { fixture, synced } from "./browser-fixture.mjs";

const engines = process.env.TEST_ANALYSIS_BROWSERS === "all" ? [chromium, firefox, webkit] : [chromium];

for (const engine of engines) test("Find Optimal Strategy is opt-in, works offline, and can revise a turn without replacing local plans in " + engine.name(), async t => {
  const app = await fixture(t, { engine });
  const p = await app.page();
  const errors = [];
  p.on("pageerror", e => errors.push(e.message));
  const lead = await p.evaluate(async () => {
    const api = window.nuzlocke.v1;
    api.create({ game: "black", title: "Strategy test", guided: true });
    const { id } = api.command({ action: "add", species: "Charizard", level: 60, name: "Olympia", details: { move1: "Fire Blast" } });
    await api.keepFightPlans("Lenora", [{ name: "Mine", turns: [{ party: { [id]: { move: "Fire Blast" } } }] }]);
    return id;
  });
  await synced(p);
  const dialog = p.locator("#match-analysis");
  const tab = dialog.getByRole("button", { name: "Find Optimal Strategy" });
  const strategies = dialog.locator(".strategy-view");
  const open = async () => {
    await p.locator("#stop").selectOption("Lenora");
    await p.locator("#analysis").click();
    await dialog.getByRole("button", { name: "Turn by turn" }).waitFor();
  };
  await open();
  assert.equal(await tab.count(), 0);
  await dialog.getByLabel("Close analysis").click();
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.showOptimalStrategy()), false);
  await assert.rejects(p.evaluate(() => window.nuzlocke.v1.showOptimalStrategy(1)), /boolean/);
  for (const action of ["close", "save"]) {
    await p.locator("#menu-button").click();
    await p.locator("#open-settings").click();
    assert.ok(!await p.locator("#show-optimal-strategy").isChecked());
    await p.locator("#show-optimal-strategy").check();
    await p.locator("#settings [value=" + action + "]").click();
    assert.equal(await p.evaluate(() => window.nuzlocke.v1.showOptimalStrategy()), action === "save");
  }
  await p.reload();
  await synced(p);
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.waitForFunction(() => navigator.serviceWorker.controller?.state === "activated");
  // WebKit's simulated offline mode also blocks reads from the active
  // service worker. Stop the isolated server to verify cached assets there.
  if (engine === webkit) await app.stop();
  else await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  const snapshot = await p.evaluate(() => window.nuzlocke.v1.get());
  await open();
  await tab.click();
  assert.ok(await strategies.isVisible());
  assert.equal(await strategies.locator(".strategy-report").count(), 0);
  await strategies.locator(".strategy-bag summary").click();
  await strategies.getByLabel("Potion", { exact: true }).fill("1");
  await strategies.locator(".strategy-bag summary").click();
  const enemy = strategies.getByLabel("Opponent actions");
  if (await enemy.isEnabled()) await enemy.selectOption("power");
  await strategies.evaluate(el => {
    el.querySelector(".strategy-run").click();
    el.querySelector(".strategy-status button").click();
  });
  await strategies.getByText("Search canceled.").waitFor();
  const play = strategies.getByRole("button", { name: "Run simulations" });
  await strategies.getByLabel("Trials per finalist").selectOption("100");
  await play.click();
  await strategies.locator(".strategy-turns li").first().waitFor({ timeout: 15000 });
  const recommendation = await strategies.locator(".strategy-report").innerText();
  await dialog.getByRole("button", { name: "Matchups", exact: true }).click();
  await dialog.getByRole("button", { name: "Your Fire Blast critical hit" }).click();
  await tab.click();
  assert.equal(await strategies.locator(".strategy-report").innerText(), recommendation);
  const apiSearch = await p.evaluate(() => window.nuzlocke.v1.analysis({
    step: "Lenora", strategy: { ai: false, tries: 100, bag: { Potion: 1 } },
  }));
  const main = apiSearch.strategy.strategies[0];
  assert.equal(await strategies.locator(".strategy-stats strong").first().innerText(), main.deathless * 100 + "%");
  assert.deepEqual(main.plan.leads.party, [lead]);
  const read = () => p.evaluate(() => window.nuzlocke.v1.fightPlans("Lenora"));
  const original = await read();
  assert.equal(original.length, 1);
  for (const width of [320, 390, 720, 1240]) {
    await p.setViewportSize({ width, height: 780 });
    assert.ok(await dialog.evaluate(el => [el, el.querySelector(".analysis-content"), el.querySelector(".strategy-view")]
      .every(box => box.scrollWidth <= box.clientWidth + 1)), "strategy should fit at " + width);
  }
  const change = async () => {
    await strategies.getByLabel("What changed on turn 1?").selectOption({ label: "Olympia · Fire Blast misses" });
    await strategies.getByRole("button", { name: "Replan after turn 1" }).click();
    await strategies.getByText("Replanned from turn 2").waitFor({ timeout: 15000 });
    assert.equal(await strategies.locator(".strategy-past").count(), 1);
    assert.match(await strategies.locator(".strategy-past").innerText(), /Miss/);
  };
  await change();
  await strategies.getByText("← Previous plan").click();
  assert.equal(await strategies.locator(".strategy-past").count(), 0);
  await change();
  const save = strategies.getByRole("button", { name: "Open in Turn by turn" });
  await save.click();
  await dialog.getByText("Strategy 1", { exact: true }).waitFor();
  const saved = await read();
  assert.equal(saved.length, 2);
  assert.deepEqual(saved[0], original[0]);
  assert.equal(saved[1].observed, 1);
  assert.equal(saved[1].turns[0].party[lead].result, "miss");
  await tab.click();
  await save.click();
  assert.deepEqual(await read(), saved);
  await tab.click();
  await dialog.locator("#analysis-opponent").selectOption("Clay");
  assert.equal(await strategies.locator(".strategy-report").count(), 0);
  assert.ok(await play.isVisible());
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.get()), snapshot);
  await p.evaluate(() => window.nuzlocke.v1.showOptimalStrategy(false));
  assert.equal(await tab.count(), 0);
  assert.ok(await strategies.isHidden());
  assert.deepEqual(await read(), saved);
  assert.deepEqual(errors, []);
});

test("Find Optimal Strategy distinguishes identical Pokémon and follows Volt Switch into the next turn", async t => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ game: "white", guided: true });
    api.command({ action: "add", species: "Herdier", level: 25, details: { move1: "Growl" } });
    api.showOptimalStrategy(true);
  });
  await synced(p);
  await p.locator("#stop").selectOption("Elesa");
  await p.locator("#analysis").click();
  await p.getByRole("button", { name: "Find Optimal Strategy" }).click();
  const view = p.locator(".strategy-view");
  const enemy = view.getByLabel("Opponent actions");
  if (await enemy.isEnabled()) await enemy.selectOption("power");
  await view.getByLabel("Turn limit").fill("2");
  await view.getByLabel("Trials per finalist").selectOption("100");
  await view.getByRole("button", { name: "Run simulations" }).click();
  const rows = view.locator(".strategy-turns li");
  await rows.nth(1).waitFor();
  const incoming = rows.first().locator('[data-side="opponents"]');
  assert.match(await incoming.innerText(), /Emolga 1[\s\S]*Volt Switch[\s\S]*→ Emolga 2/);
  assert.match(await rows.nth(1).locator('[data-side="opponents"]').innerText(), /Emolga 2/);
  assert.match(await view.getByLabel("What changed on turn 1?").textContent(), /Emolga 1 uses Quick Attack/);
  assert.match(await view.innerText(), /No wins in these trials/);
  await view.getByLabel("What changed on turn 1?").selectOption({ label: "Emolga 1 uses Quick Attack" });
  await view.getByRole("button", { name: "Replan after turn 1" }).click();
  await view.getByText("Replanned from turn 2").waitFor();
  assert.match(await rows.nth(1).locator('[data-side="opponents"]').innerText(), /Emolga 1/);
});

test("Find Optimal Strategy shows the knockout between Volt Switch and the same Emolga returning", async t => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ game: "white", guided: true });
    api.command({ action: "add", species: "Boldore", level: 27, details: { move1: "Rock Blast" } });
    api.showOptimalStrategy(true);
  });
  await synced(p);
  await p.locator("#stop").selectOption("Elesa");
  await p.locator("#analysis").click();
  await p.getByRole("button", { name: "Find Optimal Strategy" }).click();
  const view = p.locator(".strategy-view");
  const enemy = view.getByLabel("Opponent actions");
  if (await enemy.isEnabled()) await enemy.selectOption("power");
  await view.getByLabel("Turn limit").fill("2");
  await view.getByRole("button", { name: "Run simulations" }).click();
  const theirs = view.locator('.strategy-turns [data-side="opponents"]');
  await theirs.nth(1).waitFor();
  assert.match(await theirs.first().innerText(), /Volt Switch[\s\S]*→ Emolga 2[\s\S]*Next up · Emolga 1[\s\S]*Fainted/);
  assert.match(await theirs.nth(1).innerText(), /Emolga 1/);
  assert.match(await view.locator(".strategy-turns li").first().innerText(), /Rock Blast[\s\S]*3 hits/);
  const changes = view.getByLabel("What changed on turn 1?");
  await changes.selectOption({ label: "Boldore · Rock Blast · 2 hits" });
  await view.getByRole("button", { name: "Replan after turn 1" }).click();
  await view.getByText("Replanned from turn 2").waitFor();
  assert.match(await view.locator(".strategy-past").innerText(), /Rock Blast[\s\S]*2 hits/);
  await view.getByText("Open in Turn by turn").click();
  const [saved] = await p.evaluate(() => window.nuzlocke.v1.fightPlans("Elesa"));
  assert.equal(Object.values(saved.turns[0].party)[0].hits, 2);
});

test("Find Optimal Strategy respects no-bag rules and the local plan limit", async t => {
  const p = await (await fixture(t)).page();
  const plans = await p.evaluate(async () => {
    const api = window.nuzlocke.v1;
    api.showOptimalStrategy(true);
    api.create({ game: "black", guided: true, rules: { enabled: ["items"], notes: "" } });
    const { id } = api.command({ action: "add", species: "Lucario", level: 49, details: { move1: "Close Combat" } });
    await api.keepFightPlans("Lenora", Array.from({ length: 8 }, (_, i) => ({
      name: "Keep " + i, turns: [{ party: { [id]: { move: "Close Combat" } } }],
    })));
    return api.fightPlans("Lenora");
  });
  await p.locator("#stop").selectOption("Lenora");
  await p.locator("#analysis").click();
  await p.locator(".strategy-tab").click();
  const view = p.locator(".strategy-view");
  await view.getByText("Your rules prohibit bag items in battle.").waitFor();
  assert.equal(await view.locator(".strategy-inventory input").count(), 0);
  await view.getByRole("button", { name: "Run simulations" }).click();
  await view.getByText("Open in Turn by turn").click({ timeout: 15000 });
  await view.getByText(/already has 8 plans/).waitFor();
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.fightPlans("Lenora")), plans);
});

for (const engine of engines) test("Matchups previews individual critical hits from a row or Field conditions without changing the run in " + engine.name(), async t => {
  const p = await (await fixture(t, { engine })).page();
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ game: "black", guided: true });
    api.command({ action: "add", species: "Herdier", level: 25,
      details: { move1: "Tackle", move2: "Growl", move3: "Rock Blast", move4: "Seismic Toss" } });
  });
  await synced(p);
  await p.locator("#stop").selectOption("Elesa");
  const original = await p.evaluate(() => window.nuzlocke.v1.get());
  await p.locator("#analysis").click();
  const panel = p.locator("#match-analysis");
  const us = panel.locator(".corner").first(), them = panel.locator(".corner").last();
  const toggle = them.getByRole("button", { name: "Their Volt Switch critical hit" });
  const fold = panel.getByRole("button", { name: "Field conditions" });
  const cells = panel.locator(".match-cell");
  const range = side => side.locator(".move-impact strong").allInnerTexts();
  await toggle.waitFor();
  assert.equal(await us.locator(".move-crit:visible").count(), 2, "Growl and Seismic Toss cannot crit");
  assert.equal(await them.locator(".move-crit:visible").count(), 4);
  const before = await range(them), mine = await range(us);
  const all = await cells.allInnerTexts();
  assert.equal(await toggle.getAttribute("aria-pressed"), "false");
  await toggle.press("Space");
  assert.equal(await toggle.getAttribute("aria-pressed"), "true");
  const after = await range(them);
  assert.deepEqual(after.slice(0, 3), before.slice(0, 3));
  assert.ok(parseFloat(after[3]) > parseFloat(before[3]));
  assert.deepEqual(await range(us), mine);
  assert.notEqual(await cells.first().innerText(), all[0]);
  assert.deepEqual((await cells.allInnerTexts()).slice(1), all.slice(1));
  const data = await p.evaluate(async () => window.nuzlocke.v1.analysis({
    step: "Elesa", conditions: { opponents: { 0: { crits: ["Volt Switch"] } } },
  }));
  const { min, hp } = data.matchups[0].take[3].damage;
  assert.ok(Math.abs(parseFloat(after[3]) - min * 100 / hp) < 0.11);
  await cells.nth(1).click();
  assert.equal(await toggle.getAttribute("aria-pressed"), "false", "Elesa's other Emolga stays independent");
  await cells.first().click();
  await fold.click();
  const theirGroup = panel.getByRole("group", { name: "Their critical hits" });
  const theirs = theirGroup.getByRole("button", { name: "Volt Switch" });
  const rock = panel.getByRole("group", { name: "Your critical hits" }).getByRole("button", { name: "Rock Blast" });
  assert.equal(await theirs.getAttribute("aria-pressed"), "true");
  await rock.click();
  assert.equal(await us.getByRole("button", { name: "Your Rock Blast critical hit" }).getAttribute("aria-pressed"), "true");
  assert.ok(parseFloat((await range(us))[1]) > parseFloat(mine[1]));
  await theirs.click();
  assert.deepEqual(await range(them), before);
  const global = panel.getByRole("button", { name: "Critical hits", exact: true });
  await global.click();
  assert.ok(await toggle.isDisabled());
  assert.ok(await theirGroup.isHidden());
  assert.equal((await range(them))[3], after[3]);
  await global.click();
  assert.deepEqual(await range(them), before);
  assert.equal(await rock.getAttribute("aria-pressed"), "true");
  await fold.click();
  await panel.locator(".field-bar .condition").filter({ hasText: "Rock Blast" }).click();
  assert.deepEqual(await range(us), mine);
  await toggle.click();
  const move = them.locator(".move-row input").nth(3);
  for (const name of ["Thunderbolt", "Volt Switch"]) {
    await move.fill(name);
    await move.press("Enter");
    assert.equal(await them.locator(".move-crit").nth(3).getAttribute("aria-pressed"), "false");
  }
  await toggle.click();
  await p.setViewportSize({ width: 320, height: 740 });
  assert.ok(await panel.locator(".corner, .move-row, .field-bar").evaluateAll(rows =>
    rows.every(row => row.scrollWidth <= row.clientWidth + 1)));
  await panel.getByRole("button", { name: "Reset", exact: true }).click();
  assert.deepEqual(await range(them), before);
  assert.equal(await toggle.getAttribute("aria-pressed"), "false");
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.get()), original);
});

const attacks = (corner) => corner.locator(".move-row input").evaluateAll((all) => all.map((i) => i.value).filter(Boolean));

test("eggs reserve party slots but stay out of battle matchups and team swaps until hatching", async t => {
  const p = await (await fixture(t)).page();
  const egg = await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ game: "pearl", guided: true, starter: "Turtwig", partySize: 2 });
    api.command({ action: "add", species: "Riolu", details: { egg: "1" } });
    api.command({ action: "add", species: "Happiny", details: { egg: "1" }, destination: "0" });
    api.command({ action: "add", species: "Bidoof", destination: "0" });
    return api.get().members[1].id;
  });
  const types = p.locator("#team-types-dialog");
  await p.locator("#team-types").click();
  await types.locator("[data-member]").first().waitFor();
  assert.equal(await types.locator("[data-member]").count(), 2);
  assert.match(await types.innerText(), /Eggs keep their party slots/);
  const add = types.getByRole("button", { name: "Bring in Bidoof" });
  assert.ok(await add.isDisabled());
  await types.getByRole("button", { name: "Take out Turtwig" }).click();
  await add.click();
  await types.locator(".primary").click();
  await synced(p);
  assert.deepEqual(await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    return api.get().members.filter(m => m.slot).sort((a,b) => a.slot - b.slot).map(m => [m.species, m.slot]);
  }), [["Bidoof", 1], ["Riolu", 2]]);
  await p.locator("#stop").selectOption("Roark");
  await p.locator("#analysis").click();
  const cells = p.locator("#match-analysis .match-cell");
  await cells.first().waitFor();
  assert.equal(await cells.count(), 3);
  await p.evaluate(member => window.nuzlocke.v1.command({ action: "set", member, field: "egg", value: "" }), egg);
  await cells.nth(5).waitFor();
  assert.equal(await cells.count(), 6);
  assert.match(await cells.last().getAttribute("aria-label"), /Riolu/);
});

test("Johto shows Will’s battle stats and keeps former plans on the right opponents", async t => {
  const p = await (await fixture(t)).page();
  const result = await p.evaluate(async () => {
    const api = window.nuzlocke.v1;
    api.create({ game: "heartgold", title: "Johto", guided: true, starter: "Chikorita" });
    const { id, members: [lead] } = api.get();
    const former = { name: "Slowbro", leads: { opponents: ["2"] }, turns: [{
      party: { [lead.id]: { target: "2", move: "Tackle" } },
      opponents: { 2: { switch: "3" } }, next: { opponents: ["3"] },
    }], forks: [{ turns: [{ opponents: { 3: { move: "Psychic" } } }] }, { turns: [{}] }] };
    localStorage.setItem("fight-plans:" + id, JSON.stringify({ Will: [former] }));
    const [plan] = await api.fightPlans("Will");
    await api.keepFightPlans("Will", [plan]);
    const [again] = await api.fightPlans("Will");
    const { opponents } = await api.analysis({ step: "Will" });
    return [plan.leads.opponents[0], plan.turns[0].party[lead.id].target, plan.turns[0].opponents[3].switch,
      plan.turns[0].next.opponents[0], plan.forks[0].turns[0].opponents[2].move, again.leads.opponents[0],
      opponents[3].species, opponents[0].nature];
  });
  assert.deepEqual(result, ["3", "3", "2", "2", "Psychic", "3", "Slowbro", "Relaxed"]);
  await p.locator("#stop").selectOption("Will");
  await p.locator("#analysis").click();
  const panel = p.locator("#match-analysis");
  await panel.locator(".match-cell").first().click();
  const corner = panel.locator(".corner").last();
  assert.equal(await corner.locator(".stat-reading:visible").last().innerText(), "83");
  await panel.locator(".match-cell").nth(2).click();
  assert.deepEqual(await attacks(corner), ["Reflect", "Hypnosis", "Egg Bomb", "Psychic"]);
});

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
  assert.ok((await attacks(panel.locator(".corner").last())).includes("Bide"));
  assert.match(await panel.innerText(), /estimated from species/);
  assert.equal(await panel.locator(".verdict").count(), 0);
  assert.match(await cells.first().getAttribute("aria-label"), /deals .*% with .* takes .*% from/);
  assert.equal(await panel.locator(".stat-table tr:visible").count(), 12);
  await panel.locator(".fighter img").evaluateAll(imgs => Promise.all(imgs.map(img => img.decode())));
  assert.equal(await panel.locator(".fighter > .sprite").count(), 2);
  await panel.getByRole("button", { name: /Butterfree/ }).first().click();
  assert.match(await panel.locator(".pair").innerText(), /Butterfree/);
  const first = panel.locator(".corner").first();
  const impact = first.locator(".move-impact").first();
  const before = await impact.innerText();
  assert.ok(await panel.locator(".field-panel").isHidden());
  await panel.getByRole("button", { name: "Field conditions" }).click();
  await panel.getByRole("button", { name: "Critical hits" }).click();
  assert.match(await impact.innerText(), /was /);
  await panel.getByRole("button", { name: "Reset" }).click();
  assert.equal(await impact.innerText(), before);
  await panel.locator("summary").click();
  assert.match(await panel.locator("details").innerText(), /4×/);
  const dealt = await cells.first().innerText();
  await other.getByRole("tab", { name: "Battle" }).click();
  await other.locator("#move-input").fill("Surf");
  await other.locator("#move-input").press("Enter");
  await p.waitForFunction((was) => document.querySelector(".match-cell").innerText !== was, dealt);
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
  await panel.locator(".fighter > .sprite").waitFor();
  assert.match(await panel.innerText(), /Empty party/);
  assert.ok((await attacks(panel.locator(".corner").last())).includes("Bide"));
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
  const moves = modal.getByLabel("Their move 1");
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
  assert.equal(await modal.locator(".stat-table tr:visible").count(), 14);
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
  assert.match(await foe.innerText(), /Not in this generation/);
  await gen.selectOption("9");
  await moves.fill("Moonblast");
  await moves.press("Enter");
  assert.match(await foe.innerText(), /Special · 95 BP/);
  assert.match(await modal.locator(".pair").innerText(), /Fairy/);
  // Offline plans follow the battle generation, even when the base game predates the move.
  const count = await p.evaluate(async () => {
    const api = window.nuzlocke.v1;
    const step = "scout:Clefairy";
    await api.keepFightPlans(step, [{ name: "Seven hits", turns: [{ opponents: { 0: { move: "Population Bomb", hits: 7 } } }] }]);
    return (await api.fightPlans(step))[0].turns[0].opponents[0].hits;
  });
  assert.equal(count, 7);
  await p.setViewportSize({ width: 320, height: 740 });
  assert.ok(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await modal.getByLabel("Close analysis").click();
  await launch.click();
  await modal.waitFor();
  assert.equal(await gen.inputValue(), "9");
  await modal.getByRole("button", { name: "Turn by turn" }).click();
  assert.equal(await modal.getByLabel("Turn 1: Their Clefairy’s Population Bomb hits").inputValue(), "7");
  await modal.getByRole("button", { name: "Matchups" }).click();
  await modal.getByLabel("Close analysis").click();
  await game("red");
  assert.equal(await generation.innerText(), "Gen I");
  assert.ok(await opponent.isHidden());
  assert.equal(await modal.locator(".stat-table tr:visible").count(), 12);
});

test("Analysis keeps each setup value and its chevron on one line", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ game: "scarlet", title: "Paldea" });
    api.command({ action: "add", species: "Quaxly", level: 10 });
  });
  await p.locator("#analysis").click();
  const setup = p.locator("#match-analysis .setup");
  const status = setup.first().getByLabel("Status");
  await status.press("Space");
  await p.keyboard.press("ArrowDown");
  await p.keyboard.press("Enter");
  assert.equal(await status.inputValue(), "brn");
  await status.selectOption("tox"); // Badly poisoned, the widest status.
  const fields = setup.locator("select:visible");
  assert.equal(await fields.count(), 6); // Nature, Status and Tera on each side.
  for (const width of [1600, 651, 320]) {
    await p.setViewportSize({ width, height: 800 });
    const broken = await fields.evaluateAll((all) => all.filter((field) => {
      const style = getComputedStyle(field);
      return style.appearance !== "base-select" || !style.display.endsWith("flex") ||
        style.alignItems !== "center" || field.scrollHeight > field.clientHeight || field.scrollWidth > field.clientWidth;
    }).map((field) => field.selectedOptions[0].text));
    assert.deepEqual(broken, [], `Setup controls at ${width}px`);
  }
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

test("Analysis follows the party and leaves the conclusions to the player", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ game: "emerald", guided: true, title: "Emerald" });
    api.command({ action: "add", species: "Shroomish", level: 22 });
  });
  await p.locator("#stop").selectOption("Wattson");
  assert.equal(await p.locator("#stage-info .encounter").count(), 4);
  await p.locator("#analysis").click();
  const allies = p.locator("#match-analysis .ally");
  await allies.first().waitFor();
  assert.equal(await allies.count(), 1);
  await p.evaluate(() => window.nuzlocke.v1.command({ action: "add", species: "Marshtomp", level: 26 }));
  await allies.nth(1).waitFor();
  assert.equal(await p.locator("#match-analysis").getByText(/beats|One-on-one/).count(), 0);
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
        (el) => el !== note && !note.contains(el) && !el.closest(".disclaimer") && el.getClientRects().length && !el.closest("details:not([open]) > :not(summary)"),
      );
      return Math.max(...shown.map((el) => el.getBoundingClientRect().bottom)) - note.getBoundingClientRect().top;
    });
    assert.ok(overlap <= 1, `${width}x${height}: ${overlap}px`);
  }
});

test("Analysis tries items, hazards and stages without changing the run", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ game: "platinum", guided: true, title: "Platinum" });
    api.command({ action: "add", species: "Garchomp", level: 61, details: { move1: "Dragon Claw" } });
  });
  const saved = () => p.evaluate(() => JSON.stringify([window.nuzlocke.v1.get().members, window.nuzlocke.v1.get().journal]));
  await synced(p);
  const before = await saved();
  await p.locator("#stop").selectOption("Cynthia");
  await p.locator("#analysis").click();
  const panel = p.locator("#match-analysis");
  await panel.locator(".foe").nth(2).click();
  const [mine, theirs] = [panel.locator("[data-side=party]"), panel.locator("[data-side=opponents]")];
  const impact = mine.locator(".move-impact").first();
  const strength = async () => parseFloat(await impact.locator("strong").innerText());
  const plain = await strength();
  assert.match(await theirs.locator(".iv-source").innerText(), /IVs from the game/);
  assert.equal(await theirs.getByLabel("HP IV").inputValue(), "30");
  const item = mine.getByLabel("Held item");
  await item.fill("Choice Ba");
  await panel.getByRole("option", { name: "Choice Band" }).click();
  await panel.locator(".fighter .extras img").first().waitFor();
  const banded = await strength();
  assert.ok(banded > plain * 1.4);
  assert.match(await impact.innerText(), /was /);
  await mine.getByRole("button", { name: "Raise Atk" }).click();
  assert.ok((await strength()) > banded * 1.4);
  await panel.getByRole("button", { name: "Field conditions" }).click();
  await panel.getByRole("group", { name: "Their side", exact: true }).getByRole("button", { name: "Stealth Rock" }).click();
  assert.match(await mine.locator(".move-facts").first().innerText(), /after Stealth Rock/);
  // The keyboard stays on the switch it pressed.
  assert.equal(await p.evaluate(() => document.activeElement.textContent), "Stealth Rock");
  await panel.getByRole("button", { name: "Trick Room" }).click();
  assert.match(await panel.locator(".turn-order").innerText(), /Togekiss moves first/);
  // Folded away, what's on still shows and can be taken off.
  await panel.getByRole("button", { name: "Field conditions" }).click();
  const on = panel.locator(".field-bar .condition");
  assert.deepEqual(await on.allInnerTexts().then((all) => all.map((s) => s.replace(/\s+/g, " ").trim())), ["Trick Room", "Stealth Rock their side"]);
  await on.first().click();
  assert.equal(await on.count(), 1);
  await panel.getByRole("button", { name: "Reset" }).click();
  assert.equal(await strength(), plain);
  assert.equal(await item.inputValue(), "");
  assert.equal(await saved(), before);
});

test("Black Analysis shows the trainer's own nature and IVs and Reset restores them", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => window.nuzlocke.v1.create({ game: "black", guided: true, starter: "Oshawott" }));
  await synced(p);
  await p.locator("#stop").selectOption("Lenora");
  await p.locator("#analysis").click();
  const panel = p.locator("#match-analysis");
  const theirs = panel.locator(".corner").last();
  const nature = theirs.getByLabel("Nature");
  const hp = theirs.getByLabel("HP IV");
  await nature.waitFor();
  assert.match(await theirs.locator(".iv-source").innerText(), /IVs and nature from the game/);
  assert.equal(await theirs.locator(".stat-reading").first().innerText(), "52");
  assert.equal(await nature.inputValue(), "Adamant");
  assert.equal(await hp.inputValue(), "6");
  await nature.selectOption("Modest");
  await hp.fill("31");
  await hp.blur();
  await panel.locator(".foe").nth(1).click();
  assert.equal(await nature.inputValue(), "Modest");
  assert.equal(await hp.inputValue(), "12");
  await panel.locator(".foe").first().click();
  assert.equal(await hp.inputValue(), "31");
  await panel.getByRole("button", { name: "Reset" }).click();
  const [herdier] = await p.evaluate(async () => (await window.nuzlocke.v1.analysis({ step: "Lenora" })).opponents);
  assert.equal(await nature.inputValue(), herdier.nature);
  assert.equal(await hp.inputValue(), String(herdier.ivs.HP));
  assert.equal(herdier.assumedIVs, undefined);
  await panel.getByLabel("Analysis opponent").selectOption("N · N’s Castle");
  assert.equal(await nature.inputValue(), "Timid");
  assert.equal(await hp.inputValue(), "30");
});

test("White 2 Analysis shows the correct IVs, nature and level for each Challenge Mode slot", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => window.nuzlocke.v1.create({ game: "white-2", guided: true, starter: "Tepig" }));
  await synced(p);
  await p.locator("#stop").selectOption("Cheren");
  await p.locator("#analysis").click();
  const panel = p.locator("#match-analysis");
  const theirs = panel.locator(".corner").last();
  const hp = theirs.getByLabel("HP IV");
  const source = theirs.locator(".iv-source");
  const opponent = panel.getByLabel("Analysis opponent");
  assert.equal(await hp.inputValue(), "6");
  assert.doesNotMatch(await source.innerText(), /Challenge Mode/);
  const step = "Cheren · Challenge Mode";
  await opponent.selectOption(step);
  const team = await p.evaluate(async (step) => (await window.nuzlocke.v1.analysis({ step })).opponents, step);
  assert.equal(team.length, 3);
  for (const [slot, mon] of team.entries()) {
    await panel.locator(".foe").nth(slot).click();
    assert.equal(await hp.inputValue(), "30");
    assert.equal(await theirs.getByLabel("Nature").inputValue(), mon.nature);
    assert.equal(await theirs.locator(".stat-reading").first().innerText(), mon.stats[0].value);
    assert.ok((await source.innerText()).includes(`Stats use Lv. ${mon.statLevel}`));
  }
  await opponent.selectOption("N · N’s Castle");
  assert.match(await panel.locator(".fighter").last().innerText(), /Reshiram/);
  assert.doesNotMatch(await source.innerText(), /Challenge Mode/);
});

test("the Memory Link starter selects the right White 2 rematch stats in the guide and Analysis", async (t) => {
  const p = await (await fixture(t)).page();
  await p.setViewportSize({ width: 320, height: 760 });
  await p.evaluate(() => window.nuzlocke.v1.create({ game: "white-2", guided: true, starter: "Tepig" }));
  await synced(p);
  const step = "Bianca · Route 1 rematch";
  await p.locator("#stop").selectOption(step);
  const preview = p.locator("#stage-info").getByLabel("Memory Link starter");
  assert.equal(await preview.inputValue(), "Tepig");
  await preview.selectOption("Snivy");
  assert.match(await p.locator("#stage-info").innerText(), /Samurott/);
  await p.locator("#analysis").click();
  const panel = p.locator("#match-analysis");
  const starter = panel.getByLabel("Memory Link starter");
  assert.equal(await starter.inputValue(), "Snivy");
  const hp = panel.locator(".corner").last().getByLabel("HP IV");
  assert.equal(await hp.inputValue(), "30");
  await starter.selectOption("Oshawott");
  assert.equal(await hp.inputValue(), "24");
  const opponent = panel.getByLabel("Analysis opponent");
  await opponent.selectOption("Cheren · Route 5 rematch · Challenge Mode");
  assert.equal(await starter.inputValue(), "Oshawott");
  assert.ok(await panel.locator(".analysis-toolbar").evaluate((el) =>
    [el, ...el.querySelectorAll("select:not([hidden])")].every((s) => s.scrollWidth <= s.clientWidth)));
  await panel.locator(".foe").nth(1).click();
  assert.match(await panel.locator(".fighter").last().innerText(), /Simisear/);
  await opponent.selectOption("Hugh · Aspertia City");
  assert.ok(await panel.getByLabel("Analysis starter").isHidden());
  assert.match(await panel.locator(".fighter").last().innerText(), /Oshawott/);
});

test("Analysis accepts cartridge stats in summary order and restores recorded values and estimates", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ game: "emerald", guided: true, title: "Summary stats" });
    api.command({ action: "add", species: "Swampert", level: 46,
      details: { "HP Stat": "161", move1: "Surf", move2: "Rock Blast" } });
    api.command({ action: "add", species: "Breloom", level: 38 });
  });
  await synced(p);
  const saved = () => p.evaluate(() => window.nuzlocke.v1.get());
  const before = await saved();
  await p.locator("#stop").selectOption("Winona");
  await p.locator("#analysis").click();
  const panel = p.locator("#match-analysis");
  const mine = panel.locator(".corner").first();
  const fields = mine.locator(".stat-reading input:visible");
  const stat = (name) => mine.getByLabel("Your " + name + " stat");
  const hp = stat("HP"), atk = stat("Atk");
  await hp.waitFor();
  assert.deepEqual(await fields.evaluateAll((all) => all.map((el) => el.ariaLabel)),
    ["HP", "Atk", "Def", "SpA", "SpD", "Spe"].map((name) => "Your " + name + " stat"));
  assert.equal(await panel.locator(".corner").last().locator(".stat-reading input").count(), 0);
  assert.equal(await hp.inputValue(), "161");
  const original = await atk.inputValue();
  const [surf, rock] = await mine.locator(".move-impact").allInnerTexts();
  await hp.focus();
  await p.keyboard.type("180");
  await hp.press("Enter");
  assert.ok(await atk.evaluate((el) => document.activeElement === el));
  await p.keyboard.type("210");
  assert.equal(await mine.locator(".health output").innerText(), "180/180");
  assert.equal(await mine.locator(".move-impact").first().innerText(), surf);
  assert.ok(parseFloat(await mine.locator(".move-impact").nth(1).innerText()) > parseFloat(rock) * 1.5);
  assert.equal(await mine.getByLabel("Atk IV").inputValue(), "");
  await stat("Spe").fill("12");
  assert.match(await panel.locator(".turn-order").innerText(), /12/);
  await mine.getByLabel("Raise Atk").click();
  assert.equal(await atk.inputValue(), "210");
  assert.match(await mine.locator(".stat-value b").nth(1).innerText(), /→ 315/);
  for (const width of [1600, 651, 320]) {
    await p.setViewportSize({ width, height: 740 });
    assert.ok(await panel.locator(".analysis-content").evaluate((el) => el.scrollWidth <= el.clientWidth));
    assert.ok(await fields.evaluateAll((all) => all.every(el => el.clientWidth >= 42 && el.scrollWidth <= el.clientWidth)));
  }
  await panel.locator(".ally").nth(1).click();
  assert.notEqual(await atk.inputValue(), "210");
  await panel.locator(".ally").first().click();
  assert.equal(await atk.inputValue(), "210");
  await panel.getByLabel("Analysis opponent").selectOption("Wattson");
  assert.equal(await atk.inputValue(), "210");
  await hp.fill("");
  await hp.blur();
  assert.equal(await hp.inputValue(), "161");
  await atk.fill("1000");
  await atk.blur();
  assert.equal(await atk.inputValue(), "210");
  await mine.getByLabel("Atk IV").fill("31");
  await mine.getByLabel("Atk IV").blur();
  assert.notEqual(await atk.inputValue(), "210");
  assert.equal(await stat("Spe").inputValue(), "12");
  const check = await p.evaluate(async () => {
    const api = window.nuzlocke.v1;
    const member = api.get().members.find((m) => m.species === "Swampert");
    const { party: [mine] } = await api.analysis({ step: "Wattson", party: [member.id],
      conditions: { party: { [member.id]: { details: { "Atk IV": "31", "Spe Stat": "12" } } } } });
    return mine.stats[mine.statNames.indexOf("Atk")];
  });
  assert.deepEqual(check, { value: await atk.inputValue(), estimate: true });
  await panel.getByRole("button", { name: "Reset" }).click();
  assert.equal(await hp.inputValue(), "161");
  assert.equal(await atk.inputValue(), original);
  assert.deepEqual((await saved()).members, before.members);
});

test("Gen I Analysis edits a single Special stat offline", async (t) => {
  const p = await (await fixture(t)).page();
  await synced(p);
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await p.locator("#stop").selectOption("Brock");
  await p.locator("#analysis").click();
  const mine = p.locator("#match-analysis .corner").first();
  const special = mine.getByLabel("Your Spc stat");
  await special.waitFor();
  assert.equal(await mine.locator(".stat-table input:visible").count(), 5);
  const move = mine.getByLabel("Your move 1");
  await move.fill("Surf");
  await move.blur();
  const impact = mine.locator(".move-impact").first();
  const plain = parseFloat(await impact.innerText());
  await special.fill("150");
  await special.press("Enter");
  assert.equal(await special.inputValue(), "150");
  assert.ok(parseFloat(await impact.innerText()) > plain);
  await special.fill("");
  await special.blur();
  assert.equal(parseFloat(await impact.innerText()), plain);
});

test("Analysis gives each variable move its own count on either side without changing the run", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ game: "scarlet", title: "Multi-hit moves" });
    api.command({ action: "add", species: "Maushold", level: 50,
      details: { move1: "Population Bomb", move2: "Rock Blast", move3: "Double Kick", move4: "Triple Axel" } });
  });
  await synced(p);
  const saved = () => p.evaluate(() => window.nuzlocke.v1.get());
  const before = await saved();
  await p.locator("#analysis").click();
  const panel = p.locator("#match-analysis");
  const mine = panel.locator(".corner").first();
  const rock = mine.getByLabel("Your Rock Blast hits");
  await rock.waitFor();
  const options = (control) => control.locator("option").allTextContents();
  assert.deepEqual(await options(rock), ["2 hits", "3 hits", "4 hits", "5 hits"]);
  assert.equal(await mine.locator(".hit-count").count(), 3);
  assert.equal(await mine.getByLabel("Your Population Bomb hits").inputValue(), "10");
  assert.deepEqual(await options(mine.getByLabel("Your Triple Axel hits")), ["1 hit", "2 hits", "3 hits"]);
  assert.match(await mine.locator(".move-facts").nth(2).innerText(), /2 hits/);
  const impact = mine.locator(".move-impact").nth(1);
  const normal = await impact.innerText();
  await rock.press("Space");
  await p.keyboard.press("End");
  await p.keyboard.press("Enter");
  assert.equal(await rock.inputValue(), "5");
  assert.ok(await rock.evaluate((el) => el === document.activeElement));
  assert.ok(parseFloat(await impact.innerText()) > parseFloat(normal) * 1.6);
  assert.match(await impact.innerText(), /was /);
  const edit = async (field, value) => {
    await field.fill(value);
    await field.blur();
  };
  await edit(panel.getByLabel("Their move 1"), "Rock Blast");
  const foe = panel.getByLabel("Their Rock Blast hits");
  await foe.selectOption("2");
  assert.equal(await rock.inputValue(), "5");
  await edit(mine.getByLabel("Held item"), "Loaded Dice");
  assert.deepEqual(await options(rock), ["4 hits", "5 hits"]);
  await edit(mine.getByLabel("Ability"), "Skill Link");
  assert.equal(await rock.count(), 0);
  assert.match(await mine.locator(".move-facts").nth(1).innerText(), /5 hits/);
  assert.equal(await foe.inputValue(), "2");
  await panel.getByRole("button", { name: "Reset" }).click();
  assert.equal(await rock.inputValue(), "3");
  assert.equal(await impact.innerText(), normal);
  for (const width of [1600, 651, 320]) {
    await p.setViewportSize({ width, height: 760 });
    assert.ok(await panel.locator(".analysis-content").evaluate((el) => el.scrollWidth <= el.clientWidth));
    assert.ok(await mine.locator(".hit-count").evaluateAll((all) => all.every((el) =>
      el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight && getComputedStyle(el).alignItems === "center")));
    assert.ok(await mine.getByLabel("Your move 1").evaluate((el) => el.scrollWidth <= el.clientWidth));
  }
  await rock.selectOption("4");
  await edit(mine.getByLabel("Your move 1"), "");
  assert.equal(await rock.inputValue(), "4");
  await edit(mine.getByLabel("Your move 1"), "Bullet Seed");
  assert.equal(await mine.getByLabel("Your Bullet Seed hits").inputValue(), "3");
  await edit(mine.getByLabel("Your move 1"), "Rock Blast");
  assert.equal(await rock.inputValue(), "3");
  assert.deepEqual(await saved(), before);
});

test("Analysis shares hit counts with doubles and keeps a turn override across reloads", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ game: "emerald", guided: true, title: "Emerald" });
    for (const species of ["Swampert", "Golem"])
      api.command({ action: "add", species, level: 42, details: { move1: "Rock Blast", move2: "Surf" } });
  });
  await synced(p);
  const panel = p.locator("#match-analysis");
  const open = async () => {
    await p.locator("#stop").selectOption("Tate and Liza");
    await p.locator("#analysis").click();
  };
  await open();
  const rock = panel.getByLabel("Your Rock Blast hits", { exact: true });
  await rock.selectOption("5");
  const turn = panel.locator(".turn");
  await turn.getByLabel("Swampert’s move").selectOption("Rock Blast");
  await turn.getByLabel("Golem’s move").selectOption("Rock Blast");
  assert.equal(await turn.getByLabel("Swampert’s Rock Blast hits").inputValue(), "5");
  const partner = turn.getByLabel("Golem’s Rock Blast hits");
  const result = turn.locator("li").filter({ has: p.getByLabel("Golem’s Rock Blast hits") }).locator(".turn-result");
  const before = await result.innerText();
  await partner.selectOption("2");
  assert.notEqual(await result.innerText(), before);
  assert.equal(await rock.inputValue(), "5");
  const plan = panel.getByRole("button", { name: "Turn by turn" });
  await plan.click();
  const move = panel.getByLabel("Turn 1: what Swampert does");
  await move.selectOption("m:Rock Blast");
  const count = panel.getByLabel("Turn 1: Swampert’s Rock Blast hits");
  assert.equal(await count.inputValue(), "5");
  await count.focus();
  await count.selectOption("2");
  assert.ok(await count.evaluate((el) => el === document.activeElement));
  assert.match(await panel.locator(".plan-story").innerText(), /uses Rock Blast \(2 hits\)/);
  await panel.getByRole("button", { name: "Matchups" }).click();
  assert.equal(await rock.inputValue(), "5");
  await p.reload();
  await synced(p);
  await open();
  await plan.click();
  assert.equal(await count.inputValue(), "2");
  const apiResult = await p.evaluate(async () => {
    const api = window.nuzlocke.v1;
    const member = api.get().members.find((m) => m.species === "Swampert").id;
    const [kept] = await api.fightPlans("Tate and Liza");
    const { name, ...fight } = kept;
    const data = await api.analysis({ step: "Tate and Liza", conditions: { party: { [member]: { hits: { "Rock Blast": 5 } } } }, fight });
    return [kept.turns[0].party[member].hits, data.party[0].moves[0].hits.count, data.fight.turns[0].steps.find((s) => s.side === "party" && s.mon === 0).hits];
  });
  assert.deepEqual(apiResult, [2, 5, 2]);
  await move.selectOption("m:Surf");
  assert.equal(await count.count(), 0);
  await move.selectOption("m:Rock Blast");
  assert.equal(await count.inputValue(), "3");
});

test("copy reviewed HP once for matchups and turns, then restore manual HP on close", async t => {
  const p = await (await fixture(t)).page();
  const [waiting, snapshot] = await p.evaluate(() => {
    const a = window.nuzlocke.v1, t = a.tracking;
    a.create({ game: "white", guided: true });
    t.startLive({ source: "custom" });
    const frame = { party: [
      { key: "lead", species: "Pignite", level: 17, hp: 59, maxHp: 61, summary: { "HP Stat": "61" }, moves: ["Arm Thrust"] },
      { key: "egg", species: "Scraggy", level: 1, egg: true },
    ] };
    const { pending } = t.push(frame);
    const waiting = t.analysisHP();
    t.apply(pending.id);
    const snapshot = t.analysisHP();
    window.sendHP = hp => t.push({ party: [{ ...frame.party[0], hp }, frame.party[1]] });
    return [waiting, snapshot];
  });
  await synced(p);
  const run = await p.evaluate(() => window.nuzlocke.v1.get());
  const id = run.members.find(m => m.slot === 1).id;
  assert.match(waiting.reason, /Review/);
  assert.deepEqual(snapshot, { conditions: { party: { [id]: { hp: 5900 / 61 } } } });
  const input = { step: "Lenora", fight: { turns: [{}] }, ...snapshot };
  assert.equal(await p.evaluate(async input => (await window.nuzlocke.v1.analysis(input)).fight.turns[0].before.party[0].hp, input), 59);
  const panel = p.locator("#match-analysis");
  const copy = panel.getByRole("button", { name: "Use tracked HP" });
  const hp = panel.locator(".corner .health").first();
  const reading = () => hp.locator("output").textContent();
  await p.locator("#stop").selectOption("Lenora");
  await p.locator("#analysis").click();
  await hp.locator("input").fill("50");
  assert.equal(await reading(), "31/61");
  await copy.click();
  assert.equal(await reading(), "59/61");
  await p.evaluate(() => {
    const t = window.nuzlocke.v1.tracking;
    Object.values(t.analysisHP().conditions.party)[0].hp = 100;
  });
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.tracking.analysisHP()), snapshot);
  // Reopen a skipped review. Ordinary HP changes must resume even if the
  // game is still showing the same party and battle.
  await p.evaluate(async () => {
    const t = window.nuzlocke.v1.tracking;
    t.skip((await t.refresh()).pending.id);
    t.apply((await t.refresh()).pending.id);
  });
  await p.evaluate(() => window.sendHP(7));
  await panel.getByText(/New HP available/).waitFor();
  assert.equal(await reading(), "59/61");
  await panel.getByRole("button", { name: "Turn by turn" }).click();
  await panel.getByText("59/61 HP", { exact: true }).first().waitFor();
  await copy.click();
  await panel.getByText("7/61 HP", { exact: true }).first().waitFor();
  await p.setViewportSize({ width: 360, height: 800 });
  assert.ok(await panel.locator(".analysis-content").evaluate(el => el.scrollWidth === el.clientWidth));
  await panel.getByRole("button", { name: "Matchups" }).click();
  assert.equal(await reading(), "7/61");
  await p.locator("#close-analysis").click();
  await p.locator("#analysis").click();
  await copy.waitFor();
  assert.equal(await reading(), "31/61");
  await copy.click();
  await panel.getByRole("button", { name: "Reset", exact: true }).click();
  assert.equal(await reading(), "61/61");
  await p.evaluate(() => window.nuzlocke.v1.tracking.pause());
  assert.ok(await copy.isDisabled());
  await p.evaluate(() => {
    const t = window.nuzlocke.v1.tracking;
    t.pause(false);
    window.sendHP(0);
  });
  assert.ok(await copy.isDisabled());
  await p.evaluate(() => {
    const t = window.nuzlocke.v1.tracking;
    t.skip(t.state().pending.id);
  });
  assert.ok(await copy.isDisabled());
  await p.evaluate(() => window.nuzlocke.v1.tracking.disconnect());
  assert.ok(await copy.isHidden());
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.get()), run);
});

test("Arm Thrust rolls hits in trials without changing the matchup or a fixed turn", async t => {
  const p = await (await fixture(t)).page();
  const original = await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ game: "white", guided: true });
    api.command({ action: "add", species: "Pignite", level: 17, details: { move1: "Arm Thrust",
      "HP Stat": "61", "Atk Stat": "36", "Def Stat": "25", "Spe Stat": "28" } });
    return api.get().members[0];
  });
  await synced(p);
  const panel = p.locator("#match-analysis");
  const open = async () => {
    await p.locator("#stop").selectOption("Lenora");
    await p.locator("#analysis").click();
    await panel.getByRole("button", { name: "Turn by turn" }).click();
  };
  await open();
  const count = n => panel.getByLabel(`Turn ${n}: Pignite’s Arm Thrust hits`);
  await panel.getByLabel("Turn 1: what Pignite does").selectOption("m:Arm Thrust");
  await count(1).selectOption({ label: "Roll 2–5" });
  await panel.getByLabel("Turn 1: what Their Herdier does").selectOption("m:Leer");
  await panel.getByRole("button", { name: "Add turn 2" }).click();
  await panel.getByLabel("Turn 2: what Pignite does").selectOption("m:Arm Thrust");
  await count(2).selectOption("5");
  await p.reload();
  await synced(p);
  await open();
  assert.equal(await count(1).inputValue(), "roll");
  assert.equal(await count(2).inputValue(), "5");
  const story = panel.locator(".plan-turn:not(.plan-leads) .plan-story");
  assert.match(await story.first().innerText(), /Arm Thrust \(3 hits\)[\s\S]*rolls 2–5 hits in each trial/);
  assert.match(await story.last().innerText(), /Arm Thrust \(5 hits\)/);
  const check = await p.evaluate(async id => {
    const api = window.nuzlocke.v1;
    const [{ name, ...fight }] = await api.fightPlans("Lenora");
    const odds = async turns => (await api.analysis({ step: "Lenora", fight: { ...fight, turns, tries: 500 } })).fight.odds;
    const rolled = await odds(fight.turns);
    const fixed = structuredClone(fight.turns);
    fixed[0].party[id].hits = 3;
    return [rolled, await odds(fixed), await odds(fight.turns), api.get().members[0]];
  }, original.id);
  assert.notEqual(check[0].opponents[0], check[1].opponents[0]);
  assert.deepEqual(check[0], check[2]);
  assert.deepEqual(check[3], original);
  const outcome = panel.getByLabel("Turn 1: how Pignite’s move goes");
  await outcome.selectOption({ label: "All hits critical" });
  assert.match(await story.first().innerText(), /52 → 0 HP/);
  assert.match(await story.first().innerText(), /103\.8–138\.4%/);
  await outcome.selectOption("");
  await p.setViewportSize({ width: 390, height: 844 });
  assert.ok(await panel.locator(".analysis-content").evaluate(el => el.scrollWidth === el.clientWidth));
  await panel.getByRole("button", { name: "Matchups" }).click();
  const regular = panel.getByLabel("Your Arm Thrust hits", { exact: true });
  assert.equal(await regular.inputValue(), "3");
  assert.equal(await regular.locator('option[value="roll"]').count(), 0);
});

test("Double battles start as doubles, and any fight can be one", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ game: "emerald", guided: true, title: "Emerald" });
    api.command({ action: "add", species: "Swampert", level: 42, details: { move1: "Surf" } });
  });
  await p.locator("#stop").selectOption("Tate and Liza");
  await p.locator("#analysis").click();
  const panel = p.locator("#match-analysis");
  const double = panel.getByRole("button", { name: "Double battle" });
  const hit = async () => parseFloat(await panel.locator(".move-impact strong").first().innerText());
  assert.equal(await double.getAttribute("aria-pressed"), "true");
  await panel.getByRole("button", { name: "Field conditions" }).click();
  assert.ok(await panel.locator(".reset").isDisabled());
  const spread = await hit();
  assert.equal(await panel.locator(".was").count(), 0);
  await double.click();
  assert.ok((await hit()) > spread * 1.8);
  await panel.getByLabel("Analysis opponent").selectOption("Winona");
  assert.equal(await double.getAttribute("aria-pressed"), "false");
});

test("A double battle shows two on each side and what their turn adds up to", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ game: "emerald", guided: true, title: "Emerald" });
    for (const [species, move1] of [["Swampert", "Surf"], ["Manectric", "Bite"], ["Crobat", "Bite"]])
      api.command({ action: "add", species, level: 42, details: { move1 } });
  });
  await p.locator("#stop").selectOption("Winona");
  await p.locator("#analysis").click();
  const panel = p.locator("#match-analysis");
  const turn = panel.locator(".turn");
  await panel.locator(".ally").first().waitFor();
  assert.ok(await turn.isHidden());
  await panel.getByLabel("Analysis opponent").selectOption("Tate and Liza");
  assert.equal(await turn.locator("li").count(), 4);
  assert.equal(await panel.locator(".partner").count(), 2);
  const claydol = turn.locator(".turn-totals [role=group]").last().locator(".toll").first();
  const taken = async () => parseFloat((await claydol.locator("small").innerText()).replace("Takes ", ""));
  const both = await taken();
  // Aim the second attacker elsewhere, and the first target takes less.
  const aim = turn.getByRole("button", { name: "Manectric targets Xatu" });
  await aim.click();
  assert.ok((await taken()) < both);
  assert.ok(await turn.getByRole("button", { name: "Manectric targets Xatu" }).evaluate((el) => el === document.activeElement));
  await turn.getByLabel("Swampert’s move").selectOption("");
  assert.equal(await claydol.locator("small").innerText(), "Takes no damage");
  // Looking at a partner keeps both out. Picking someone else swaps out the one in view.
  await panel.getByRole("button", { name: "Look at Manectric" }).click();
  assert.match(await panel.locator(".fighter").first().innerText(), /Manectric/);
  assert.equal(await claydol.locator("small").innerText(), "Takes no damage");
  await panel.locator(".ally").nth(2).click();
  assert.equal(await turn.getByLabel("Crobat’s move").count(), 1);
  assert.equal(await turn.getByLabel("Manectric’s move").count(), 0);
  await panel.getByRole("button", { name: "Reset" }).click();
  assert.equal(await turn.getByLabel("Swampert’s move").inputValue(), "Surf");
  await p.setViewportSize({ width: 320, height: 740 });
  assert.ok(await panel.locator(".analysis-content").evaluate((el) => el.scrollWidth <= el.clientWidth));
});

test("Setup moves raise stages from the move list, and the disclaimer links to a report", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ game: "platinum", guided: true, title: "Platinum" });
    api.command({ action: "add", species: "Lucario", name: "Secret", level: 60, details: { move1: "Swords Dance", move2: "Brick Break", move3: "Close Combat" } });
  });
  await p.locator("#stop").selectOption("Cynthia");
  await p.locator("#analysis").click();
  const panel = p.locator("#match-analysis");
  await panel.locator(".foe").nth(4).click();
  const mine = panel.locator("[data-side=party]").first();
  const brick = mine.locator(".move-impact strong").nth(0);
  const damage = async () => parseFloat(await brick.innerText());
  const plain = await damage();
  const dance = mine.getByRole("button", { name: "Use Swords Dance: +2 Atk" });
  await dance.click();
  assert.ok(Math.abs((await damage()) / plain - 2) < 0.1);
  assert.match(await mine.locator(".stages").innerText(), /Atk\s*\+2/);
  // A second use keeps the keyboard in place and goes to +4.
  await p.keyboard.press("Enter");
  assert.ok(Math.abs((await damage()) / plain - 3) < 0.1);
  await dance.click();
  assert.ok(await dance.isDisabled());
  await mine.getByRole("button", { name: "Lower Atk" }).click();
  assert.match(await mine.locator(".stages").innerText(), /Atk\s*\+5/);
  await mine.getByRole("button", { name: /Use Close Combat/ }).click();
  assert.match(await mine.locator(".stages").innerText(), /Def\s*−1[\s\S]*SpD\s*−1/);
  const link = panel.getByRole("link", { name: "Submit a bug report" });
  assert.match(await panel.locator(".disclaimer").innerText(), /doesn’t guarantee calculator accuracy/);
  const url = new URL(await link.getAttribute("href"));
  assert.equal(url.host + url.pathname, "github.com/emzinnia/nuzlocke-generator/issues/new");
  const body = url.searchParams.get("body");
  assert.match(body, /Cynthia[\s\S]*Lucario Lv\. 60/);
  assert.doesNotMatch(body, /Secret/);
});

test("Visual leads show both teams, swap doubles partners and stay with the plan", async (t) => {
  const p = await (await fixture(t)).page();
  const ids = await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ game: "platinum", guided: true, title: "Platinum", partySize: 8 });
    for (const [species, name] of [["Empoleon", "Wave"], ["Luxray", "Flash"], ["Staraptor", "Gale"], ["Rapidash"], ["Lucario"], ["Starmie"], ["Crobat"], ["Leafeon"]])
      api.command({ action: "add", species, name, level: 60, details: { move1: "Tackle" } });
    return api.get().members.map((m) => m.id);
  });
  await synced(p);
  const panel = p.locator("#match-analysis");
  const open = async () => {
    await p.locator("#stop").selectOption("Cynthia");
    await p.locator("#analysis").click();
    await panel.getByRole("button", { name: "Turn by turn" }).click();
  };
  await open();
  const group = (name) => panel.getByRole("radiogroup", { name, exact: true });
  const selected = (name) => group(name).getByRole("radio", { checked: true }).inputValue();
  for (const [label, count] of [["Your lead", 8], ["Their lead", 6]]) {
    const lineup = group(label);
    assert.equal(await lineup.getByRole("radio").count(), count);
    assert.equal(await lineup.locator("img:visible").count(), count);
    await lineup.locator("img").evaluateAll((images) => Promise.all(images.map((i) => i.decode())));
  }
  assert.ok(await group("Your lead").getByRole("radio", { name: "Wave · Empoleon · Lv. 60" }).isChecked());
  await group("Your lead").getByRole("radio", { name: /Flash · Luxray/ }).click();
  await p.keyboard.press("ArrowRight");
  assert.equal(await selected("Your lead"), ids[2]);
  assert.ok(await group("Your lead").getByRole("radio", { checked: true }).evaluate((el) => el === document.activeElement));
  assert.match(await group("Your lead").innerText(), /Gale · Staraptor · Lv\. 60[\s\S]*Flying/);
  await group("Their lead").getByRole("radio", { name: /Milotic/ }).click();
  const actors = panel.locator(".plan-actor .plan-who strong");
  assert.deepEqual(await actors.allTextContents(), ["Gale", "Milotic"]);
  await panel.getByRole("button", { name: "Field conditions" }).click();
  await panel.getByRole("button", { name: "Double battle" }).click();
  await p.setViewportSize({ width: 320, height: 740 });
  const row = group("Your lead 1").getByRole("radio");
  assert.ok((await row.nth(6).boundingBox()).y > (await row.first().boundingBox()).y);
  await group("Your lead 2").getByRole("radio", { name: /Gale/ }).click();
  assert.equal(await selected("Your lead 1"), ids[0]);
  assert.equal(await selected("Your lead 2"), ids[2]);
  assert.deepEqual(await actors.allTextContents(), ["Wave", "Gale", "Milotic", "Spiritomb"]);
  assert.ok(await panel.locator(".analysis-content").evaluate((el) => el.scrollWidth <= el.clientWidth));
  const [plan] = await p.evaluate(() => window.nuzlocke.v1.fightPlans("Cynthia"));
  assert.deepEqual(plan.leads, { party: [ids[0], ids[2]], opponents: ["4"] });
  await p.reload();
  await synced(p);
  await open();
  assert.equal(await selected("Their lead"), "4");
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.get().members.map((m) => m.id)), ids);
});

test("Turns align through stat changes and can fold to the live results without changing the plan", async (t) => {
  const p = await (await fixture(t)).page();
  await p.setViewportSize({ width: 1600, height: 900 });
  await p.evaluate(() => window.nuzlocke.v1.create({ game: "black", title: "Nuvema", guided: true, starter: "Snivy" }));
  await synced(p);
  await p.locator("#stop").selectOption("Bianca · Nuvema Town");
  await p.locator("#analysis").click();
  const panel = p.locator("#match-analysis");
  await panel.getByRole("button", { name: "Turn by turn" }).click();
  const turns = panel.locator(".plan-turn:not(.plan-leads)");
  const second = turns.nth(1);
  const story = panel.getByRole("list", { name: "What happens in turn 2" });
  const toggle = second.getByRole("button", { name: "Turn 2", exact: true });
  for (const n of [1, 2]) {
    await panel.getByLabel(`Turn ${n}: what Their Oshawott does`).selectOption("m:Tail Whip");
    await panel.getByRole("button", { name: `Add turn ${n + 1}` }).click();
  }
  assert.deepEqual(await turns.locator(".plan-who .plan-pills:visible").allTextContents(), ["−1 Def", "−2 Def"]);
  assert.deepEqual(await story.locator(".plan-action").allTextContents(), ["Snivy uses Tackle", "Their Oshawott uses Tail Whip"]);
  assert.equal(await story.locator(".plan-loss").innerText(), "−5 HP");
  assert.match(await story.innerText(), /15 → 10 HP[\s\S]*Snivy gets −1 Def/);
  for (const width of [1600, 1280, 935, 390, 320]) {
    await p.setViewportSize({ width, height: 900 });
    assert.ok(await panel.locator(".analysis-content").evaluate((el) => el.scrollWidth <= el.clientWidth));
    const [ours, theirs] = await second.locator(".plan-controls").evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));
    if (width >= 935) assert.equal(ours, theirs);
    else assert.ok(ours < theirs);
    assert.ok((await second.boundingBox()).height < (width >= 1280 ? 170 : 320));
  }
  const saved = () => p.evaluate(() => window.nuzlocke.v1.fightPlans("Bianca · Nuvema Town"));
  const plan = await saved();
  await toggle.press("Enter");
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  assert.ok(await second.locator(".plan-actors").isHidden());
  assert.ok(await story.isVisible());
  assert.deepEqual(await saved(), plan);
  await panel.getByLabel("Turn 1: how Snivy’s move goes").selectOption("miss");
  assert.match(await story.innerText(), /20 → 15 HP/);
  assert.ok(await second.locator(".plan-actors").isHidden());
  await toggle.press("Space");
  assert.equal(await toggle.getAttribute("aria-expanded"), "true");
  assert.equal(await second.getByLabel("Turn 2: what Their Oshawott does").inputValue(), "m:Tail Whip");
  await toggle.click();
  await panel.getByRole("button", { name: "Add turn 4" }).click();
  assert.ok(await second.locator(".plan-actors").isHidden());
  await panel.getByRole("button", { name: "Fork turn 2" }).click();
  assert.equal(await toggle.getAttribute("aria-expanded"), "true");
  assert.ok(await second.locator(".plan-actors").isVisible());
});

// A grid inside a stacked turn used to let the menu cover the boosts in WebKit.
for (const engine of engines) test("Long names and five stat boosts clear the turn menus in " + engine.name(), async (t) => {
  const p = await (await fixture(t, { engine })).page();
  await p.evaluate(async () => {
    const api = window.nuzlocke.v1;
    api.create({ game: "platinum", guided: true, title: "Platinum" });
    const { id } = api.command({ action: "add", species: "Togekiss", name: "BigSkyWithAVeryLongName", level: 54, details: { move1: "Ancient Power" } });
    await api.keepFightPlans("Cynthia", [{ name: "Boosts", turns: [
      { party: { [id]: { move: "Ancient Power", result: "works" } }, opponents: { 0: { move: null } } },
      {},
    ] }]);
  });
  await synced(p);
  await p.locator("#stop").selectOption("Cynthia");
  await p.locator("#analysis").click();
  const panel = p.locator("#match-analysis");
  await panel.getByRole("button", { name: "Turn by turn" }).click();
  const actor = panel.locator(".plan-actor").filter({ has: p.locator(".plan-up") });
  const marks = actor.locator(".plan-up");
  assert.equal(await marks.count(), 5);
  for (const width of [1280, 935, 525, 490, 390, 320]) {
    await p.setViewportSize({ width, height: 840 });
    assert.ok(await panel.locator(".analysis-content").evaluate((el) => el.scrollWidth <= el.clientWidth));
    const last = await marks.last().boundingBox();
    assert.equal((await marks.first().boundingBox()).y, last.y);
    assert.ok(last.y + last.height <= (await actor.locator(".plan-controls").boundingBox()).y);
  }
});

test("Turn menus separate moves, switches and items and keep the selected action readable", async (t) => {
  const p = await (await fixture(t)).page();
  const backup = await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ game: "black", guided: true, title: "Opelucid" });
    api.command({ action: "add", species: "Simisear", name: "Blaze", level: 43, details: { move1: "Flame Burst", move2: "Yawn" } });
    api.command({ action: "add", species: "Swoobat", name: "Echo", level: 43 });
    api.command({ action: "add", species: "Krookodile", name: "Sand", level: 43 });
    return api.get().members[1].id;
  });
  await p.locator("#stop").selectOption("Drayden");
  await p.locator("#analysis").click();
  const panel = p.locator("#match-analysis");
  await panel.getByRole("button", { name: "Turn by turn" }).click();
  const menu = panel.getByLabel("Turn 1: what Blaze does");
  await menu.click();
  const heads = menu.locator("optgroup legend");
  assert.deepEqual(await heads.allTextContents(), ["Moves", "Switch to", "Use an item"]);
  assert.ok(await heads.first().isVisible());
  assert.equal(await heads.first().evaluate((el) => getComputedStyle(el).position), "sticky");
  const move = menu.locator('option[value="m:Flame Burst"]');
  assert.equal(await move.locator(".type-tag").innerText(), "Fire");
  assert.match(await move.locator("small").innerText(), /%/);
  const swap = menu.locator('option[value="s:' + backup + '"]');
  assert.equal(await swap.locator("img:visible").count(), 1);
  assert.match(await swap.textContent(), /Echo · Swoobat · Lv\. 43/);
  const potion = menu.locator('option[value="i:Super Potion"]');
  await potion.scrollIntoViewIfNeeded();
  assert.match(await potion.innerText(), /\+50 HP/);
  await p.keyboard.press("Escape");
  await menu.selectOption("s:" + backup);
  const switched = await panel.locator(".plan-story").innerText();
  assert.match(switched, /Blaze goes back[\s\S]*Echo comes in/);
  assert.doesNotMatch(switched, /switches out/);
  await menu.selectOption("i:Super Potion");
  assert.match(await panel.locator(".plan-story").innerText(), /Super Potion/);
  await menu.selectOption("m:Flame Burst");
  assert.match(await menu.locator("selectedcontent").innerText(), /Flame Burst .*%/);
  await panel.getByRole("button", { name: "Field conditions" }).click();
  await panel.getByRole("button", { name: "Double battle" }).click();
  await menu.selectOption("");
  for (const width of [1270, 935, 320]) {
    await p.setViewportSize({ width, height: 780 });
    assert.ok(await menu.evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight));
  }
});

test("Dragon Tail can drag back the Pokémon that just switched out, or follow a planned choice", async (t) => {
  const p = await (await fixture(t)).page();
  const [madison, lincoln, jefferson] = await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ game: "black", guided: true, title: "Opelucid" });
    for (const [species, name] of [["Simisear", "Madison"], ["Krookodile", "Lincoln"], ["Swoobat", "Jefferson"]])
      api.command({ action: "add", species, name, level: 43, details: { move1: "Flame Burst" } });
    return api.get().members.map((m) => m.id);
  });
  await synced(p);
  const panel = p.locator("#match-analysis");
  const open = async () => {
    await p.locator("#stop").selectOption("Drayden");
    await p.locator("#analysis").click();
    await panel.getByRole("button", { name: "Turn by turn" }).click();
  };
  await open();
  await panel.getByRole("radiogroup", { name: "Their lead" }).getByRole("radio", { name: /Druddigon/ }).click();
  const action = panel.getByLabel("Turn 1: what Madison does");
  await action.selectOption("s:" + jefferson);
  const incoming = panel.getByLabel("Turn 1: who Dragon Tail brings in");
  const story = panel.getByRole("list", { name: "What happens in turn 1" });
  assert.equal(await incoming.inputValue(), "");
  assert.deepEqual(await incoming.locator("option").evaluateAll((options) => options.map((o) => o.value)), ["", madison, lincoln]);
  assert.match(await story.innerText(), /Jefferson comes in[\s\S]*Madison is dragged out[\s\S]*Preview · 1 in 2/);
  await panel.getByRole("button", { name: "Add turn 2" }).click();
  await incoming.focus();
  await incoming.selectOption(lincoln);
  assert.ok(await incoming.evaluate((el) => el === document.activeElement));
  assert.match(await story.innerText(), /Lincoln is dragged out/);
  assert.equal(await story.locator(".plan-sample").count(), 0);
  assert.ok(await panel.getByLabel("Turn 2: what Lincoln does").isVisible());
  const kept = () => p.evaluate(async () => {
    const api = window.nuzlocke.v1;
    const [{ name, ...fight }] = await api.fightPlans("Drayden");
    const result = await api.analysis({ step: "Drayden", fight });
    return [fight.turns[0].opponents?.[1]?.to ?? null, result.fight.turns[0].steps[1].forcedSwitch];
  });
  assert.deepEqual(await kept(), [lincoln, { side: "party", eligible: [0, 1], incoming: 1, mode: "chosen" }]);
  await p.reload();
  await synced(p);
  await open();
  assert.equal(await incoming.inputValue(), lincoln);
  const result = panel.getByLabel("Turn 1: how Their Druddigon’s move goes");
  await result.selectOption("miss");
  assert.equal(await incoming.count(), 0);
  assert.doesNotMatch(await story.innerText(), /dragged out/);
  await result.selectOption("");
  await action.selectOption("s:" + lincoln);
  assert.equal(await incoming.inputValue(), "");
  assert.equal(await incoming.locator('option[value="' + lincoln + '"]').count(), 0);
  await panel.getByRole("button", { name: "Clear unavailable choice" }).click();
  await action.selectOption("s:" + jefferson);
  await incoming.selectOption(madison);
  await incoming.selectOption("");
  assert.deepEqual(await kept(), [null, { side: "party", eligible: [0, 1], incoming: 0, mode: "random" }]);
  assert.ok(await panel.getByLabel("Turn 2: what Madison does").isVisible());
});

test("Emerald's turn picker and offline analysis agree on which move effects can happen", async (t) => {
  const p = await (await fixture(t)).page();
  const id = await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ game: "emerald", guided: true, title: "Emerald" });
    return api.command({ action: "add", species: "Gloom", level: 22, details: { move1: "Acid", move2: "Waterfall", move3: "Poison Fang" } }).id;
  });
  await synced(p);
  await p.evaluate((id) => window.nuzlocke.v1.keepFightPlans("Norman", [{
    name: "Older plan", turns: [{ party: { [id]: { move: "Waterfall", result: ["high", "works"] } } }],
  }]), id);
  await p.locator("#stop").selectOption("Norman");
  await p.locator("#analysis").click();
  const panel = p.locator("#match-analysis");
  await panel.getByRole("button", { name: "Turn by turn" }).click();
  await panel.getByLabel("Turn 1: what Their Spinda does").selectOption("none");
  const move = panel.getByLabel("Turn 1: what Gloom does");
  const main = panel.getByLabel("Turn 1: how Gloom’s move goes");
  const add = panel.getByLabel("Turn 1: add an outcome for Gloom");
  await panel.getByRole("button", { name: /remove Effect unavailable from Gloom/ }).click();
  assert.equal(await move.inputValue(), "m:Waterfall");
  assert.equal(await main.locator('option[value="works"]').count(), 0);
  await main.selectOption("crit");
  assert.equal(await add.locator('option[value="works"]').count(), 0);
  await move.selectOption("m:Poison Fang");
  assert.equal(await main.locator('option[value="works"]').textContent(), "Badly poisoned (30%)");
  await move.selectOption("m:Acid");
  await main.selectOption("high");
  await add.selectOption("crit");
  assert.equal(await add.locator('option[value="works"]').textContent(), "−1 Def to foe (10%)");
  await add.selectOption("works");
  assert.match(await panel.locator(".plan-story").first().innerText(), /critical[\s\S]*Spinda gets −1 Def/);
  await p.context().setOffline(true);
  const report = await p.evaluate(async (id) => {
    const api = window.nuzlocke.v1;
    const plan = (await api.fightPlans("Norman"))[0];
    const { fight } = await api.analysis({ step: "Norman", fight: { turns: plan.turns } });
    const { steps, after } = fight.turns[0];
    return [plan.turns[0].party[id].result, steps.find((s) => s.side === "party").extra, after.opponents[0].boosts];
  }, id);
  assert.deepEqual(report, [["high", "crit", "works"], { text: "−1 Def to foe", chance: 10 }, { Def: -1 }]);
});

test("Tri Attack's three outcomes are alternatives in the picker and saved plans", async (t) => {
  const p = await (await fixture(t)).page();
  const id = await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ game: "emerald", guided: true, title: "Status" });
    return api.command({ action: "add", species: "Porygon", level: 17, details: { move1: "Tri Attack" } }).id;
  });
  await synced(p);
  const panel = p.locator("#match-analysis");
  const open = async () => {
    await p.locator("#stop").selectOption("Norman");
    await p.locator("#analysis").click();
    await panel.getByRole("button", { name: "Turn by turn" }).click();
  };
  await open();
  await panel.getByLabel("Turn 1: what Their Spinda does").selectOption("none");
  await panel.getByLabel("Turn 1: what Porygon does").selectOption("m:Tri Attack");
  const main = panel.getByLabel("Turn 1: how Porygon’s move goes");
  const add = panel.getByLabel("Turn 1: add an outcome for Porygon");
  await main.selectOption("crit");
  await add.selectOption("high");
  assert.deepEqual(await add.locator("option:not([hidden])").allTextContents(), ["Paralyzed (6.7%)", "Frozen (6.7%)", "Burned (6.7%)"]);
  await add.selectOption("brn");
  assert.equal(await add.count(), 0);
  assert.match(await panel.locator(".plan-story").first().innerText(), /Spinda is burned/);
  await p.reload();
  await synced(p);
  await open();
  await p.setViewportSize({ width: 320, height: 740 });
  assert.ok(await panel.locator(".analysis-content").evaluate((e) => e.scrollWidth <= e.clientWidth));
  await panel.getByRole("button", { name: /remove Burned .* from Porygon/ }).click();
  await add.selectOption("par");
  assert.match(await panel.locator(".plan-story").first().innerText(), /Spinda is paralyzed/);
  const saved = await p.evaluate(async (id) => (await window.nuzlocke.v1.fightPlans("Norman"))[0].turns[0].party[id].result, id);
  assert.deepEqual(saved, ["high", "crit", "par"]);
  await panel.getByRole("button", { name: /remove Paralyzed .* from Porygon/ }).click();
  await add.selectOption("frz");
  await panel.getByRole("button", { name: "Matchups" }).click();
  await panel.getByRole("button", { name: "Field conditions" }).click();
  await panel.getByRole("button", { name: "Sun", exact: true }).click();
  await panel.getByRole("button", { name: "Turn by turn" }).click();
  assert.doesNotMatch(await panel.locator(".plan-story").first().innerText(), /Spinda is frozen/);
  await panel.getByRole("button", { name: /remove Frozen \(unavailable\) from Porygon/ }).click();
  assert.deepEqual(await add.locator("option:not([hidden])").allTextContents(), ["Paralyzed (6.7%)", "Burned (6.7%)"]);
});

test("Turn by turn explains Watchog’s boosted Retaliate and agrees with the browser API", async t => {
  const p = await (await fixture(t)).page();
  const ranges = await p.evaluate(async () => {
    const api = window.nuzlocke.v1;
    api.create({ game: "white", guided: true });
    api.command({ action: "add", species: "Herdier", level: 18, details: { "HP Stat": "55", "Def Stat": "29", move1: "Tackle" } });
    const id = api.get().members[0].id;
    const first = { party: { [id]: { move: "Tackle" } }, opponents: { 0: { move: null } } };
    const reply = { party: { [id]: { move: null } }, opponents: { 1: { move: "Retaliate" } } };
    const { fight } = await api.analysis({ step: "Lenora", conditions: { opponents: { 0: { hp: 1 } } },
      fight: { turns: [first, reply, reply] } });
    return fight.turns.slice(1).map(t => {
      const { min, max } = t.steps.find(s => s.name === "Retaliate").strikes[0];
      return [min, max];
    });
  });
  assert.deepEqual(ranges, [[45, 54], [24, 28]]);
  await synced(p);
  await p.locator("#stop").selectOption("Lenora");
  await p.locator("#analysis").click();
  const panel = p.locator("#match-analysis");
  await panel.locator(".corner").last().locator(".health input").press("Home");
  await panel.getByRole("button", { name: "Turn by turn" }).click();
  await panel.getByLabel("Turn 1: what Their Herdier does").selectOption("none");
  await panel.getByRole("button", { name: "Add turn 2" }).click();
  const move = panel.getByLabel("Turn 2: what Their Watchog does");
  assert.match(await move.locator('option[value="m:Retaliate"]').textContent(), /81\.8–98\.1%/);
  await move.selectOption("m:Retaliate");
  const story = panel.locator(".plan-turn:not(.plan-leads) .plan-story").nth(1);
  assert.match(await story.innerText(), /double power because a teammate fainted last turn/);
  assert.match(await story.innerText(), /55 → 6 HP/);
  await panel.getByRole("button", { name: "Add turn 3" }).click();
  const next = panel.getByLabel("Turn 3: what Their Watchog does");
  assert.match(await next.locator('option[value="m:Retaliate"]').textContent(), /43\.6–50\.9%/);
});

test("Growth follows Sun in both the Matchups controls and a planned turn", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ game: "black", guided: true, title: "Unova" });
    api.command({ action: "add", species: "Servine", level: 21, details: { move1: "Growth" } });
  });
  await synced(p);
  await p.locator("#stop").selectOption("Lenora");
  await p.locator("#analysis").click();
  const panel = p.locator("#match-analysis");
  const mine = panel.locator("[data-side=party]").first();
  const button = (n) => mine.getByRole("button", { name: `Use Growth: +${n} Atk +${n} SpA` });
  await button(1).waitFor();
  await panel.getByRole("button", { name: "Field conditions" }).click();
  await panel.getByRole("button", { name: "Sun", exact: true }).click();
  await button(2).waitFor();
  await panel.getByRole("button", { name: "Turn by turn" }).click();
  await panel.getByLabel("Turn 1: what Their Herdier does").selectOption("none");
  await panel.getByLabel("Turn 1: what Servine does").selectOption("m:Growth");
  assert.match(await panel.locator(".plan-turn:not(.plan-leads) .plan-story").first().innerText(), /Servine gets \+2 Atk, \+2 SpA/);
});

test("Turn outcomes combine a roll, critical hit and Defense drop, survive reload and fork independently", async (t) => {
  const p = await (await fixture(t)).page();
  const id = await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ game: "platinum", guided: true, title: "Platinum" });
    return api.command({ action: "add", species: "Garchomp", level: 52, details: { move1: "Crunch", move2: "Dragon Claw", move3: "Ancient Power" } }).id;
  });
  await synced(p);
  const panel = p.locator("#match-analysis");
  const open = async () => {
    await p.locator("#stop").selectOption("Cynthia");
    await p.locator("#analysis").click();
    await panel.getByRole("button", { name: "Turn by turn" }).click();
  };
  await open();
  const move = panel.getByLabel("Turn 1: what Garchomp does");
  await move.selectOption("m:Crunch");
  await panel.getByLabel("Turn 1: what Their Spiritomb does").selectOption("none");
  const main = panel.getByLabel("Turn 1: how Garchomp’s move goes");
  const add = panel.getByLabel("Turn 1: add an outcome for Garchomp");
  const saved = () => p.evaluate(async (id) => (await window.nuzlocke.v1.fightPlans("Cynthia"))[0].turns[0].party[id].result, id);
  const available = () => add.evaluate((select) => [...select.options].filter((o) => !o.hidden).map((o) => o.value));
  const story = panel.locator(".plan-story").first();
  assert.equal(await main.locator("option:checked").textContent(), "Plan (average)");
  assert.equal(await main.getByRole("option", { name: "Average roll", exact: true }).count(), 1);
  await main.selectOption("crit");
  assert.deepEqual(await available(), ["low", "average", "high", "works"]);
  await add.click();
  assert.ok(await add.locator('option[value="high"]').isVisible());
  await p.keyboard.press("Escape");
  await add.selectOption("high");
  assert.deepEqual(await available(), ["works"]);
  await add.selectOption("works");
  assert.deepEqual(await saved(), ["high", "crit", "works"]);
  assert.equal(await add.count(), 0);
  assert.ok(await main.evaluate((el) => el === document.activeElement));
  assert.match(await story.innerText(), /critical[\s\S]*Spiritomb gets −1 Def/);
  const high = await story.innerText();
  await main.selectOption("low");
  assert.notEqual(await story.innerText(), high);
  assert.deepEqual(await saved(), ["low", "crit", "works"]);
  await panel.getByRole("button", { name: "Add turn 2" }).click();
  assert.match(await panel.locator(".plan-turn:not(.plan-leads)").nth(1).innerText(), /−1 Def/);

  await p.reload();
  await synced(p);
  await open();
  assert.equal(await main.inputValue(), "low");
  await p.setViewportSize({ width: 320, height: 740 });
  const extras = panel.locator(".plan-extras").first();
  assert.deepEqual(await extras.locator("button").allTextContents(), ["Critical hit ×", "−1 Def to foe (20%) ×"]);
  assert.ok(await panel.locator(".analysis-content").evaluate((el) => el.scrollWidth <= el.clientWidth));
  await panel.getByRole("button", { name: /remove Critical hit from Garchomp/ }).click();
  assert.deepEqual(await saved(), ["low", "works"]);
  await main.selectOption("");
  assert.equal(await saved(), "works");
  for (const width of [1280, 320]) {
    await p.setViewportSize({ width, height: 740 });
    assert.ok(await main.evaluate((el) => el.scrollWidth <= el.clientWidth));
  }
  await add.selectOption("crit");
  await add.selectOption("high");
  await panel.getByRole("button", { name: "Fork turn 1", exact: true }).click();
  await main.selectOption("miss");
  assert.equal(await add.count(), 0);
  assert.equal(await extras.count(), 0);
  assert.match(await story.innerText(), /isn’t hit/);
  const forks = panel.getByRole("group", { name: "Forks of turn 1" });
  assert.match(await forks.innerText(), /Crunch \(highest roll \+ critical hit \+ −1 Def to foe\)[\s\S]*Crunch \(misses\)/);
  await main.selectOption("high");
  await add.selectOption("works");
  await move.selectOption("m:Dragon Claw");
  assert.equal(await main.inputValue(), "");
  assert.equal(await extras.count(), 0);
  // Even a five-stat boost must fit when the plus is against the screen edge.
  await move.selectOption(await move.locator('option[value^="m:Ancient"]').getAttribute("value"));
  await main.selectOption("crit");
  await add.click();
  const bounds = await add.locator('option[value="works"]').boundingBox();
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= p.viewportSize().width);
  await p.keyboard.press("Escape");
});

test("A fight is planned turn by turn, with odds, and kept for next time", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ game: "platinum", guided: true, title: "Platinum" });
    api.command({ action: "add", species: "Garchomp", level: 62, details: { move1: "Swords Dance", move2: "Earthquake" } });
    api.command({ action: "add", species: "Starmie", level: 60, details: { move1: "Surf" } });
  });
  await synced(p);
  await p.locator("#stop").selectOption("Cynthia");
  await p.locator("#analysis").click();
  const panel = p.locator("#match-analysis");
  await panel.getByRole("button", { name: "Turn by turn" }).click();
  assert.ok(await panel.locator(".corner").first().isHidden());
  const turns = panel.locator(".plan-turn:not(.plan-leads)");
  const does = (n, who) => panel.getByLabel(`Turn ${n}: what ${who} does`);
  await does(1, "Garchomp").selectOption("m:Swords Dance");
  await does(1, "Their Spiritomb").selectOption("none");
  await panel.getByRole("button", { name: "Add turn 2" }).click();
  assert.equal(await turns.count(), 2);
  assert.match(await turns.nth(1).locator(".plan-pills").first().innerText(), /\+2 Atk/);
  await does(2, "Garchomp").selectOption("m:Earthquake");
  const quake = () => turns.nth(1).locator(".plan-story li").filter({ hasText: "uses Earthquake" }).locator(".plan-hit small").innerText();
  const boosted = await quake();
  // Changing the first turn changes the second, and the keyboard stays put.
  await does(1, "Garchomp").focus();
  await does(1, "Garchomp").selectOption("s:" + (await does(1, "Garchomp").locator("optgroup[label='Switch to'] option").getAttribute("value")).slice(2));
  assert.ok(await does(1, "Garchomp").evaluate((el) => el === document.activeElement));
  assert.equal(await does(2, "Garchomp").count(), 0);
  assert.equal(await does(2, "Starmie").count(), 1);
  await does(1, "Garchomp").selectOption("m:Swords Dance");
  assert.equal(await quake(), boosted);
  await panel.getByLabel("Turn 2: how Garchomp’s move goes").selectOption("miss");
  assert.match(await turns.nth(1).innerText(), /isn’t hit/);
  const odds = panel.locator(".plan-odds dd");
  await p.waitForFunction(() => /%/.test(document.querySelector(".plan-odds dd")?.textContent ?? ""));
  assert.equal(await odds.nth(1).innerText(), "0%");
  // A copy is its own plan.
  await panel.getByRole("button", { name: "Copy plan" }).click();
  await panel.getByLabel("Turn 2: how Garchomp’s move goes").selectOption("crit");
  assert.match(await turns.nth(1).innerText(), /critical/);
  await panel.getByRole("button", { name: "Plan 1", exact: true }).click();
  assert.match(await turns.nth(1).innerText(), /isn’t hit/);
  // The game's AI stays out of sight until it's asked for.
  assert.equal(await panel.locator(".plan-options").count(), 0);
  await panel.getByRole("button", { name: "Game AI" }).click();
  await does(1, "Their Spiritomb").selectOption("");
  assert.match(await panel.getByRole("group", { name: "What Their Spiritomb might do" }).first().innerText(), /\d+%/);
  assert.match(await does(1, "Their Spiritomb").locator("option:checked").innerText(), /^.+ \(Game AI\)$/);
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.fightPlans("Cynthia").then(([k]) => k.ai)), true);
  // Any of them can be planned for, or all of them at once.
  const might = panel.getByRole("group", { name: "What Their Spiritomb might do" }).first();
  const other = might.locator('button[aria-pressed="false"]').first();
  const move = (await other.innerText()).replace(/ \d+%$/, "");
  await other.click();
  assert.equal(await does(1, "Their Spiritomb").inputValue(), "m:" + move);
  await might.locator('button[aria-pressed="true"]').click();
  assert.equal(await does(1, "Their Spiritomb").inputValue(), "");
  if (await might.getByRole("button", { name: /^Fork turn 1 for each/ }).count()) {
    await might.getByRole("button", { name: /^Fork turn 1 for each/ }).click();
    const each = panel.getByRole("group", { name: "Forks of turn 1" });
    assert.ok((await each.locator(".plan-fork").count()) > 1);
    while (await each.count()) await each.getByRole("button", { name: /^Remove fork 1[B-Z]/ }).last().click();
    await does(1, "Their Spiritomb").selectOption("");
  }
  await panel.getByRole("button", { name: "Strongest", exact: true }).click();
  assert.equal(await panel.locator(".plan-options").count(), 0);
  await does(1, "Their Spiritomb").selectOption("none");
  const kept = await p.evaluate(() => window.nuzlocke.v1.fightPlans("Cynthia"));
  assert.deepEqual(kept.map((k) => [k.name, k.turns.length]), [["Plan 1", 2], ["Plan 2", 2]]);
  // A fork keeps turn 1 and goes its own way from turn 2.
  await panel.getByRole("button", { name: "Fork turn 2" }).click();
  const forks = panel.getByRole("group", { name: "Forks of turn 2" });
  assert.equal(await forks.locator(".plan-fork").count(), 2);
  await does(2, "Garchomp").selectOption("m:Swords Dance");
  await panel.getByRole("button", { name: "Add turn 3 to 2B" }).click();
  await does(3, "Garchomp").selectOption("m:Earthquake");
  assert.match(await turns.nth(2).locator(".plan-pills").first().innerText(), /\+4 Atk/);
  assert.match(await forks.innerText(), /2A[\s\S]*Garchomp: Earthquake \(misses\)[\s\S]*2B[\s\S]*Garchomp: Swords Dance/);
  const ways = panel.getByRole("table", { name: "Every fork" });
  await p.waitForFunction(() => [...document.querySelectorAll(".plan-ways td")].every((c) => /%/.test(c.textContent)));
  await ways.getByRole("button", { name: "2A" }).click();
  assert.equal(await turns.count(), 2);
  assert.match(await turns.nth(1).innerText(), /isn’t hit/);
  assert.ok(await ways.getByRole("button", { name: "2A" }).evaluate((el) => el === document.activeElement));
  assert.deepEqual((await p.evaluate(() => window.nuzlocke.v1.fightPlans("Cynthia")))[0].forks.map((f) => f.turns.length), [1, 2]);
  await p.setViewportSize({ width: 320, height: 740 });
  assert.ok(await panel.locator(".analysis-content").evaluate((el) => el.scrollWidth <= el.clientWidth));
  await p.reload();
  await synced(p);
  await p.locator("#stop").selectOption("Cynthia");
  await p.locator("#analysis").click();
  await panel.getByRole("button", { name: "Turn by turn" }).click();
  assert.equal(await turns.count(), 2);
  await forks.getByRole("button", { name: "Remove fork 2B" }).click();
  assert.equal(await forks.count(), 0);
  assert.equal(await turns.count(), 2);
  assert.equal(await panel.locator(".plan-tabs button").count(), 2);
  await assert.rejects(p.evaluate(() => window.nuzlocke.v1.keepFightPlans("Cynthia", [{ name: "", turns: [] }])));
  // Metronome waits for a move, and keeps the one it's given.
  await p.evaluate(() => {
    const [first] = window.nuzlocke.v1.get().members;
    return window.nuzlocke.v1.keepFightPlans("Cynthia", [{ name: "Luck", turns: [{ party: { [first.id]: { move: "Metronome" } } }] }]);
  });
  await p.reload();
  await synced(p);
  await p.locator("#stop").selectOption("Cynthia");
  await p.locator("#analysis").click();
  await panel.getByRole("button", { name: "Turn by turn" }).click();
  await panel.getByText("could use anything").waitFor();
  await panel.getByRole("combobox", { name: "Turn 1: what Metronome uses" }).selectOption("Fire Blast");
  await panel.getByText("uses Metronome, which becomes Fire Blast").waitFor();
  await assert.rejects(p.evaluate(() => window.nuzlocke.v1.keepFightPlans("Cynthia", [{ name: "x", turns: [{ opponents: { 0: { move: "Metronome", calls: null } } }] }])));
  await p.evaluate(() => window.nuzlocke.v1.keepFightPlans("Cynthia", []));
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.fightPlans("Cynthia")), []);
});
