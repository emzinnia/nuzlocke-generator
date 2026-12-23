import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, synced } from "./browser-fixture.mjs";
import { level } from "./team-helpers.mjs";

test("theme follows system, previews changes, cancels and persists locally", async (t) => {
  const p = await (await fixture(t)).page();
  const root = p.locator("html");
  const color = () => root.evaluate((el) => getComputedStyle(el).backgroundColor);
  const open = async () => {
    await p.locator("#menu-button").click();
    await p.locator("#open-settings").click();
  };
  const mode = p.locator("#theme");
  await p.emulateMedia({ colorScheme: "light" });
  const light = await color();
  await p.emulateMedia({ colorScheme: "dark" });
  const dark = await color();
  assert.notEqual(light, dark);
  assert.equal(dark, "rgb(0, 0, 0)");
  for (const selector of ["header", "#result"]) {
    assert.equal(await p.locator(selector).evaluate((el) => getComputedStyle(el).backgroundColor), dark);
  }
  for (const selector of ["#level", "#stop", "#add-pokemon", "#sheet"]) {
    const fill = await p.locator(selector).evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.equal(new Set(fill.match(/\d+/g)).size, 1, selector + " should be neutral");
  }
  await open();
  assert.equal(await mode.inputValue(), "system");
  await mode.selectOption("light");
  assert.equal(await color(), light);
  await p.keyboard.press("Escape");
  await p.waitForFunction(() => document.documentElement.dataset.theme === "system");
  assert.equal(await color(), dark);
  await open();
  await mode.selectOption("light");
  await p.locator('#settings [value="save"]').click();
  await p.reload();
  await synced(p);
  assert.equal(await color(), light);
  await open();
  await mode.selectOption("dark");
  await p.locator('#settings [value="close"]').click();
  await p.waitForFunction(() => document.documentElement.dataset.theme === "light");
  assert.equal(await color(), light);
  await open();
  await mode.selectOption("system");
  await p.locator('#settings [value="save"]').click();
  await p.reload();
  await synced(p);
  assert.equal(await color(), dark);
  assert.equal(await p.locator("ol li").count(), 1);
});

test("native game selects keep a chevron inset, keyboard navigation and stable widths", async (t) => {
  const p = await (await fixture(t)).page();
  await p.locator("#game-version").click();
  const gen = p.getByRole("combobox", { name: "Filter by generation" });
  const sort = p.getByRole("combobox", { name: "Sort games" });
  for (const field of [gen, sort]) {
    const info = await field.evaluate((el) => {
      const style = getComputedStyle(el);
      return [
        style.appearance,
        style.paddingInlineEnd,
        getComputedStyle(el, "::picker-icon").width,
      ];
    });
    assert.deepEqual(info, ["base-select", "9px", "16px"]);
  }
  const width = async () =>
    Promise.all([gen, sort].map(async (field) => (await field.boundingBox()).width));
  const before = await width();
  await gen.focus();
  await p.keyboard.press("Space");
  await p.keyboard.press("ArrowDown");
  await p.keyboard.press("Enter");
  assert.equal(await gen.inputValue(), "1");
  assert.equal(await p.locator("#game-results button").count(), 4);
  await sort.selectOption("latest");
  await gen.selectOption("8");
  assert.deepEqual(await width(), before);
  await p.emulateMedia({ forcedColors: "active" });
  assert.equal(await sort.evaluate((el) => getComputedStyle(el).appearance), "auto");
  await p.emulateMedia({ forcedColors: "none" });
  await p.setViewportSize({ width: 320, height: 720 });
  assert.ok(await p.locator("#game-tools").evaluate((el) => el.scrollWidth <= el.clientWidth));
});

test("component preview renders both themes and keeps its controls independent", async (t) => {
  const p = await (await fixture(t)).page();
  await p.goto(new URL("/ui/", p.url()).href);
  const panels = p.locator("section");
  assert.equal(await panels.count(), 2);
  const colors = await panels.evaluateAll((els) =>
    els.map((el) => getComputedStyle(el).backgroundColor),
  );
  assert.notEqual(colors[0], colors[1]);
  const required = panels.first().getByRole("combobox", { name: "Required" });
  await required.selectOption("Johto");
  assert.equal(await required.getAttribute("aria-invalid"), "false");
  assert.equal(await panels.last().getByRole("combobox", { name: "Required" }).inputValue(), "");
  await panels.first().getByRole("button", { name: "Reset" }).click();
  assert.equal(await required.getAttribute("aria-invalid"), "true");
  for (const width of [1080, 390, 320]) {
    await p.setViewportSize({ width, height: 780 });
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
});

test("game selection carries its color, readable text and matching icons across themes", async (t) => {
  const { games } = await import("../src/games.ts");
  const { contrastRatio, mix } = await import("../src/utils/color.ts");
  const p = await (await fixture(t)).page();
  async function check(selector, game, hover = false) {
    const button = p.locator(selector);
    if (hover) await button.hover();
    else await p.mouse.move(0, 0);
    const [fill, ink, icon, edge, surface, mascot] = await button.evaluate((el) => {
      const style = getComputedStyle(el);
      const after = getComputedStyle(el, "::after");
      const ctx = document.createElement("canvas").getContext("2d");
      function hex(css) {
        ctx.fillStyle = css;
        ctx.fillRect(0, 0, 1, 1);
        return "#" + Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3))
          .map((c) => c.toString(16).padStart(2, "0")).join("");
      }
      return [
        style.backgroundColor, style.color,
        el.hasAttribute("aria-current") ? after.borderRightColor : after.backgroundColor,
        style.borderColor, getComputedStyle(el.closest("dialog") ?? document.documentElement).backgroundColor,
        getComputedStyle(el.querySelector(".mascot")).backgroundColor,
      ].map(hex);
    });
    if (selector === "#game-version") {
      assert.equal(mascot, games[game].color);
      assert.equal(fill, mix(surface, mascot, hover ? 0.20 : 0.12));
    } else if (!hover) assert.equal(fill, games[game].color);
    else assert.notEqual(fill, games[game].color);
    assert.ok(contrastRatio(fill, ink) >= 4.5);
    assert.equal(icon, ink);
    assert.ok(contrastRatio(edge, surface) >= 3);
  }
  for (const colorScheme of ["light", "dark"]) {
    await p.emulateMedia({ colorScheme });
    await p.locator("#menu-button").click();
    await p.locator("#new-run").click();
    await p.locator('[data-game="yellow"]:visible').click();
    await check("#chosen-game", "yellow");
    await p.locator("#cancel-run").click();
    for (const game of ["red", "yellow", "black", "white", "violet"]) {
      await p.locator("#game-version").click();
      await p.locator(`#game-results [data-game="${game}"]`).click();
      await synced(p);
      await check("#game-version", game);
      await check("#game-version", game, true);
      await p.locator("#game-version").click();
      await p.locator("#game-sort").selectOption("name");
      await check("#game-results [aria-current]", game);
      await p.keyboard.press("Escape");
    }
  }
});

