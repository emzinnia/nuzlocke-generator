import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, synced } from "./browser-fixture.mjs";

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const run = (name, species) => ({
  game: { name, customName: "" },
  pokemon: [{ id: id(1), species, nickname: "Pip", status: "Team", level: 12, met: "Route 1", metLevel: 3 }, { id: id(2), species: "Zubat", status: "Dead", level: 8, causeOfDeath: "Crit" }],
  trainer: { badges: [{ name: "Boulder Badge" }] },
  style: {},
});
const file = (state, name = "nuzlocke.json") => ({ name, mimeType: "application/json", buffer: Buffer.from(typeof state === "string" ? state : JSON.stringify(state)) });

test("a v1 backup shows its runs, and imports the chosen ones beside existing ones", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const other = await f.page();
  const before = await p.evaluate(() => window.nuzlocke.v1.list().length);
  const input = p.locator("#save-file");
  const backup = { ...run("FireRed", "Pidgey"), nuzlockes: { currentId: "x", saves: [{ id: "a", data: JSON.stringify(run("Emerald", "Taillow")) }, { id: "b", data: "{oops" }] } };
  await input.setInputFiles(file(backup));
  const dialog = p.getByRole("dialog", { name: "Import from the original generator" });
  await dialog.waitFor();
  assert.equal(await dialog.getByRole("checkbox").count(), 2);
  await dialog.getByText("Run 2 can’t be imported.").waitFor();
  assert.equal(await dialog.getByLabel("Folder").isVisible(), false);
  assert.match(await dialog.innerText(), /1 in party · 1 in boxes/);
  assert.deepEqual(await dialog.locator(".save-slot img").evaluateAll((icons) => icons.map((img) => img.alt)), ["Pidgey", "Taillow"]);
  assert.equal(await dialog.locator(".save-slot .save-level").first().innerText(), "Lv. 12");
  assert.equal(await dialog.locator(".save-badges").first().getByAltText("Boulder Badge", { exact: true }).count(), 1);
  // Each name sits beside its checkbox, inside the dialog.
  assert.ok(await dialog.locator("#v1-runs label").evaluateAll((all) => all.every((l) => {
    const [box, name] = [...l.children].map((c) => c.getBoundingClientRect());
    return box.width < 30 && name.left > box.right && name.right <= l.getBoundingClientRect().right + 1;
  })));
  await dialog.getByText("1 thing to know").first().click();
  await dialog.getByText("starts in v2’s Classic style").first().waitFor();
  await dialog.getByRole("checkbox", { name: /Emerald/ }).uncheck();
  await dialog.getByRole("button", { name: "Import 1 run" }).click();
  await p.waitForFunction(() => window.nuzlocke.v1.get().title === "Pokémon FireRed");
  await synced(p);
  const got = await p.evaluate(() => ({ run: window.nuzlocke.v1.get(), guide: window.nuzlocke.v1.guide(), n: window.nuzlocke.v1.list().length }));
  assert.equal(got.n, before + 1);
  assert.equal(got.run.members[0].name, "Pip");
  assert.equal(got.guide.nextBoss, "Misty");
  // Someone else on the server sees the same run, and it survives a reload.
  await other.waitForFunction((n) => window.nuzlocke.v1.list().length === n, before + 1);
  await p.reload();
  await synced(p);
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.get().journal.length), 3);

  await input.setInputFiles(file('{"pokemon": [{"species": "Pid'));
  await p.locator("#file-error").getByText("cut off").waitFor();
  await p.locator("#file-error button").click();
  // The same reader through the editor API, offline.
  await p.context().setOffline(true);
  const api = await p.evaluate(async (text) => {
    const { runs } = await window.nuzlocke.v1.readV1(text);
    if (runs[0].preview.party[0].species !== "Taillow") throw Error("Wrong v1 preview");
    return window.nuzlocke.v1.importRun(runs[0].file).run.game;
  }, JSON.stringify(run("Emerald", "Taillow")));
  assert.equal(api, "emerald");
});
