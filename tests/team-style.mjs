import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fixture, synced } from "./browser-fixture.mjs";
import { openLibrary, card, titleRun } from "./team-helpers.mjs";

test("Style controls, custom details, undo and local theme reuse work across runs", async (t) => {
  const p = await (await fixture(t, { quickCatch: true })).page();
  await p.setViewportSize({ width: 320, height: 780 });
  await p.locator("#roster-tab").press("End");
  const panel = p.locator("#style-panel");
  await panel.waitFor();
  assert.equal(await panel.getByLabel("Result preset").inputValue(), "Classic");
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.themes().presets.map(t => t.design)), ["Classic", "Generations", "League", "Journey"]);
  await panel.locator("[name=layout]").selectOption("Rows");
  await panel.locator("[name=art]").selectOption("Illustrations");
  const line = panel.locator("[name=detail]");
  await line.fill("{dex} · {species} · {nature}");
  const layout = panel.locator("[name=layout]");
  await layout.selectOption("Grid");
  await p.locator("header #undo").click();
  assert.equal(await layout.inputValue(), "Rows");
  await p.locator("header #redo").click();
  assert.equal(await layout.inputValue(), "Grid");
  await panel.locator("#save-style").click();
  await panel.getByLabel("Theme name").fill("Forest");
  await panel.locator("#name-style .primary").click();
  const picker = panel.getByLabel("Saved themes");
  assert.equal(await picker.locator("option:checked").innerText(), "Forest");
  assert.ok(await p.locator("#details").evaluate((el) => el.scrollWidth <= el.clientWidth));
  await p.reload();
  await synced(p);
  assert.equal(await panel.locator("[name=art]").inputValue(), "Illustrations");
  await p.locator("#style-tab").click();
  assert.equal(await line.inputValue(), "{dex} · {species} · {nature}");
  await openLibrary(p);
  await p.locator("#create-run").click();
  await p.locator('#game-results [data-game="leafgreen"]').click();
  await p.locator("#starters").getByRole("button", { name: "Bulbasaur" }).click();
  await titleRun(p, "Leaf");
  await p.locator("canvas[data-design=Classic]").waitFor();
  await p.locator("#style-tab").click();
  await picker.selectOption({ label: "Forest" });
  assert.equal(await panel.locator("[name=art]").inputValue(), "Illustrations");
  assert.equal(await line.inputValue(), "{dex} · {species} · {nature}");
  await panel.locator("#remove-style").click();
  await panel.locator("#remove-style").click();
  assert.ok(await picker.isHidden());
  await panel.locator("#reset-style").click();
  assert.equal(await layout.inputValue(), "Grid");
  assert.equal(await panel.locator("[name=art]").inputValue(), "Portraits");
  await openLibrary(p);
  await card(p, "Pokémon Red").locator(".open-run").click();
  await p.locator("#style-tab").click();
  assert.equal(await layout.inputValue(), "Grid");
  assert.equal(await line.inputValue(), "{dex} · {species} · {nature}");
});

test("Result CSS stays isolated and exports the same pixels offline after an evolution", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await p.locator("#style-tab").click();
  await p.locator("#style-panel [name=art]").selectOption("Sprites");
  await p.locator("#style-options summary").click();
  await p.locator("#style-options textarea").fill(`
    #details, header { display:none }
    .result { background: #123456; }
    .pokemon[data-dex="017"][data-species="Pidgeotto"] {background: #ee8844; border:0}
    .pokemon[data-slot="1"] .art {visibility:hidden}
    .name::before {content:"<&>"}
  `);
  await p.waitForFunction(
    () => document.querySelector("canvas").getContext("2d")?.getImageData(0, 0, 1, 1).data[0] === 18,
  );
  assert.ok(await p.locator("header").isVisible());
  await p.locator("#roster-tab").click();
  await p.locator("#evolve").click();
  await p.locator("canvas[aria-label*='Pip']").waitFor();
  await p.waitForFunction(
    () =>
      document.querySelector("canvas").getContext("2d").getImageData(120, 260, 1, 1).data[0] ===
      238,
  );
  await p.locator("#zoom-in").click();
  const [file] = await Promise.all([p.waitForEvent("download"), p.locator("#download").click()]);
  const bytes = await readFile(await file.path());
  assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [1440, 1080]);
  const matches = await p.locator("canvas").evaluate(async (canvas, base64) => {
    const img = new Image();
    img.src = "data:image/png;base64," + base64;
    await img.decode();
    const copy = canvas.cloneNode();
    copy.getContext("2d").drawImage(img, 0, 0);
    return copy.toDataURL() === canvas.toDataURL();
  }, bytes.toString("base64"));
  assert.equal(matches, true);
  await p.locator("#style-tab").click();
  await p.locator("#reset-style").click();
  assert.equal(await p.locator("#style-options textarea").inputValue(), "");
  assert.equal(await p.locator("#style-panel [name=art]").inputValue(), "Portraits");
});

