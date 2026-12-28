import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, synced } from "./browser-fixture.mjs";
import { level, rename, named, openLibrary, titleRun } from "./team-helpers.mjs";

test("boxes divider adjusts the picker height", async (t) => {
  const p = await (await fixture(t)).page();
  const handle = p.getByRole("separator", { name: "Boxes height" });
  await p.evaluate(() => window.nuzlocke.v1.boxesHeight(180));
  await handle.press("ArrowDown");
  assert.equal(await p.locator("#picker").evaluate(el => el.offsetHeight), 196);
  await handle.dblclick();
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.boxesHeight()), null);
  // The panel around the boxes has a scrollbar already.
  assert.equal(await p.locator("#picker").evaluate(el => getComputedStyle(el).scrollbarWidth), "none");
});

test("sidebar dividers resize independently, cancel, reset and remember the layout", async (t) => {
  const p = await (await fixture(t)).page();
  await p.setViewportSize({ width: 1280, height: 800 });
  const details = p.locator("#details"), timeline = p.locator("#timeline");
  const left = p.getByRole("separator", { name: "Pokémon details" });
  const right = p.getByRole("separator", { name: "Run timeline" });
  const width = async (locator) => Math.round((await locator.boundingBox()).width);
  const original = await width(details);
  const other = await width(timeline);
  async function drag(handle, dx, cancel = false) {
    const { x, y, width, height } = await handle.boundingBox();
    await p.mouse.move(x + width / 2, y + height / 2);
    await p.mouse.down();
    await p.mouse.move(x + width / 2 + dx, y + height / 2, { steps: 4 });
    if (cancel) await p.keyboard.press("Escape");
    await p.mouse.up();
  }
  await drag(left, 70);
  assert.equal(await width(details), original + 70);
  await drag(right, -64);
  assert.equal(await width(timeline), other + 64);
  await drag(left, 90, true);
  assert.equal(await width(details), original + 70);
  await right.press("ArrowLeft");
  assert.equal(await width(timeline), other + 74);
  await p.locator("#zoom-in").click();
  await p.getByRole("button", { name: "Hide Pokémon details" }).click();
  assert.equal(await details.isVisible(), false);
  await right.press("Enter");
  assert.equal(await timeline.isVisible(), false);
  assert.equal(await width(p.locator("#result")), 1280);
  assert.equal(await p.locator("#zoom-reset").innerText(), "125%");
  const toolbar = await p.locator("#tools").boundingBox();
  assert.ok(Math.abs(toolbar.x + toolbar.width / 2 - 640) < 1);
  await p.reload();
  await synced(p);
  await p.getByRole("button", { name: "Show Pokémon details" }).click();
  await p.getByRole("button", { name: "Show Run timeline" }).click();
  assert.equal(await width(details), original + 70);
  assert.equal(await width(timeline), other + 74);
  await left.dblclick();
  assert.equal(await width(details), original);
  await right.dblclick();
  assert.equal(await width(timeline), other);
  await left.press("End");
  await right.press("End");
  await p.setViewportSize({ width: 901, height: 800 });
  await p.waitForFunction(() => document.querySelector("#result").offsetWidth >= 320);
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(await p.locator("ol li").allTextContents(), ["Run started"]);
});

test("stacked panels resize vertically by touch and preserve desktop widths", async (t) => {
  const p = await (await fixture(t)).page();
  const session = await p.context().newCDPSession(p);
  const details = p.locator("#details");
  const handle = p.getByRole("separator", { name: "Pokémon details" });
  const timeline = p.getByRole("separator", { name: "Run timeline" });
  await handle.press("Shift+ArrowRight");
  const width = (await details.boundingBox()).width;
  await p.setViewportSize({ width: 375, height: 812 });
  await p.locator('.splitter[aria-controls="details"][aria-orientation="horizontal"]').waitFor();
  const heading = await p.locator("#editor-tabs").boundingBox();
  const game = await p.locator("#game-version").boundingBox();
  assert.ok(heading.y + heading.height + 6 <= game.y);
  const initial = (await details.boundingBox()).height;
  await handle.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const box = await handle.boundingBox();
  const touch = (type, y) => session.send("Input.dispatchTouchEvent", {
    type, touchPoints: y ? [{ x: 180, y }] : [],
  });
  await touch("touchStart", box.y + box.height / 2);
  await touch("touchMove", box.y + box.height / 2 - 80);
  await touch("touchEnd");
  assert.ok(Math.abs((await details.boundingBox()).height - initial + 80) <= 1);
  await timeline.press("ArrowDown");
  await p.getByRole("button", { name: "Hide Run timeline" }).click();
  await p.getByRole("button", { name: "Hide Pokémon details" }).click();
  assert.equal(await p.getByRole("separator").count(), 0);
  await p.getByRole("button", { name: "Show Run timeline" }).click();
  await p.getByRole("button", { name: "Show Pokémon details" }).click();
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await p.setViewportSize({ width: 760, height: 812 });
  await p.locator('.splitter[aria-controls="details"][aria-orientation="vertical"]').waitFor();
  assert.equal(await timeline.getAttribute("aria-orientation"), "horizontal");
  assert.equal((await details.boundingBox()).width, width);
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.locator('.splitter[aria-controls="timeline"][aria-orientation="vertical"]').waitFor();
  assert.equal((await details.boundingBox()).width, width);
});

