import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, synced } from "./browser-fixture.mjs";

test("a pasted Showdown team previews, joins the party and spills into a box", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.evaluate(() => window.nuzlocke.v1.command({ action: "remove", member: "geodude" }));
  await p.locator("#add-pokemon").click();
  await p.getByRole("button", { name: "Paste a Showdown team…" }).click();
  const dialog = p.getByRole("dialog", { name: "Showdown team" });
  const add = dialog.locator("[type=submit]");
  assert.equal(await add.isDisabled(), true);
  await dialog.getByLabel("Team text").fill("Sprout (Bulbasaur) (F) @ Leftovers\nLevel: 14\n- Vine Whip\n\nMew\n\nNobody");
  await dialog.getByText("Sprout (Bulbasaur)").waitFor();
  await dialog.getByText("“Nobody” was skipped.").waitFor();
  await dialog.getByText("A full party sends the rest").waitFor();
  await add.click();
  assert.equal(await p.locator("#name").inputValue(), "Sprout");
  await synced(p);
  const members = await p.evaluate(() => window.nuzlocke.v1.get().members.slice(-2).map((m) => [m.species, m.level, m.slot, m.details?.item ?? null]));
  assert.deepEqual(members, [["Bulbasaur", 14, 6, "Leftovers"], ["Mew", 100, 0, null]]);
  const text = await p.evaluate(() => window.nuzlocke.v1.writeTeam());
  assert.match(text, /Sprout \(Bulbasaur\) \(F\) @ Leftovers\nLevel: 14\n- Vine Whip$/);
  assert.equal((await p.evaluate((x) => window.nuzlocke.v1.readTeam(x), text)).pokemon.length, 6);
  await p.locator("header #undo").click();
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.get().members.length), 6);
  // Copying works with clipboard access, and falls back to selected text without it.
  await p.locator("#add-pokemon").click();
  await p.locator("#open-showdown").click();
  await p.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(Error("denied")); });
  await dialog.getByRole("button", { name: "Copy my party" }).click();
  await p.waitForFunction(() => /Pip \(Pidgey\)/.test(document.querySelector("#showdown textarea").value));
  assert.deepEqual(errors, []);
});