test("editor controls and all version tints keep readable contrast in both themes", async (t) => {
  const { games } = await import("../src/games.ts");
  const { contrastRatio } = await import("../src/utils/color.ts");
  const p = await (await fixture(t)).page();
  await p.locator("#stop").selectOption("Brock");
  for (const colorScheme of ["light", "dark"]) {
    await p.emulateMedia({ colorScheme });
    const { controls, versions, surface } = await p.evaluate((colors) => {
      const ctx = document.createElement("canvas").getContext("2d");
      function hex(css) {
        ctx.fillStyle = css;
        ctx.fillRect(0, 0, 1, 1);
        return "#" + Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3))
          .map((c) => c.toString(16).padStart(2, "0")).join("");
      }
      function read(el) {
        const css = getComputedStyle(el);
        return [css.backgroundColor, css.color, css.borderColor].map(hex);
      }
      const controls = ["#menu-button", "#share-button", "#add-pokemon", "#sheet", "#evolve",
        "#level", "#stop", "#fight"].map((s) => read(document.querySelector(s)));
      const game = document.querySelector("#game-version");
      const original = game.style.getPropertyValue("--game");
      const versions = colors.map((color) => {
        game.style.setProperty("--game", color);
        return read(game);
      });
      game.style.setProperty("--game", original);
      return { controls, versions, surface: read(document.documentElement)[0] };
    }, Object.values(games).map((game) => game.color));
    for (const [fill, ink] of [...controls, ...versions])
      assert.ok(contrastRatio(fill, ink) >= 4.5, colorScheme + " " + fill + " / " + ink);
    for (const [, , edge] of versions) assert.ok(contrastRatio(edge, surface) >= 3);
    assert.equal(controls[2][0], controls[7][0]);
    assert.notEqual(controls[2][0], controls[3][0]);
  }
});

test("header theme choices follow Settings, sync across tabs and fit mobile", async (t) => {
  const p = await (await fixture(t)).page();
  const popup = p.waitForEvent("popup");
  await p.evaluate(() => { window.open(location.href, "_blank"); });
  const other = await popup;
  await synced(other);
  const trigger = p.locator("#theme-button");
  const options = p.locator("#theme-options");
  const selected = (theme) => options.getByRole("button", { name: theme, pressed: true });
  await trigger.press("Enter");
  await selected("System").waitFor();
  await p.keyboard.press("Tab");
  await p.keyboard.press("Enter");
  await other.getByRole("button", { name: "Theme · Light" }).waitFor();
  assert.ok(await options.isHidden());
  assert.equal(await p.locator("#theme").inputValue(), "light");
  await p.reload();
  await synced(p);
  await p.setViewportSize({ width: 320, height: 700 });
  await trigger.click();
  await selected("Light").waitFor();
  assert.ok(await options.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return rect.left >= 0 && rect.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth;
  }));
  await options.getByRole("button", { name: "Dark" }).click();
  await other.getByRole("button", { name: "Theme · Dark" }).waitFor();
  await p.locator("#menu-button").click();
  await p.locator("#open-settings").click();
  assert.equal(await p.locator("#theme").inputValue(), "dark");
  await p.locator("#theme").selectOption("light");
  await p.keyboard.press("Escape");
  await trigger.click();
  await selected("Dark").waitFor();
  await options.getByRole("button", { name: "System" }).click();
  await other.getByRole("button", { name: "Theme · System" }).waitFor();
  assert.equal(await p.evaluate(() => localStorage.getItem("nuzlocke-theme")), null);
  await p.emulateMedia({ colorScheme: "dark" });
  assert.equal(await p.locator("html").evaluate((el) => getComputedStyle(el).backgroundColor), "rgb(0, 0, 0)");
});
