import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fixture, synced } from "./browser-fixture.mjs";
import { level, named, titleRun } from "./team-helpers.mjs";

test("Pokémon details accept ROM hacks, custom sprites and portable notes", async (t) => {
  const f = await fixture(t, { quickCatch: true });
  const p = await f.page();
  const field = name => p.locator('#profile [name="' + name + '"]');
  const edit = async (name, value) => {
    await field(name).fill(value);
    await field(name).press("Enter");
  };
  const panel = name => p.getByRole("tab", {name, exact:true});
  await p.locator("#slot").selectOption("0");
  await p.locator("#add-pokemon").click();
  await p.getByRole("searchbox", { name: "Search Pokémon" }).fill("Firfinch");
  await p.locator("#custom-species").click();
  await named(p, "Firfinch");
  assert.ok(await p.locator("#evolve").isHidden());
  await p.locator("#level").fill("156");
  await p.locator("#level").press("Enter");
  await p.getByRole("img", { name: /Firfinch Lv. 156/ }).waitFor();
  assert.equal(await panel("Info").getAttribute("aria-selected"), "true");
  await edit("type1","Sound");
  await edit("sprite","Pidgey");
  const icon = p.locator("#member-icon");
  const base = await icon.getAttribute("src");
  await field("shiny").check();
  assert.notEqual(await icon.getAttribute("src"), base);
  assert.match(await p.locator("#member-types").innerText(), /Sound.*Shiny/);
  await panel("Battle").click();
  await edit("ability","Songbird");
  await p.locator("#move-input").fill("Echo Storm");
  await p.locator("#move-input").press("Enter");
  await panel("Stats").click();
  await edit("SpA EV","450");
  await panel("Met").click();
  await edit("met","Echo Falls");
  await panel("Run").click();
  await field("hidden").check();
  await p.waitForFunction(() => !document.querySelector("canvas").ariaLabel.includes("Firfinch"));
  await field("hidden").uncheck();
  await field("notes").fill("Win #1\nA storm!");
  await field("notes").press("Control+s");
  await synced(p);
  for (const width of [1280, 320]) {
    await p.setViewportSize({width,height:780});
    assert.ok(await p.locator("#details").evaluate(el => el.scrollWidth <= el.clientWidth));
  }
  await p.locator("#picker [data-member=pidgey]").click();
  assert.equal(await field("ability").inputValue(), "");
  await p.locator("#picker [data-species=Firfinch]").click();
  assert.equal(await field("ability").inputValue(), "Songbird");
  const pending = p.waitForEvent("download");
  await p.locator("#menu-button").click();
  await p.locator("#export-run").click();
  const buffer = await readFile(await (await pending).path());
  assert.equal(buffer[4],6);
  const chooser = p.waitForEvent("filechooser");
  await p.locator("#menu-button").click();
  await p.locator("#import-run").click();
  await (await chooser).setFiles({name:"test.nuz",mimeType:"application/octet-stream",buffer});
  await titleRun(p,"Hack");
  await synced(p);
  await p.reload();
  await synced(p);
  await named(p,"Firfinch");
  assert.equal(await field("notes").inputValue(),"Win #1\nA storm!");
  assert.equal(await field("SpA EV").inputValue(),"450");
  assert.deepEqual(await p.locator(".move-name-button").allTextContents(), ["Echo Storm"]);
  assert.equal(await field("met").inputValue(),"Echo Falls");
  assert.ok(await field("shiny").isChecked());
});

test("Pokémon details preserve offline drafts, merge different moves and resolve conflicts", async t => {
  const f = await fixture(t);
  const a = await f.page(), b = await f.page();
  const moves = page => page.locator(".move-name-button");
  const input = page => page.locator("#move-input");
  const edit = (page,name) => page.getByRole("button",{name:"Edit "+name,exact:true});
  for (const page of [a,b]) await page.getByRole("tab", {name:"Battle"}).click();
  await input(a).fill("Ember, Peck");
  await input(a).press("Enter");
  await edit(b,"Peck").waitFor();
  await a.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await a.context().setOffline(true);
  await a.getByText("Offline",{exact:true}).waitFor();
  await edit(a,"Ember").click();
  await input(a).fill("Sunray");
  await input(a).press("Enter");
  await a.getByText("Offline · saved here").waitFor();
  await a.reload();
  await a.getByRole("tab", {name:"Battle"}).click();
  assert.deepEqual(await moves(a).allTextContents(), ["Sunray","Peck"]);
  await edit(b,"Peck").click();
  await input(b).fill("Gust");
  await input(b).press("Enter");
  await synced(b);
  await a.context().setOffline(false);
  await synced(a);
  await edit(b,"Sunray").waitFor();
  assert.deepEqual(await moves(a).allTextContents(), ["Sunray","Gust"]);
  await edit(a,"Sunray").click();
  await input(a).fill("Draft");
  await edit(b,"Sunray").click();
  await input(b).fill("Shared");
  await input(b).press("Enter");
  await edit(a,"Shared").waitFor();
  await input(a).press("Enter");
  await a.locator("#conflict").getByText(/Moves.*Shared.*Draft/).waitFor();
  await a.locator("#mine").click();
  await edit(b,"Draft").waitFor();
});

