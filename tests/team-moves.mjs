import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, synced } from "./browser-fixture.mjs";
import { card } from "./team-helpers.mjs";

test("Pokémon flags use full clickable labels and offline icons across tabs and themes", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  for (const [tab, keys] of [
    ["Info", ["shiny", "alpha"]],
    ["Met", ["gift", "egg"]],
    ["Run", ["mvp", "hidden"]],
  ]) {
    await p.getByRole("tab", { name: tab, exact: true }).click();
    for (const key of keys) {
      const flag = p.locator('#profile [data-flag="' + key + '"]');
      const input = flag.getByRole("checkbox");
      await flag
        .locator("svg, img")
        .evaluate((el) => (el instanceof HTMLImageElement ? el.decode() : true));
      const color = () => flag.evaluate((el) => getComputedStyle(el).backgroundColor);
      const before = await color();
      await flag.click({ position: { x: 12, y: 16 } });
      assert.ok(await input.isChecked());
      assert.notEqual(await color(), before);
      await input.press("Space");
      assert.ok(!(await input.isChecked()));
    }
  }
  await p.emulateMedia({ colorScheme: "dark" });
  await p.setViewportSize({ width: 320, height: 740 });
  assert.ok(await p.locator("#details").evaluate((el) => el.scrollWidth <= el.clientWidth));
  await p.locator("#style-tab").click();
  await p.locator('[aria-controls="card-group-Pokémon"]').click();
  await p.locator("#card-groups [data-flag=alpha]").click();
  assert.ok(await p.locator("#card-groups input[value=alpha]").isChecked());
  // Every field in every group is a card with its own icon, and each sprite loads.
  assert.deepEqual(
    await p.locator("#card-groups label").evaluateAll((labels) =>
      labels.filter((l) => !l.classList.contains("flag") || !l.querySelector("svg, img")).map((l) => l.textContent),
    ),
    [],
  );
  assert.equal(await p.locator("#card-groups .flag").count(), 35);
  await p.locator('[aria-controls="card-group-Met"]').click();
  await p.locator("#card-groups [data-flag=ball] img").evaluate((img) => img.decode());
  await p.locator("#card-groups [data-flag=ball]").click();
  assert.ok(await p.locator("#card-groups input[value=ball]").isChecked());
});

test("Move tags paste, reorder across rows, edit, remove and persist beyond four moves", async (t) => {
  const p = await (await fixture(t)).page();
  const input = p.locator("#move-input");
  const tags = p.locator(".move-name-button");
  const battle = () => p.getByRole("tab", { name: "Battle" }).click();
  await battle();
  await p.setViewportSize({ width: 320, height: 720 });
  await input.focus();
  await input.evaluate((el) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", "Gust\nSurf\nThunderbolt\nEmber\nNight Slash\nIce Beam");
    el.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData, cancelable: true, bubbles: true }),
    );
  });
  assert.equal(await input.inputValue(), "");
  assert.deepEqual(await tags.allTextContents(), [
    "Gust",
    "Surf",
    "Thunderbolt",
    "Ember",
    "Night Slash",
    "Ice Beam",
  ]);
  await tags.first().dragTo(tags.nth(2));
  assert.deepEqual(await tags.allTextContents(), [
    "Surf",
    "Thunderbolt",
    "Gust",
    "Ember",
    "Night Slash",
    "Ice Beam",
  ]);
  await tags.nth(2).press("Alt+ArrowLeft");
  await p.getByRole("button", { name: "Remove Ember" }).click();
  await tags.nth(2).click();
  assert.equal(await input.inputValue(), "Thunderbolt");
  await input.fill("Solar Flicker");
  await input.press("Enter");
  await input.press("Backspace");
  assert.ok(await tags.last().evaluate((el) => el === document.activeElement));
  await p.keyboard.press("Delete");
  assert.deepEqual(await tags.allTextContents(), ["Surf", "Gust", "Solar Flicker", "Night Slash"]);
  await input.fill("Ice Beam");
  await input.press("Enter");
  await synced(p);
  await p.reload();
  await synced(p);
  await battle();
  assert.deepEqual(await tags.allTextContents(), [
    "Surf",
    "Gust",
    "Solar Flicker",
    "Night Slash",
    "Ice Beam",
  ]);
  assert.ok(await p.locator("#details").evaluate((el) => el.scrollWidth <= el.clientWidth));
});