test("shared tooltips work with hover, keyboard, dismissal and both component themes", async (t) => {
  const p = await (await fixture(t)).page();
  await p.goto(new URL("/ui/", p.url()).href);
  const tip = p.getByRole("tooltip");
  const example = p.getByRole("button", { name: "Fit to view" });
  const light = example.first(), dark = example.last();
  await light.hover();
  await tip.waitFor();
  assert.equal(await tip.innerText(), "Fit to view");
  const background = await tip.evaluate(el => getComputedStyle(el).backgroundColor);
  await tip.hover();
  await p.waitForTimeout(180);
  assert.equal(await tip.count(), 1);
  await p.keyboard.press("Escape");
  assert.equal(await tip.count(), 0);
  await dark.hover();
  await tip.waitFor();
  assert.notEqual(await tip.evaluate(el => getComputedStyle(el).backgroundColor), background);
  await dark.click();
  assert.equal(await tip.count(), 0);
  await p.keyboard.press("Shift+Tab");
  await p.keyboard.press("Tab");
  await tip.waitFor();
  assert.ok(await dark.evaluate(el => document.activeElement === el));
  await p.keyboard.press("Escape");
  assert.equal(await tip.count(), 0);
  assert.ok(await dark.evaluate(el => document.activeElement === el));
});

test("editor tooltips stay on screen, describe live sprites and dismiss before dragging", async (t) => {
  const f = await fixture(t);
  const other = await f.page();
  const p = await f.page();
  const tip = p.getByRole("tooltip");
  const hint = async (target, text) => {
    await target.hover();
    await tip.filter({ hasText: text }).waitFor();
    assert.equal(await tip.innerText(), text);
    assert.ok(await tip.evaluate(el => {
      const box = el.getBoundingClientRect();
      return box.left >= 7 && box.top >= 7 && box.right <= innerWidth - 7 && box.bottom <= innerHeight - 7;
    }));
  };
  assert.equal(await p.locator("[title]").count(), 0);
  await hint(p.locator("#download"), "Download PNG · 1440 × 1080");
  assert.equal(await p.locator("#download").getAttribute("aria-describedby"), "ui-tooltip");
  await p.keyboard.press("Escape");
  assert.equal(await p.locator("#download").getAttribute("aria-describedby"), null);
  await hint(p.locator(".splitter").first(), "Drag to resize · Double-click to reset");
  await p.mouse.down();
  assert.equal(await tip.count(), 0);
  await p.mouse.up();
  const pip = p.locator("#picker [data-species=Pidgey]");
  await hint(pip, "Pip (Pidgey) · Lv. 3");
  await rename(other, "Robin");
  await synced(other);
  await named(p, "Robin");
  await hint(pip, "Robin (Pidgey) · Lv. 3");
  await p.mouse.down();
  assert.equal(await tip.count(), 0);
  await p.mouse.up();
  await p.setViewportSize({ width: 320, height: 720 });
  await hint(p.locator("#version"), "Release notes");
  assert.ok((await tip.boundingBox()).height < 32);
  await hint(p.locator("#menu-button"), "Menu");
  await openLibrary(p);
  await hint(p.locator("#library .lineup img").first(), "Robin (Pidgey) · Lv. 3");
  assert.equal(await p.locator("#library [role=tooltip]").count(), 1);
  await p.locator("#close-library").click();
  assert.equal(await tip.count(), 0);
});

