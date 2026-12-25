import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, synced } from "./browser-fixture.mjs";

test("custom types and moves color the editor, join its suggestions and reach other tabs", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const other = await f.page();
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ title: "Types", game: "firered" });
    api.command({ action: "add", species: "Clefairy", level: 5, name: "Luna" });
  });
  await p.waitForFunction(() => window.nuzlocke.v1.get().members.some((m) => m.name === "Luna"));
  await p.getByRole("tab", { name: "Game" }).click();
  await p.getByRole("button", { name: "Types and moves…" }).click();
  const dialog = p.getByRole("dialog", { name: "Types and moves" });
  await dialog.getByRole("textbox", { name: "New type", exact: true }).fill("Cosmic");
  await dialog.getByLabel("Color of the new type").fill("#123456");
  await dialog.getByRole("button", { name: "Add type" }).click();
  await dialog.getByLabel("Color of Cosmic").waitFor();
  await dialog.getByRole("textbox", { name: "New type", exact: true }).fill("cosmic");
  await dialog.getByRole("button", { name: "Add type" }).click();
  await dialog.getByText("Cosmic is already here.").waitFor();
  await dialog.getByRole("combobox", { name: "New move", exact: true }).fill("Star Fall");
  await dialog.getByLabel("Type of the new move").selectOption("Cosmic");
  await dialog.getByRole("button", { name: "Add move" }).click();
  await dialog.getByLabel("Type of Star Fall").waitFor();
  assert.deepEqual(await p.evaluate(() => { const { types, moves } = window.nuzlocke.v1.customTypes(); return [types, moves]; }), [[{ name: "Cosmic", color: "#123456" }], [{ name: "Star Fall", type: "Cosmic" }]]);
  await dialog.getByRole("button", { name: "Close" }).click();

  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    const { id } = api.get().members.find((m) => m.name === "Luna");
    api.command({ action: "set", member: id, field: "type1", value: "Cosmic" });
    api.command({ action: "set", member: id, field: "move1", value: "Star Fall" });
  });
  await synced(p);
  await p.getByRole("tab", { name: "Pokémon" }).click();
  await p.locator('#picker button[data-label="Luna"]').click();
  const color = (page, name) => page.locator(`[data-tint="${name}"]`).evaluateAll((all) => [...new Set(all.map((n) => n.style.getPropertyValue("--type")))]);
  assert.deepEqual(await color(p, "Cosmic"), ["#123456"]);
  const chip = p.locator(".move-chip", { hasText: "Star Fall" });
  assert.equal(await chip.evaluate((n) => n.style.getPropertyValue("--type")), "#123456");

  // A new color reaches what's already on screen, here and elsewhere.
  await p.evaluate(() => window.nuzlocke.v1.command({ action: "trainer", key: "types", value: "Cosmic #654321" }));
  assert.deepEqual(await color(p, "Cosmic"), ["#654321"]);
  await p.evaluate(() => window.nuzlocke.v1.command({ action: "trainer", key: "moveTypes", value: "Star Fall | Fire" }));
  assert.equal(await chip.evaluate((n) => n.style.getPropertyValue("--type")), "#eb683a");
  await synced(p);
  await other.evaluate(() => { const api = window.nuzlocke.v1; api.open(api.list().find((r) => r.title === "Types").id); });
  await other.waitForFunction(() => window.nuzlocke.v1.customTypes().types[0]?.color === "#654321");
});