test("Move spelling and type follow a game switch in tags, autocomplete and Analysis offline", async (t) => {
  const p = await (await fixture(t)).page();
  const game = async (id) => {
    await p.locator("#game-version").click();
    await p.locator('#game-results [data-game="' + id + '"]').click();
  };
  const tab = (name) => p.getByRole("tab", { name, exact: true }).click();
  const input = p.locator("#move-input");
  const option = (name) => p.getByRole("option", { name, exact: true });
  const tags = p.locator(".move-name-button");
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await game("black");
  await tab("Info");
  await p.locator('#profile [name="species"]').fill("Clefairy");
  await option("Clefairy").click();
  assert.equal(await p.locator("#member-types").innerText(), "Normal");
  await tab("Battle");
  await input.fill("Charm");
  assert.equal(await option("Charm").getAttribute("aria-description"), "Normal");
  await option("Charm").click();
  await input.fill("feint");
  await option("Faint Attack").click();
  await input.fill("Vice Grip, Custom Spark");
  await input.press("Enter");
  const color = () =>
    tags.first().evaluate((el) => el.parentElement.style.getPropertyValue("--type"));
  const normal = await color();
  assert.match(await tags.first().getAttribute("data-tooltip"), /^Normal/);
  assert.deepEqual(await tags.allTextContents(), [
    "Charm",
    "Faint Attack",
    "ViceGrip",
    "Custom Spark",
  ]);
  await game("x");
  assert.equal(await p.locator("#member-types").innerText(), "Fairy");
  assert.notEqual(await color(), normal);
  assert.match(await tags.first().getAttribute("data-tooltip"), /^Fairy/);
  assert.deepEqual(await tags.allTextContents(), [
    "Charm",
    "Feint Attack",
    "Vice Grip",
    "Custom Spark",
  ]);
  await input.fill("faint");
  assert.equal(await option("Feint Attack").getAttribute("aria-description"), "Dark");
  await input.press("Escape");
  await input.press("Escape");
  await p.locator("#analysis").click();
  await p.getByLabel("Opponent team").selectOption("");
  for (const [i, name] of ["Charm", "Faint Attack"].entries()) {
    const slot = p.getByLabel("Their move " + (i + 1));
    await slot.fill(name);
    await slot.press("Escape");
    await slot.press("Enter");
  }
  const foe = p.locator("#match-analysis .move-list").last();
  assert.match(await foe.innerText(), /Fairy/);
  assert.match(await foe.innerText(), /Dark/);
  await p.locator("#match-analysis").getByLabel("Close analysis").click();
  await game("black");
  assert.equal(await color(), normal);
  assert.deepEqual(await tags.allTextContents(), [
    "Charm",
    "Faint Attack",
    "ViceGrip",
    "Custom Spark",
  ]);
});

test("Badges are picked as chips, removed one at a time, and saved as one list", async (t) => {
  const p = await (await fixture(t)).page();
  await p.getByRole("tab", { name: "Run" }).click();
  const entry = p.getByRole("combobox", { name: "Badges" });
  const stored = () => p.evaluate(() => window.nuzlocke.v1.get().members[0].details?.badges ?? "");
  await entry.fill("casc");
  await p.getByRole("option", { name: "Cascade Badge" }).click();
  // Enter takes the best match; a comma works too.
  await entry.fill("boul");
  await entry.press("Enter");
  await entry.fill("thun");
  await entry.press(",");
  assert.equal(await stored(), "Cascade Badge, Boulder Badge, Thunder Badge");
  // A picked badge isn't offered again.
  await entry.fill("casc");
  assert.equal(await p.getByRole("option", { name: "Cascade Badge" }).count(), 0);
  await entry.fill("");
  await p.getByRole("button", { name: "Remove Boulder Badge" }).click();
  assert.equal(await stored(), "Cascade Badge, Thunder Badge");
  await entry.press("Backspace");
  assert.equal(await stored(), "Cascade Badge");
  await synced(p);
  await p.reload();
  await p.getByRole("tab", { name: "Run" }).click();
  assert.deepEqual(await p.locator(".tag-field li span").allTextContents(), ["Cascade Badge"]);
});
