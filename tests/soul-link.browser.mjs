import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, synced } from "./browser-fixture.mjs";
import { openLibrary, titleRun } from "./team-helpers.mjs";

async function start(p, title, starter, catches) {
  await openLibrary(p);
  await p.locator("#create-run").click();
  await p.locator('#game-results [data-game="red"]').click();
  await titleRun(p, title);
  await synced(p);
  const nickname = async (species, name) => {
    await p.locator(`#picker [data-member][data-species="${species}"]`).click();
    await p.locator("#name").fill(name);
    await p.locator("#name").press("Enter");
    await synced(p);
  };
  await p.locator("#stop").selectOption("Starter");
  await p.getByRole("button", { name: "Choose " + starter[0], exact: true }).click();
  await synced(p);
  await nickname(...starter);
  for (const [route, species, name] of catches) {
    await p.locator("#stop").selectOption(route);
    await p.getByRole("button", { name: "Catch " + species, exact: true }).click();
    await synced(p);
    await nickname(species, name);
  }
}
const mon = (p, name) => p.locator(`#picker [data-member][data-label="${name}"]`);
const party = (p) =>
  p.locator("#partner-party .slots > *").evaluateAll((all) => all.map((b) => b.ariaLabel ?? ""));
const linked = (p) => p.locator("#profile [name=linkedTo]");

// The image as drawn on the page and as exported, sampled near its top corners.
const corners = (p) =>
  p.evaluate(async () => {
    const image = await createImageBitmap(await window.nuzlocke.v1.png());
    return [image, document.querySelector("#stage canvas")].flatMap((source) => {
      const canvas = new OffscreenCanvas(source.width, source.height);
      const context = canvas.getContext("2d");
      context.drawImage(source, 0, 0);
      return [10, source.width - 10].map((x) => context.getImageData(x, 10, 1, 1).data[0]);
    });
  });