test("compact Pokémon tabs navigate by keyboard and fit narrow and wide sidebars", async (t) => {
  const p = await (await fixture(t)).page();
  const sidebar = p.locator("#details");
  await p.setViewportSize({width:1280,height:900});
  assert.equal((await sidebar.boundingBox()).width,314);
  const heading = p.locator(".member-heading");
  assert.equal((await heading.boundingBox()).width,314);
  const tabs = p.locator("#profile").getByRole("tab");
  await tabs.first().press("ArrowRight");
  await p.getByRole("tabpanel",{name:"Battle"}).waitFor();
  await tabs.nth(1).press("End");
  await p.getByRole("tabpanel",{name:"Run"}).waitFor();
  await tabs.last().press("ArrowRight");
  await p.getByRole("tabpanel",{name:"Info"}).waitFor();
  await p.getByRole("separator", { name: "Pokémon details" }).press("Home");
  for (const width of [1280,320]) {
    await p.setViewportSize({width,height:760});
    for (const tab of await tabs.all()) {
      await tab.click();
      assert.equal(await p.locator("#profile").getByRole("tabpanel").count(),1);
      assert.ok(await tab.locator('svg[aria-hidden="true"]').isVisible());
      assert.ok(await tab.evaluate(el => el.scrollWidth <= el.clientWidth));
      assert.ok(await sidebar.evaluate(el=>el.scrollWidth <= el.clientWidth));
    }
  }
});

test("Pokémon tabs keep their position at the bottom of a scrolled sidebar", async (t) => {
  const p = await (await fixture(t)).page();
  const panel = p.locator("#details");
  const tab = name => p.getByRole("tab", { name, exact: true });
  const position = () => panel.evaluate(el => [
    el.scrollTop, window.scrollY, el.querySelector('#profile [role="tablist"]').getBoundingClientRect().top,
  ]);
  for (const width of [1280, 375]) {
    await p.setViewportSize({ width, height: 680 });
    if (width === 375) {
      // A vertically resized mobile sidebar scrolls independently of the page.
      await p.locator('.splitter[aria-controls="details"][aria-orientation="horizontal"]').waitFor();
      await p.getByRole("separator", { name: "Pokémon details" }).press("Home");
      await p.getByRole("separator", { name: "Pokémon details" }).press("ArrowDown");
      await panel.evaluate(el => el.scrollIntoView({ block: "center" }));
    }
    await tab("Run").click();
    if (width === 1280) await panel.evaluate(el => { el.scrollTop = el.scrollHeight; });
    else await tab("Run").evaluate(el => el.scrollIntoView({ block: "center" }));
    const start = await position();
    assert.ok(start[0] > 0);
    for (const name of ["Info", "Battle", "Stats", "Met", "Run"]) {
      await tab(name).click();
      assert.deepEqual(await position(), start, name);
    }
    await p.keyboard.press("Home");
    await p.getByRole("tabpanel", { name: "Info" }).waitFor();
    assert.deepEqual(await position(), start);
    await p.keyboard.press("Tab");
    assert.ok(await p.locator('[name="species"]').evaluate(el => el === document.activeElement));
  }
});

