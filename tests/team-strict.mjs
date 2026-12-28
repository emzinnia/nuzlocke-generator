import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, synced } from "./browser-fixture.mjs";

test("Red strict mode filters the editor offline, syncs, and preserves hidden values for custom games", async (t) => {
  const f = await fixture(t, { quickCatch: true });
  const a = await f.page(),
    b = await f.page();
  const control = (page, key) => page.locator('#profile [name="' + key + '"]');
  const edit = async (input, text) => {
    await input.fill(text);
    await input.press("Enter");
  };
  await a.click("#profile-tab-1");
  await edit(control(a, "ability"), "Keen Eye");
  await b.click("#profile-tab-1");
  await b.waitForFunction(() => document.querySelector('[name="ability"]').value === "Keen Eye");
  await a.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await a.context().setOffline(true);
  await a.getByText("Offline", { exact: true }).waitFor();
  await a.click("#game-tab");
  await a.check("#strict-mode");
  await a.getByText("Exp. All", { exact: true }).waitFor();
  assert.ok(await a.getByText("Allow extra shiny catches").isHidden());
  await a.getByText("Offline · saved here").waitFor();
  await a.reload();
  await a.waitForFunction(() => window.nuzlocke?.v1.get().strict === true);
  await a.click("#roster-tab");
  assert.equal(await a.evaluate(() => window.nuzlocke.v1.roster().species.length), 151);
  assert.ok(await control(a, "species").isVisible());
  for (const field of ["shiny", "alpha", "form", "type1"])
    assert.ok(await control(a, field).isHidden());
  await edit(control(a, "species"), "Seedot");
  assert.equal(await control(a, "species").inputValue(), "Pidgey");
  await a.click("#profile-tab-1");
  for (const field of ["ability", "item", "nature", "teraType"])
    assert.ok(await control(a, field).isHidden());
  const moves = a.locator("#move-input");
  await moves.fill("Gu");
  await a.getByRole("option", { name: /Gust/ }).waitFor();
  await moves.fill("Flame");
  assert.ok(await a.getByRole("option", { name: /Flamethrower/ }).isHidden());
  await edit(moves, "Flamethrower");
  await a.getByText(/can’t learn Flamethrower/).waitFor();
  await edit(moves, "Gust, Fly");
  assert.deepEqual(await a.locator(".move-name-button").allTextContents(), ["Gust", "Fly"]);
  await a.click("#profile-tab-2");
  assert.ok(await control(a, "SpD Stat").isHidden());
  await a.getByText("Special", { exact: true }).waitFor();
  for (const [stat, value] of [
    ["Atk", "15"],
    ["Def", "12"],
    ["Spe", "3"],
    ["SpA", "0"],
  ])
    await edit(control(a, stat + " IV"), value);
  assert.equal(await control(a, "HP IV").inputValue(), "10");
  assert.equal(await control(a, "HP IV").isEditable(), false);
  await edit(control(a, "Atk IV"), "16");
  assert.equal(await control(a, "Atk IV").inputValue(), "15");
  await a.context().setOffline(false);
  await synced(a);
  await control(b, "ability").waitFor({ state: "hidden" });
  await b.getByRole("button", { name: "Edit Fly", exact: true }).waitFor();
  await a.click("#add-pokemon");
  const popup = a.locator("#pokemon-dialog");
  await popup.getByRole("searchbox", { name: "Search Pokémon" }).fill("Seedot");
  await popup.getByText("No Pokémon found").waitFor();
  assert.ok(await a.locator("#custom-species").isHidden());
  await popup.getByRole("searchbox", { name: "Search Pokémon" }).fill("Eevee");
  await popup.getByRole("button", { name: "Eevee" }).click();
  await a.click("#evolve");
  assert.equal(await a.locator("#evolutions button").count(), 3);
  await a.keyboard.press("Escape");
  await synced(a);
  await a.evaluate(() =>
    window.nuzlocke.v1.command({
      action: "game",
      game: "red",
      customGame: { name: "Radical Red", gen: 9 },
    }),
  );
  await control(b, "ability").waitFor();
  assert.equal(await control(b, "ability").inputValue(), "Keen Eye");
  await b.click("#game-tab");
  assert.ok(await b.locator("#strict-mode").isHidden());
  assert.ok(await b.evaluate(() => window.nuzlocke.v1.roster().species.length > 151));
});

