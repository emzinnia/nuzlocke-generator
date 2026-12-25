import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./browser-fixture.mjs";

const chosen = (p) => p.locator('#picker button[data-member][aria-pressed="true"]').getAttribute("data-label");
const order = (p) => p.locator("#picker button[data-member]").evaluateAll((all) => all.map((b) => b.dataset.label));

test("single keys step through, reorder, move and delete Pokémon", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const names = await order(p);
  await p.locator("#picker button[data-member]").first().click();
  await p.keyboard.press("k");
  assert.equal(await chosen(p), names[1]);
  await p.keyboard.press("j");
  await p.keyboard.press("j");
  assert.equal(await chosen(p), names.at(-1), "it wraps round");
  await p.keyboard.press("k");

  await p.keyboard.press("Shift+K");
  await p.waitForFunction((n) => document.querySelector("#picker button[data-member]").dataset.label === n, names[1]);
  await p.keyboard.press("Shift+J");
  await p.waitForFunction((n) => document.querySelector("#picker button[data-member]").dataset.label === n, names[0]);
  const place = () => p.evaluate((n) => { const m = window.nuzlocke.v1.get().members.find((x) => x.name === n); return m.slot ? "party" : (m.box ?? "0"); }, names[0]);
  await p.keyboard.press("d");
  assert.equal(await place(), "0");
  await p.keyboard.press("u");
  assert.equal(await place(), "party");

  // Holding it down can't confirm. A second press does.
  const count = await p.evaluate(() => window.nuzlocke.v1.get().members.length);
  await p.keyboard.down("Backspace");
  await p.keyboard.down("Backspace");
  await p.keyboard.up("Backspace");
  await p.getByRole("button", { name: "Confirm delete" }).waitFor();
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.get().members.length), count);
  await p.keyboard.press("Backspace");
  await p.waitForFunction((n) => window.nuzlocke.v1.get().members.length === n - 1, count);

  // Typing is only typing.
  await p.keyboard.press("/");
  await p.keyboard.type("jkn?");
  assert.equal(await p.locator("#roster-search input").inputValue(), "jkn?");
  assert.equal(await p.locator("dialog[open]").count(), 0);
});

test("keys open dialogs, and can be changed, turned off and reset", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  await p.locator("#picker button[data-member]").first().click();
  await p.keyboard.press("a");
  await p.locator("#areas[open]").waitFor();
  await p.keyboard.press("n");
  assert.equal(await p.locator("dialog[open]").count(), 1, "nothing opens over a dialog");
  await p.keyboard.press("Escape");
  await p.keyboard.press("?");
  const dialog = p.getByRole("dialog", { name: "Keyboard shortcuts" });
  const next = dialog.getByRole("button", { name: /^Next Pokémon: .*Change key$/ });
  await next.click();
  await p.keyboard.press("ArrowDown");
  await dialog.getByText("That key is already used").waitFor();
  await p.keyboard.press("j");
  await dialog.getByText("Previous Pokémon no longer has a key.").waitFor();
  assert.equal(await next.textContent(), "J");
  await dialog.getByRole("button", { name: /^Areas: / }).click();
  await dialog.getByRole("button", { name: "Turn off Areas" }).click();
  // Escape cancels the change, not the dialog.
  await next.click();
  await p.keyboard.press("Escape");
  assert(await dialog.isVisible());
  await p.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  const names = await order(p);
  await p.keyboard.press("a");
  assert.equal(await p.locator("dialog[open]").count(), 0);
  await p.keyboard.press("j");
  assert.equal(await chosen(p), names[1]);

  await p.reload();
  await p.locator("canvas").waitFor();
  const list = await p.evaluate(() => Object.fromEntries(window.nuzlocke.v1.shortcuts().map((s) => [s.id, s.key])));
  assert.deepEqual([list.next, list.previous, list.areas, list.search], ["J", "", "", "/"]);
  const refused = await p.evaluate(() => [{ next: "J" }, { nope: "X" }, { next: "Enter" }, { next: "x" }].map((keys) => {
    try { window.nuzlocke.v1.shortcuts(keys); return ""; } catch (e) { return e.message; }
  }));
  assert.deepEqual(refused, ["Two shortcuts share a key.", "Unknown shortcut: nope", "Unusable key for next.", "Unusable key for next."]);
  await p.locator("[popovertarget=menu]").click();
  await p.getByRole("button", { name: "Keyboard shortcuts", exact: true }).click();
  await dialog.getByRole("button", { name: "Reset all" }).click();
  assert.equal(await next.textContent(), "K");
  assert.equal(await p.evaluate(() => localStorage.getItem("nuzlocke-shortcuts")), null);
});

test("keys that edit do nothing for a viewer or with no run open", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.locator("#picker button[data-member]").first().click();
  const team = () => p.evaluate(() => JSON.stringify(window.nuzlocke.v1.get().members));
  const before = await team();
  const lock = (on) => p.evaluate((value) => { document.querySelector("#details").inert = value; }, on);
  await lock(true);
  for (const key of ["n", "d", "Shift+K", "m", "/", "Backspace", "Backspace"]) await p.keyboard.press(key);
  assert.equal(await team(), before);
  await lock(false);

  await p.evaluate(() => window.nuzlocke.v1.command({ action: "delete" }));
  await p.locator("#empty").waitFor();
  for (const key of ["j", "u", "Shift+J", "Backspace", "/", "h", "t", "a", "m", "n", "Shift+D", "Shift+M"]) await p.keyboard.press(key);
  assert.equal(await p.locator("dialog[open]").count(), 0);
  assert.deepEqual(errors, []);
  await p.keyboard.press("Shift+N");
  await p.locator("dialog[open]").waitFor();
});