test("two players link runs, pair Pokémon, and match a loss", async (t) => {
  const f = await fixture(t, { quickCatch: true });
  const [a, b] = await Promise.all([f.page(), f.page()]);
  const errors = [];
  for (const p of [a, b]) p.on("pageerror", (e) => errors.push(e.message));
  await start(a, "Mine", ["Bulbasaur", "Fern"], [["Route 1", "Pidgey", "Pip"]]);
  await start(b, "Theirs", ["Squirtle", "Puddle"], [["Route 1", "Rattata", "Biscuit"]]);

  assert.ok(await a.locator("#soul-layout").evaluate((option) => option.disabled), "the layout needs a partner");

  // Copy a Soul Link from Share, then open it as the partner.
  await a.evaluate(() => {
    window.copied = "";
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (s) => { window.copied = s; } } });
  });
  await a.locator("#share-button").click();
  await a.locator("#share-link").click();
  await a.locator("#share-link").getByText("Copied").waitFor();
  const url = await a.evaluate(() => window.copied);
  assert.match(url, /#link=[\w-]{32}$/);
  await a.locator("#share-list").getByText("Not used yet").waitFor();
  await b.goto("about:blank");
  await b.goto(url);
  await b.locator("#join-title").getByText("Mine").waitFor();
  assert.ok(!(await b.locator("#join-run option").allInnerTexts()).includes("Mine"));
  await b.locator("#join-run").selectOption({ label: "Theirs" });
  await b.locator("#join-use").click();
  await b.locator("#join").waitFor({ state: "hidden" });
  assert.equal(new URL(b.url()).hash, "");

  // The first player learns about it without reloading.
  await a.locator("#share-link-text").getByText("Linked with Theirs").waitFor();
  assert.ok(await a.locator("#share-link").isHidden());
  await a.locator("#share-close").click();
  await a.locator("#partner-party h2").getByText("Theirs’s party").waitFor();
  await b.locator("#partner-party h2").getByText("Mine’s party").waitFor();

  // The same area comes first, and the partner lines up below.
  await mon(a, "Pip").click();
  await a.getByRole("tab", { name: "Run", exact: true }).click();
  await linked(a).click();
  const first = a.locator(".completions:popover-open [role=option]").first();
  assert.equal(await first.getAttribute("aria-label"), "Biscuit");
  assert.equal(await first.locator("small").innerText(), "Also Route 1");
  await first.click();
  await synced(a);
  assert.equal(await linked(a).inputValue(), "Biscuit");
  assert.match((await party(a))[1], /^Biscuit .*Linked to Pip$/);

  // The other player sees the pair without setting it, and names stay current.
  await mon(b, "Biscuit").click();
  await b.getByRole("tab", { name: "Run", exact: true }).click();
  await b.waitForFunction(() => document.querySelector("#profile [name=linkedTo]").value === "Pip");
  await b.locator("#name").fill("Cookie");
  await b.locator("#name").press("Enter");
  await a.waitForFunction(() => document.querySelector("#profile [name=linkedTo]").value === "Cookie");
  assert.equal(await a.evaluate(() => nuzlocke.v1.partner().pairs.length), 2);

  // One image holds both teams, half black and half white, and follows the partner.
  await a.locator("#style-tab").click();
  await a.locator("#style-options [name=layout]").selectOption("Soul Link");
  await a.locator('#stage canvas[aria-label*="Theirs: Puddle Lv. 5, Cookie"]').waitFor();
  assert.deepEqual(await corners(a), [0, 255, 0, 255]);
  // Clicking the partner's side opens the Pokémon linked to the one there.
  await a.locator("#editor-tabs").getByText("Pokémon", { exact: true }).click();
  await mon(a, "Fern").click();
  const image = await a.locator("#stage canvas").boundingBox();
  const pip = a.locator("#picker [aria-pressed=true][data-label=Pip]");
  for (let y = 0.2; y < 0.9 && !(await pip.count()); y += 0.05) {
    await a.mouse.click(image.x + image.width * 0.7, image.y + image.height * y);
    await a.waitForTimeout(60);
  }
  assert.equal(await pip.count(), 1);

  // Losing Pip asks the other player, whose run changes only when they agree.
  await a.locator("#stop").selectOption("Brock");
  await a.locator("#fight").click();
  assert.ok(await a.locator(".linked-note").filter({ hasText: "Cookie" }).isHidden());
  await a.getByRole("checkbox", { name: /Pip/ }).check();
  await a.locator(".linked-note").getByText("Linked to Cookie. Theirs will be asked to match this.").waitFor();
  await a.locator("#event-dialog [type=submit]").click();
  await synced(a);
  const ask = b.locator("#link-asks article");
  await ask.getByText("Pip died at Brock").waitFor();
  assert.equal(await b.evaluate(() => nuzlocke.v1.get().members.find((m) => m.name === "Cookie").slot), 2);

  // Undoing the fight withdraws it; redoing brings it back.
  await a.locator("header #undo").click();
  await ask.waitFor({ state: "detached" });
  await a.locator("header #redo").click();
  await ask.getByRole("button", { name: "Move Cookie to Dead" }).click();
  await synced(b);
  await ask.waitFor({ state: "detached" });
  await mon(b, "Cookie").click();
  assert.equal(await b.locator("#cause").inputValue(), "Linked to Pip");
  await a.waitForFunction(() => nuzlocke.v1.partner().pairs.some((p) => p.status === "lost"));

  // The partner's last known party is still there offline, after a reload.
  await b.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await b.reload();
  await synced(b);
  await b.locator("#partner-party").waitFor();
  await b.context().setOffline(true);
  await b.locator("#partner-party small").getByText("Offline").waitFor();
  await b.context().setOffline(false);
  await synced(b);

  // Unlinking on one side ends it on both.
  await a.locator("#share-button").click();
  await a.locator("#share-list li").filter({ hasText: "Soul Link with Theirs" }).getByRole("button").click();
  await a.locator("#share-link").waitFor();
  await a.locator("#share-close").click();
  for (const p of [a, b]) await p.locator("#partner-party").waitFor({ state: "detached" });
  // Without a partner the image is a plain grid again.
  await a.locator("#stage canvas:not([aria-label*=Theirs])").waitFor();
  // The page draws this one on the GPU, so only the export can be read back.
  assert.deepEqual((await corners(a)).slice(0, 2), [255, 255]);
  await mon(a, "Pip").click();
  assert.equal(await linked(a).inputValue(), "", "a link made by area leaves nothing behind");
  assert.deepEqual(errors, []);
});

test("a partner without a Nuzlocke starts one with the same game and rules", async (t) => {
  const f = await fixture(t, { quickCatch: true });
  const [a, b] = await Promise.all([f.page(), f.page()]);
  await start(a, "Mine", ["Bulbasaur", "Fern"], []);
  const { url } = await a.evaluate(async () => {
    nuzlocke.v1.command({ action: "package", name: "Soul Link" });
    await new Promise((r) => setTimeout(r, 300));
    return nuzlocke.v1.linkInvite();
  });
  await b.goto("about:blank");
  await b.goto(url);
  await b.locator("#join-new").click();
  await b.locator("#join").waitFor({ state: "hidden" });
  await b.locator("#partner-party").waitFor();
  const run = await b.evaluate(() => nuzlocke.v1.get());
  assert.equal(run.game, "red");
  assert.equal(run.rules.preset.name, "Soul Link");
  assert.equal(run.members.length, 0);

  // A used link explains itself.
  const c = await f.page();
  await c.goto("about:blank");
  await c.goto(url);
  await c.locator("#join-new").click();
  await c.locator("#join-error").getByText("Someone already used this Soul Link.").waitFor();
});

