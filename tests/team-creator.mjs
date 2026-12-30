import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fixture, synced } from "./browser-fixture.mjs";

async function builder(t, width = 375) {
  const p = await (await fixture(t, { quickCatch: true })).page();
  await p.setViewportSize({ width, height: 790 });
  await p.click("#menu-button");
  await p.click("#new-run");
  await p.click("#open-definition");
  const root = p.locator("#definition-maker");
  const press = (name) => root.getByRole("button", { name, exact: true }).click();
  const field = (name) => root.getByLabel(name, { exact: true }).first();
  const fill = (name, s) => field(name).fill(s);
  const fits = async () => {
    for (const selector of ["#game-definition", "#definition-maker", ".maker-pane"]) {
      const [w, content] = await p.locator(selector).evaluate(node => [node.clientWidth, node.scrollWidth]);
      assert.ok(content <= w + 1, selector + " is " + content + " inside " + w);
    }
  };
  const download = async () => {
    const [file] = await Promise.all([p.waitForEvent("download"), p.click("#definition-export")]);
    const draft = JSON.parse(await readFile(await file.path(), "utf8"));
    assert.equal(file.suggestedFilename(), draft.id + ".game.json");
    return draft;
  };
  return { p, root, press, field, fill, fits, download };
}

test("game builder on a phone makes a route, validates rates and keeps renamed areas in a map and team", async t => {
  const { p, root, press, field, fill, fits, download } = await builder(t);
  await p.click("#definition-build");
  await fill("Game name", "Coral Bay");
  assert.equal(await field("Game ID").inputValue(), "coral-bay");
  await press("+ Starter");
  await fill("Pokémon", "Mudkip");
  await press("Route");
  await press("+ Area");
  await fill("Area name", "Harbor");
  await fill("Pokémon", "Zigzagoon");
  await fill("Levels", "2–5");
  await fill("Rate (%)", "60");
  await press("Preview game");
  assert.match(await root.locator(".maker-error").innerText(), /100%/);
  await fits();
  await fill("Rate (%)", "100");
  assert.ok(await root.locator(".maker-error").isHidden());
  await press("+ Trainer");
  await fill("Trainer", "Marin");
  await field("Location").selectOption("Harbor");
  await fill("Badge", "Tide");
  await field("Double battle").check();
  await fill("Pokémon", "Wingull");
  await fill("Moves", "Wing Attack, Surf");
  await press("+ Opponent");
  await root.getByLabel("Pokémon", { exact: true }).last().fill("Lotad");
  await press("Move opponent 2 up");
  await fits();
  await press("Maps");
  await press("+ Map");
  await fill("Map name", "The inlet");
  await press("+ Pin");
  const board = root.locator(".maker-map");
  await board.click({ position: { x: 10, y: 10 } });
  assert.equal(await field("X").inputValue(), "0");
  assert.equal(await field("Y").inputValue(), "0");
  await fits();
  await press("Route");
  await fill("Area name", "");
  await fill("Area name", "Ferry Port");
  await press("Preview game");
  const result = await download();
  assert.equal(result.schema, 1);
  assert.deepEqual(result.steps[0].encounters[0].levels, [2, 3, 4, 5]);
  assert.equal(result.steps[1].area, "Ferry Port");
  assert.equal(result.steps[1].double, true);
  assert.deepEqual(result.steps[1].team.map(m => m.species), ["Lotad", "Wingull"]);
  assert.deepEqual(result.maps[0].places, [{ area: "Ferry Port", x: 0, y: 0 }]);
  await p.click("#definition-apply");
  await p.click("#starters [value=mudkip]");
  await p.click("#confirm-run");
  await synced(p);
  await p.reload();
  await synced(p);
  assert.deepEqual(await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    return [api.gameDefinition(), api.guide().cap, api.guide().next];
  }), [result, 10, "Ferry Port"]);
});

test("game builder makes a manual Pokédex with custom stats, abilities, learnsets, types and matchups offline", async t => {
  const { p, root, press, field, fill, fits, download } = await builder(t, 360);
  await p.waitForFunction(() => !!navigator.serviceWorker.controller);
  await p.context().setOffline(true);
  await p.click("#definition-build");
  await fill("Game name", "Daybreak");
  await field("Based on").selectOption("platinum");
  await press("Types");
  await press("+ Type");
  await fill("Type name", "Light");
  await press("+ Matchup");
  await fill("Attack", "Light");
  await fill("Defense", "Dark");
  await fits();
  await press("Moves");
  await press("+ Move");
  await fill("Name", "Flashbeam");
  await fill("Type", "Light");
  await field("Category").selectOption("Special");
  await fill("Power", "80");
  await fill("Extra items", "Flash Stone, Light Stone");
  await press("Pokédex");
  await press("+ Pokémon");
  await fill("Species", "Leaflit");
  await fill("Types", "Grass, Light");
  await fill("Abilities", "Chlorophyll");
  assert.ok(await field("HP").isHidden());
  await field("Set all six base stats").check();
  for (const key of ["HP", "Attack", "Defense", "Sp. Atk", "Sp. Def", "Speed"]) await fill(key, "50");
  await root.getByLabel("Replace inherited list").first().check();
  await press("+ Level move");
  await fill("Move name", "Flashbeam");
  await root.getByLabel("Replace inherited list").last().check();
  await press("+ Evolution");
  await fill("Pokémon", "Leafeon");
  await fill("Requirement", "Light Stone");
  await fits();
  await press("Preview game");
  const def = await download();
  assert.equal(def.schema, 2);
  assert.deepEqual(def.dex.items, ["Flash Stone", "Light Stone"]);
  assert.deepEqual(def.dex.matchups, [{ attack: "Light", defense: "Dark", factor: 2 }]);
  assert.deepEqual(def.dex.species[0].evolutions, [{ species: "Leafeon", method: "Light Stone" }]);
  await p.click("#definition-apply");
  assert.ok(await p.locator("#starter-field").isHidden());
  await p.click("#confirm-run");
  await p.waitForFunction(() => window.nuzlocke.v1.get()?.customGame?.name === "Daybreak");
  const snapshot = () => p.evaluate(() => {
    const a = window.nuzlocke.v1;
    return [a.get().members.length, a.gameDefinition(), a.catchMoves({ species: "Leaflit", level: 5 })];
  });
  assert.deepEqual(await snapshot(), [0, def, ["Flashbeam"]]);
  await p.context().setOffline(false);
  await synced(p);
  await p.reload();
  await synced(p);
  assert.deepEqual(await snapshot(), [0, def, ["Flashbeam"]]);
});

test("game builder preserves unedited data across every section and keeps cancelled edits out of the preview", async t => {
  const { p, root, press, fill, fits, download } = await builder(t, 1366);
  for (const [key, id] of [["example", "#definition-example"], ["dexExample", "#definition-dex-example"]]) {
    const def = await p.evaluate(key => window.nuzlocke.v1.catalog().gameDefinitions[key], key);
    await p.click(id);
    await p.click("#definition-build");
    for (const section of ["Game", "Route", "Maps", "Pokédex", "Types", "Moves"]) {
      await press(section);
      await fits();
    }
    await press("Preview game");
    assert.deepEqual(await download(), def);
    await p.click("#definition-build");
    await fill("Game name", "Discard");
    await p.keyboard.press("Escape");
    assert.ok(await root.getByText("Discard draft").isVisible());
    await press("Keep editing");
    await press("Cancel");
    await press("Discard draft");
    assert.deepEqual(await download(), def);
  }
});