test("a folder path can use the available header space without losing its slash", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => window.nuzlocke.v1.createFolder("GenerationsLocke Adventures", "red"));
  for (const width of [1920, 992, 720]) {
    await p.setViewportSize({ width, height: 720 });
    assert.ok(await p.locator("#switch").evaluate((button) => {
      const slash = getComputedStyle(button, "::before");
      return slash.content === '"/"' && slash.display !== "none" &&
        [...button.children].every((el) => el.scrollWidth <= el.clientWidth) &&
        button.closest("header").scrollWidth <= innerWidth;
    }));
  }
  await p.setViewportSize({ width: 375, height: 720 });
  assert.equal(await p.locator("#switch").innerText(), "Pokémon Red");
});

test("the themed header centers the run name and copies a working local link", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  await openLibrary(p);
  await p.locator("#create-run").click();
  await p.locator('#game-results [data-game="blue"]').click();
  await titleRun(p, "KaizoLocke");
  await synced(p);
  assert.equal(await p.locator("#game-crumb").innerText(), "Pokémon Blue");
  const heading = await p.locator("#switch").boundingBox();
  assert.ok(Math.abs(heading.x + heading.width / 2 - 640) < 1);
  const color = () => p.locator("header").evaluate(el => getComputedStyle(el).backgroundColor);
  await p.emulateMedia({ colorScheme: "dark" });
  const dark = await color();
  await p.emulateMedia({ colorScheme: "light" });
  assert.notEqual(await color(), dark);
  await p.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { value: {
      writeText: async url => { window.copied = url; },
    } });
  });
  await p.locator("#share-button").click();
  await p.locator("#share-local-copy").click();
  await p.locator("#share-local-copy").getByText("Copied", { exact: true }).waitFor();
  await p.locator("#share-close").click();
  const url = await p.evaluate(() => window.copied);
  assert.equal(new URL(url).origin, new URL(p.url()).origin);
  const other = await f.page();
  await other.goto(url);
  await other.locator("#switch").getByText("KaizoLocke").waitFor();
  await other.reload();
  await other.locator("#switch").getByText("KaizoLocke").waitFor();
  for (const width of [950, 768, 375, 320]) {
    await p.setViewportSize({ width, height: 780 });
    // The sidebar resize listener switches to stacked controls after the viewport changes.
    for (const [id, cutoff] of [["details", 640], ["timeline", 900]]) {
      const orientation = width <= cutoff ? "horizontal" : "vertical";
      await p.locator(`.splitter[aria-controls="${id}"][aria-orientation="${orientation}"]`).waitFor();
    }
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
});

test("roster container queries reflow fields and boxes without changing the viewport", async (t) => {
  const p = await (await fixture(t)).page();
  await p.setViewportSize({width:1440,height:980});
  await p.locator("#add-box").click();
  await p.getByLabel("Box name").fill("Dead");
  await p.getByLabel("Box name").press("Enter");
  await p.locator("#slot").selectOption({label:"Dead"});
  await p.locator('#profile [name="species"]').fill("Eevee");
  await p.locator('#profile [name="species"]').press("Enter");
  const handle = p.getByRole("separator", {name:"Pokémon details"});
  const bounds = selector => p.locator(selector).boundingBox();
  const row = async (one, two) => Math.abs((await bounds(one)).y - (await bounds(two)).y) < 2;
  const first = '#picker [aria-label="Box 1"]';
  const dead = '#picker [aria-label=Dead]';
  for (const wide of [true,false]) {
    await handle.press(wide ? "End" : "Home");
    assert.equal(await row(first,dead),wide);
    assert.equal(await row("#name","#level"),wide);
    const party = await bounds('#picker [data-location=party]');
    assert.equal(party.width > (await bounds(first)).width*1.9,wide);
    assert.ok(await p.locator("#evolve").evaluate(el => el.scrollHeight<=el.clientHeight));
    await p.getByRole("tab",{name:"Battle"}).click();
    assert.ok(Math.abs((await bounds('#profile .moves')).width - (await bounds('#profile')).width) < 2);
    await p.getByRole("tab",{name:"Stats"}).click();
    assert.equal(await row('[name="HP IV"]','[name="SpA IV"]'),wide);
    assert.ok(await p.locator("#details").evaluate(el => el.scrollWidth === el.clientWidth));
    await p.locator("#sheet").click();
    assert.ok(!await row(first,dead));
    await p.locator("#sheet").click();
  }
  await handle.press("End");
  await p.locator(dead + " [data-member=pidgey]").dragTo(p.locator(first + " .slots"));
  await p.locator(first + " [data-member=pidgey]").waitFor();
  await synced(p);
});