test("enabling strict mode while a collaborator is offline offers a way to discard incompatible edits", async (t) => {
  const f = await fixture(t);
  const a = await f.page(),
    b = await f.page();
  await b.context().setOffline(true);
  await b.getByText("Offline", { exact: true }).waitFor();
  await b.evaluate(() => {
    const api = window.nuzlocke.v1;
    const { id } = api.command({ action: "add", species: "Seedot" });
    api.command({ action: "set", member: id, field: "name", value: "Acorn" });
  });
  await b.getByText("Offline · saved here").waitFor();
  await a.click("#game-tab");
  await a.check("#strict-mode");
  await synced(a);
  await b.context().setOffline(false);
  await b
    .locator("#conflict")
    .getByText(/Strict mode/)
    .waitFor();
  assert.ok(await b.locator("#mine").isHidden());
  await b.click("#theirs");
  await synced(b);
  assert.equal(await b.evaluate(() => window.nuzlocke.v1.get().members.length), 6);
});

test("strict mode shows each game's own fields, forms and labels offline", async (t) => {
  const p = await (await fixture(t)).page();
  const control = (key) => p.locator('#profile [name="' + key + '"]');
  const edit = async (key, text) => {
    await control(key).fill(text);
    await control(key).press("Enter");
  };
  const start = async (game, species) => {
    const id = await p.evaluate(([game, species]) => {
      const api = window.nuzlocke.v1;
      const { run } = api.create({ game, guided: true, strict: true, title: game });
      api.command({ action: "add", species, level: 20 });
      return run.id;
    }, [game, species]);
    await p.waitForFunction((id) => window.nuzlocke.v1.get().id === id, id);
    await control("species").and(p.locator(":not(:disabled)")).waitFor({ state: "attached" });
  };
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();

  await start("crystal", "Eevee");
  await p.click("#profile-tab-2");
  await p.getByLabel("Special DV").waitFor();
  for (const [stat, value] of [["Atk", "15"], ["Def", "12"], ["Spe", "3"], ["SpA", "9"]]) await edit(stat + " IV", value);
  assert.equal(await control("HP IV").inputValue(), "11");
  assert.equal(await control("SpD IV").inputValue(), "9");
  assert.equal(await control("SpD IV").isEditable(), false);
  assert.ok(await control("SpD Stat").isEditable());
  await p.click("#profile-tab-1");
  assert.ok(await control("item").isVisible());
  assert.ok(await control("ability").isHidden());

  await start("sun", "Vulpix");
  await p.click("#profile-tab-1");
  await control("ability").fill("S");
  await p.getByRole("option", { name: "Drought" }).waitFor({ state: "hidden" });
  await control("ability").fill("");
  await p.click("#profile-tab-0");
  await edit("form", "Alolan");
  await p.click("#profile-tab-1");
  await edit("ability", "Flash Fire");
  await p.getByText("Vulpix can’t have Flash Fire in Sun.").waitFor();
  await edit("ability", "Snow Cloak");
  const moves = p.locator("#move-input");
  await moves.fill("Freeze");
  await p.getByRole("option", { name: /Freeze-Dry/ }).waitFor();
  await moves.fill("Ember");
  await moves.press("Enter");
  await p.getByText("Vulpix (Alolan) can’t learn Ember in Sun.").waitFor();
  await p.click("#profile-tab-2");
  assert.ok(await control("SpD IV").isEditable());
  assert.equal(await p.getByLabel("Special DV").count(), 0);
  await p.click("#game-tab");
  await p.getByText("Only show options available in Sun.").waitFor();
  assert.ok(await p.locator("#strict-mode").isChecked());

  await start("legends-arceus", "Rowlet");
  await p.click("#profile-tab-1");
  for (const key of ["ability", "item"]) assert.ok(await control(key).isHidden());
  await p.click("#profile-tab-2");
  await p.getByLabel("Atk Effort level").waitFor();
});
