import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, synced } from "./browser-fixture.mjs";

test("built-in rules take your own wording, and one reset clears everything", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const other = await f.page();
  await p.evaluate(() => window.nuzlocke.v1.create({ title: "Rules", game: "emerald" }));
  await p.waitForFunction(() => window.nuzlocke.v1.get().title === "Rules");
  await p.getByRole("tab", { name: "Game" }).click();
  const reset = p.getByRole("button", { name: "Reset all rules" });
  assert.equal(await reset.isVisible(), false);
  const usual = "Fainted Pokémon retire";
  const reword = async (from, to, key) => {
    await p.locator("#rule-options .rule", { hasText: from }).getByRole("button", { name: "Reword rule" }).click();
    const field = p.getByRole("textbox", { name: "Wording" });
    assert.equal(await field.inputValue(), from);
    await field.fill(to);
    await field.press(key);
    await field.waitFor({ state: "detached" });
  };
  await reword(usual, "Never mind", "Escape");
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.get().rules?.wording), undefined);
  await reword(usual, "Fainted <b>Pokémon</b> are released", "Enter");
  const box = p.getByRole("checkbox", { name: "Fainted <b>Pokémon</b> are released" });
  assert(await box.isChecked());
  assert.equal(await p.locator("#ruleset-package option:checked").textContent(), "Classic Nuzlocke (edited)");
  // The rule is still the same switch.
  await box.uncheck();
  assert(!(await p.evaluate(() => window.nuzlocke.v1.get().rules.enabled)).includes("faint"));
  await p.locator("#new-rule").fill("No gifts");
  await p.locator("#new-rule").press("Enter");
  await synced(p);
  const id = await p.evaluate(() => window.nuzlocke.v1.get().id);
  await other.waitForFunction((id) => window.nuzlocke.v1.get(id)?.rules?.notes === "No gifts", id);
  assert.equal(await other.evaluate((id) => window.nuzlocke.v1.get(id).rules.wording.faint, id), "Fainted <b>Pokémon</b> are released");

  await reset.click();
  await p.getByRole("checkbox", { name: usual }).waitFor();
  assert.equal(await p.locator("#custom-rules input").count(), 0);
  assert.equal(await reset.isVisible(), false);
  await p.locator("#undo").click();
  await box.waitFor();
  assert.equal(await p.locator("#custom-rules input").count(), 1);
  // Blank text goes back to the usual wording.
  await reword("Fainted <b>Pokémon</b> are released", "", "Enter");
  await p.getByRole("checkbox", { name: usual }).waitFor();
  // One click resets even while a rule is being typed, though saving it moves the button.
  await p.locator("#new-rule").click();
  await p.keyboard.type("No items");
  await reset.click();
  await p.waitForFunction(() => window.nuzlocke.v1.get().rules.notes === "");
  await p.locator("#undo").click();
  await p.waitForFunction(() => window.nuzlocke.v1.get().rules.notes.endsWith("No items"));
});