test("party sprites stay inside their slots at every panel width", async (t) => {
  const p = await (await fixture(t)).page();
  await p.setViewportSize({ width: 1440, height: 980 });
  const slots = p.locator('#picker [data-location="party"] .slots button');
  assert.ok((await slots.count()) > 0);
  // Step across the container queries for the party row.
  for (let width = 300; width <= 720; width += 20) {
    await p.locator("#details").evaluate((el, width) => {
      el.style.flex = "none";
      el.style.width = width + "px";
      el.style.maxWidth = "none";
    }, width);
    const spill = await slots.evaluateAll((buttons) =>
      buttons.flatMap((b) => {
        const outer = b.getBoundingClientRect(), inner = b.querySelector("img").getBoundingClientRect();
        const inside = inner.top >= outer.top - 0.5 && inner.bottom <= outer.bottom + 0.5 &&
          inner.left >= outer.left - 0.5 && inner.right <= outer.right + 0.5;
        return inside ? [] : [b.dataset.member];
      }),
    );
    assert.deepEqual(spill, [], width + "px");
  }
});

test("boxed Pokémon appear under the team in both image styles, unless hidden", async (t) => {
  const p = await (await fixture(t)).page();
  const hash = (themed) => p.evaluate(async (themed) => {
    const api = window.nuzlocke.v1;
    const theme = themed ? { ...api.themes().current, accent: "#d03838" } : undefined;
    const png = await (await api.png(theme)).arrayBuffer();
    return [...new Uint8Array(await crypto.subtle.digest("SHA-256", png))].join();
  }, themed);
  await p.locator("#picker [data-member]").last().click();
  await p.locator("#slot").selectOption({ label: "Box 1" });
  await synced(p);
  const shown = [await hash(false), await hash(true)];
  await p.getByRole("tab", { name: "Run" }).click();
  await p.locator("#profile [data-flag=hidden]").click();
  await synced(p);
  const hidden = [await hash(false), await hash(true)];
  assert.notEqual(shown[0], hidden[0]);
  assert.notEqual(shown[1], hidden[1]);
});

test("the sidebar button hides whatever scrolls under it", async (t) => {
  const p = await (await fixture(t)).page();
  await p.setViewportSize({ width: 1280, height: 560 });
  const edit = p.locator('[aria-label^="Edit box"]').first();
  await edit.waitFor({ state: "attached" });
  for (const colorScheme of ["light", "dark"]) {
    await p.emulateMedia({ colorScheme });
    const button = await edit.evaluate((pencil) => {
      const toggle = document.querySelector(".panel-toggle");
      const middle = (el) => el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2;
      document.querySelector("#details").scrollTop += middle(pencil) - middle(toggle);
      const [a, b] = [toggle, pencil].map((el) => el.getBoundingClientRect());
      return {
        covers: a.left <= b.left && a.right >= b.right && a.top <= b.top && a.bottom >= b.bottom,
        background: getComputedStyle(toggle).backgroundColor,
      };
    });
    assert.ok(button.covers, colorScheme);
    assert.match(button.background, /^rgb\(/, colorScheme);
  }
});

test("on phones, a synced run shows its dot without a piece of the word", async (t) => {
  const p = await (await fixture(t)).page();
  for (const width of [320, 390, 540]) {
    await p.setViewportSize({ width, height: 780 });
    const seen = await p.locator("#status").evaluate((status) => {
      const word = document.createRange();
      word.selectNodeContents(status);
      const box = status.getBoundingClientRect();
      return { room: box.width, hidden: word.getBoundingClientRect().left >= box.right };
    });
    assert.deepEqual(seen, { room: 6, hidden: true }, `${width}px`);
  }
  await p.setViewportSize({ width: 600, height: 780 });
  assert.ok((await p.locator("#status").boundingBox()).width > 40);
});