test("the linked rules pair catches, warn, and suggest without acting", async (t) => {
  const f = await fixture(t, { quickCatch: true });
  const [a, b] = await Promise.all([f.page(), f.page()]);
  const errors = [];
  for (const p of [a, b]) p.on("pageerror", (e) => errors.push(e.message));
  await start(a, "Mine", ["Bulbasaur", "Fern"], [["Route 1", "Pidgey", "Pip"], ["Route 22", "Spearow", "Kite"]]);
  await start(b, "Theirs", ["Squirtle", "Puddle"], []);
  const { secret } = await a.evaluate(() => nuzlocke.v1.linkInvite());
  await b.evaluate((secret) => nuzlocke.v1.linkJoin(secret), secret);
  for (const p of [a, b]) await p.locator("#partner-party").waitFor();
  await b.evaluate(() => {
    const { packages } = nuzlocke.v1.catalog();
    nuzlocke.v1.command({ action: "package", name: packages.find((p) => p.name === "Soul Link").name });
  });
  // Tick the optional type rule where the ruleset already lists it.
  await b.locator("#editor-tabs").getByText("Game", { exact: true }).click();
  await b.locator("#package-clauses label").filter({ hasText: "same primary type" }).locator("input").check();
  await synced(b);
  await b.locator("#editor-tabs").getByText("Pokémon", { exact: true }).click();

  // The guide says what the partner has here, and the catch links itself.
  await b.locator("#stop").selectOption("Route 1");
  await b.locator("#stage-info .linked-note").getByText("Mine has Pip from here. Your catch will be linked to it, so avoid Normal types.").waitFor();
  await b.getByRole("button", { name: "Catch Rattata", exact: true }).click();
  await synced(b);
  await b.getByRole("tab", { name: "Run", exact: true }).click();
  await b.waitForFunction(() => document.querySelector("#profile [name=linkedTo]").value === "Pip");
  await a.waitForFunction(() => nuzlocke.v1.partner().pairs.length === 2);
  const types = b.locator('#link-asks [data-kind="types"]');
  await types.getByText("Normal: Rattata and Mine’s Pip, Kite").waitFor();
  await types.getByRole("button", { name: "Ignore: Shared primary types" }).click();
  await types.waitFor({ state: "detached" });
  await b.reload();
  await synced(b);
  await b.locator("#partner-party").waitFor();
  assert.equal(await types.count(), 0, "ignoring survives a reload");

  // Missing an area asks the partner to box theirs.
  await b.locator("#stop").selectOption("Route 22");
  await b.getByRole("button", { name: "Missed encounter" }).click();
  const missed = a.locator('#link-asks [data-kind="missed"]');
  await missed.getByText("Theirs missed Route 22").waitFor();
  await missed.getByRole("button", { name: "Box Kite" }).click();
  await missed.waitFor({ state: "detached" });
  assert.equal(await a.evaluate(() => nuzlocke.v1.get().members.find((m) => m.name === "Kite").slot), 0);

  // Boxing one of a pair asks the other side, which can also be done by API.
  await a.evaluate(() => {
    const { id } = nuzlocke.v1.get().members.find((m) => m.name === "Pip");
    nuzlocke.v1.command({ action: "set", member: id, field: "slot", value: 0 });
  });
  await a.locator('#link-asks [data-kind="together"]').getByRole("button", { name: "Add Pip" }).waitFor();
  const together = b.locator('#link-asks [data-kind="together"]');
  await together.getByText("Pip is boxed").waitFor();
  assert.equal(await b.evaluate(() => nuzlocke.v1.get().members.find((m) => m.species === "Rattata").slot), 2);
  await b.evaluate(() => {
    const prompt = nuzlocke.v1.partner().prompts.find((p) => p.kind === "box");
    nuzlocke.v1.resolvePrompt(prompt.id);
  });
  for (const p of [a, b]) await p.locator('#link-asks [data-kind="together"]').waitFor({ state: "detached" });
  await assert.rejects(b.evaluate(() => nuzlocke.v1.resolvePrompt("box:gone")), /prompt is gone/);

  // Clearing the field unlinks the pair for both, and undo links it again.
  await b.locator("#picker [data-member][data-species=Rattata]").click();
  await b.getByRole("tab", { name: "Run", exact: true }).click();
  await linked(b).fill("");
  await linked(b).press("Tab");
  await a.waitForFunction(() => nuzlocke.v1.partner().pairs.length === 1);
  assert.equal(await linked(b).inputValue(), "");
  await b.locator("header #undo").click();
  await a.waitForFunction(() => nuzlocke.v1.partner().pairs.length === 2);

  // A partner picked by hand replaces the automatic one and is saved with the run.
  await linked(b).fill("Kite");
  await linked(b).press("Tab");
  await a.waitForFunction(() => {
    const v1 = nuzlocke.v1, other = v1.partner();
    const kite = v1.get().members.find((m) => m.name === "Kite");
    const rattata = other.run.members.find((m) => m.species === "Rattata");
    return rattata.details?.linkedTo === "Kite" && other.pairs.some((p) => p.member === kite.id && p.partner === rattata.id);
  });
  assert.deepEqual(errors, []);
});
