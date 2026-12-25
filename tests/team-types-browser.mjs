import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, synced } from "./browser-fixture.mjs";

test("team types previews a swap and only saves it when asked", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.evaluate(() => window.nuzlocke.v1.command({ action: "add", species: "Lapras", level: 20, destination: "0" }));
  const party = () => p.evaluate(() => window.nuzlocke.v1.get().members.filter((m) => m.slot).sort((a, b) => a.slot - b.slot).map((m) => m.species));
  const before = await party();
  await p.locator("#team-types").click();
  const dialog = p.getByRole("dialog", { name: "Team types" });
  await dialog.locator("tbody tr").first().waitFor();
  assert.equal(await dialog.locator("tbody tr").count(), 15);
  const save = dialog.locator(".primary");
  assert.equal(await save.isDisabled(), true);
  assert.equal(await dialog.getByRole("button", { name: "Bring in Lapras" }).isDisabled(), true);
  await dialog.getByRole("button", { name: "Take out Rocky" }).click();
  await dialog.getByRole("button", { name: "Bring in Lapras" }).click();
  assert.ok(await dialog.locator(".better, .worse").count());
  assert.deepEqual(await party(), before);
  await dialog.getByRole("button", { name: "Reset" }).click();
  assert.equal(await save.isDisabled(), true);
  await dialog.getByRole("button", { name: "Take out Rocky" }).click();
  await dialog.getByRole("button", { name: "Bring in Lapras" }).click();
  await save.click();
  await synced(p);
  assert.deepEqual(await party(), before.map((s) => (s === "Geodude" ? "Lapras" : s)));
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.types().then((r) => r.members.at(-1).species)), "Lapras");
  // The party can still fold, and edits made elsewhere show up while this is open.
  assert.equal(await p.locator('[data-location="party"]').evaluate((d) => d.open), true);
  await p.locator("#team-types").click();
  await p.evaluate(() => window.nuzlocke.v1.command({ action: "set", member: "pidgey", field: "slot", value: 0 }));
  await p.waitForFunction(() => document.querySelectorAll("#team-types-dialog .team-row")[0].children.length === 5);
  assert.deepEqual(errors, []);
});