test("Card fields combine across groups, persist, and export all rows at the preview aspect ratio", async (t) => {
  const p = await (await fixture(t)).page();
  const panel = p.locator("#style-panel");
  const canvas = p.locator("canvas");
  const open = async () => p.locator("#style-tab").click();
  const set = async (field, value) => {
    const input = p.locator('#profile [name="' + field + '"]');
    await input.fill(value);
    await input.blur();
  };
  await p.getByRole("tab", { name: "Battle", exact: true }).click();
  await set("ability", "Keen Eye");
  await p.locator("#move-input").fill("Gust");
  await p.locator("#move-input").press("Enter");
  await p.getByRole("tab", { name: "Stats", exact: true }).click();
  await set("HP Stat", "22");
  await p.getByRole("tab", { name: "Run", exact: true }).click();
  await set("notes", "Pip & Fern <team> ".repeat(35).trim());
  await synced(p);
  await open();
  await panel.locator("[name=art]").selectOption("Sprites");
  await panel.locator("#all-fields").click();
  const count = () => panel.locator("#card-groups label input:checked").count();
  assert.equal(await count(), 35);
  assert.ok(await panel.locator("#personal-fields").isVisible());
  const battle = panel.getByRole("checkbox", { name: "All Battle fields" });
  await panel.locator('[aria-controls="card-group-Battle"]').click();
  await panel.getByLabel("Friendship").uncheck();
  assert.ok(await battle.evaluate((el) => el.indeterminate));
  await p.locator("header #undo").click();
  assert.ok(await battle.isChecked());
  await panel.locator("#clear-fields").click();
  assert.equal(await count(), 0);
  assert.ok(await panel.locator("#personal-fields").isHidden());
  await battle.check();
  assert.equal(await count(), 6);
  await panel.locator("#all-fields").click();
  await p.reload();
  await synced(p);
  await open();
  assert.equal(await count(), 35);
  await p.waitForFunction(() => document.querySelector("canvas")?.height > 1400);
  const size = await canvas.evaluate((c) => [c.width, c.height]);
  await p.setViewportSize({ width: 320, height: 800 });
  await panel.locator('[aria-controls="card-group-Run"]').click();
  assert.ok(await p.locator("#details").evaluate((el) => el.scrollWidth <= el.clientWidth));
  const box = await canvas.boundingBox();
  assert.ok(Math.abs((box.width * size[1]) / size[0] - box.height) < 1);
  await p.locator("#zoom-in").click({ clickCount: 9 });
  assert.ok((await canvas.boundingBox()).width > box.width * 3);
  await p.locator("#zoom-reset").click();
  const [file] = await Promise.all([p.waitForEvent("download"), p.locator("#download").click()]);
  const bytes = await readFile(await file.path());
  assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], size);
  assert.ok(
    await canvas.evaluate(
      (c, base64) => c.toDataURL().split(",")[1] === base64,
      bytes.toString("base64"),
    ),
  );
  await panel.locator("#clear-fields").click();
  await p.waitForFunction(() => document.querySelector("canvas")?.height === 1080);
});