test("Pokémon fields show local sprites offline and leave custom values alone", async (t) => {
  const p = await (await fixture(t)).page();
  const tab = name => p.getByRole("tab", { name, exact: true }).click();
  const field = key => p.locator('#profile [name="' + key + '"]');
  const preview = key => field(key).locator("..").locator("img");
  const select = async (key, name) => {
    // Badges are picked as chips from their own search box.
    await (key === "badges" ? p.getByRole("combobox", { name: "Badges" }) : field(key)).fill(name);
    const option = p.getByRole("option", { name, exact: true });
    const src = await option.locator("img").evaluate(async img => {
      await img.decode();
      return img.src;
    });
    await option.click();
    if (key !== "badges") {
      await preview(key).waitFor();
      assert.equal(await preview(key).evaluate(img => img.src), src);
    }
  };
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await tab("Battle");
  await select("item", "Leftovers");
  const icons = new Set();
  for (const type of ["Fire", "Stellar", "Shadow"]) {
    await select("teraType", type);
    const icon = await preview("teraType").evaluate(async (img) => {
      await img.decode();
      return { src: img.src, size: [img.naturalWidth, img.naturalHeight] };
    });
    assert.deepEqual(icon.size, [60, 60]);
    icons.add(icon.src);
  }
  assert.equal(icons.size, 3);
  await field("item").fill("Custom snack");
  await field("item").press("Enter");
  assert.ok(await preview("item").isHidden());
  assert.equal(await field("item").inputValue(), "Custom snack");
  await tab("Met");
  await select("ball", "Poké Ball");
  await select("method", "Fishing");
  await tab("Run");
  await select("badges", "Boulder Badge");
  await p.getByText("Offline · saved here").waitFor();
  await p.reload();
  await tab("Battle");
  assert.equal(await field("teraType").inputValue(), "Shadow");
  await preview("teraType").evaluate(img => img.decode());
  await tab("Met");
  await preview("ball").evaluate(img => img.decode());
  assert.ok(await preview("ball").isVisible());
});

test("Gender switches immediately, syncs per Pokémon and keeps Neutral distinct from None", async (t) => {
  const f = await fixture(t);
  const p = await f.page(), other = await f.page();
  const choice = (page, name) => page.getByRole("radio", { name, exact: true });
  const checked = (page, name) => choice(page, name).and(page.locator(":checked")).waitFor();
  await checked(p, "None");
  await choice(p, "Male").click();
  await checked(other, "Male");
  await choice(p, "Male").press("ArrowRight");
  await checked(other, "Female");
  await choice(p, "Neutral").click();
  await checked(other, "Neutral");
  assert.equal(await choice(p, "Neutral").inputValue(), "Genderless");
  await p.locator('button[data-member="bulbasaur"]').click();
  await checked(p, "None");
  await p.locator('button[data-member="pidgey"]').click();
  await checked(p, "Neutral");
  await choice(p, "None").click();
  await checked(other, "None");
  await p.locator("#undo").click();
  await checked(other, "Neutral");
  await p.locator("#redo").click();
  await checked(other, "None");
  await p.reload();
  await synced(p);
  await checked(p, "None");
  await p.getByRole("separator", { name: "Pokémon details" }).press("Home");
  for (const width of [1280, 320]) {
    await p.setViewportSize({ width, height: 760 });
    assert.ok(await p.locator("#gender").evaluate(el => el.scrollWidth <= el.clientWidth));
  }
});

test("Types share one field that follows defaults, custom values and an empty second slot", async (t) => {
  const p = await (await fixture(t)).page();
  const types = p.getByRole("group", { name: "Types", exact: true });
  const first = types.getByRole("combobox", { name: "Primary type" });
  const second = types.getByRole("combobox", { name: "Second type" });
  const color = (input) =>
    input.evaluate((el) => el.parentElement.style.getPropertyValue("--type"));
  const width = async (input) => (await input.locator("..").boundingBox()).width;
  const pick = async (input, name) => {
    await input.fill(name);
    await p.getByRole("option", { name, exact: true }).click();
  };
  assert.equal(await first.getAttribute("placeholder"), "Normal");
  assert.equal(await second.getAttribute("placeholder"), "Flying");
  await second.click();
  // Every listed type has its own icon, including Shadow and Stellar.
  const icons = await p.locator(".completions:popover-open [role=option]").evaluateAll((rows) =>
    rows.map((row) => [row.ariaLabel, row.querySelector("img")?.src]).filter(([name]) => name !== "None"),
  );
  assert.ok(icons.some(([name]) => name === "Stellar"));
  assert.ok(icons.every(([, src]) => src));
  assert.equal(new Set(icons.map(([, src]) => src)).size, icons.length);
  await second.press("Escape");
  await pick(first, "Dark");
  await pick(second, "Electric");
  assert.equal(await color(first), "#695649");
  assert.equal(await color(second), "#dfac16");
  assert.match(await p.locator("#member-types").innerText(), /^Dark \/ Electric/);
  assert.equal(await types.locator("img:visible").count(), 2);
  await pick(second, "None");
  assert.ok((await width(second)) < 45);
  await second.click();
  assert.ok((await width(second)) > 90);
  await second.fill("Sound");
  await second.press("Enter");
  assert.equal(await types.locator("img:visible").count(), 1);
  // Clearing an override returns to the species default.
  await second.fill("");
  await second.press("Enter");
  assert.equal(await color(second), "#788cdb");
  await synced(p);
  for (const size of [1280, 320]) {
    await p.setViewportSize({ width: size, height: 760 });
    assert.ok(await p.locator("#details").evaluate((el) => el.scrollWidth <= el.clientWidth));
  }
});
