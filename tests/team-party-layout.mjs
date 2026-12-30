import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fixture, synced } from "./browser-fixture.mjs";
import { exampleLayout, exampleSample } from "../src/rom/layout.mjs";

const file = (b, name = "private-records.sav") => ({ name, mimeType: "application/octet-stream", buffer: Buffer.from(b) });
async function layoutPage(t) {
  const app = await fixture(t);
  const p = await app.page();
  await p.setViewportSize({ width: 360, height: 760 });
  await p.evaluate(() => window.nuzlocke.v1.create({ game: "emerald", customGame: { name: "Coast", gen: 4 } }));
  await synced(p);
  await p.click("#game-tab");
  await p.click("#connect-game");
  const d = p.locator("#tracking");
  const button = name => d.getByRole("button", { name, exact: true });
  await button("Layout").click();
  return { d, p, button, app };
}

test("a custom save layout can be cloned, repaired and shared without sample bytes offline", async t => {
  const { p, d, button } = await layoutPage(t);
  await p.waitForFunction(() => !!navigator.serviceWorker.controller);
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await button("Example").click();
  assert.ok(await button("Review changes").isDisabled());
  await d.getByText("Decoded bytes", { exact: true }).click();
  assert.match(await d.locator(".layout-preview table").innerText(), /16 01/);
  await button("Duplicate").click();
  await d.getByLabel("Game name", { exact: true }).fill("Coast");
  await d.getByText("Pokémon fields", { exact: true }).click();
  const level = d.getByLabel("Level offset", { exact: true });
  await level.fill("8");
  const bytes = exampleSample();
  // This build moved the level from byte 3 to byte 7 and no longer stores HP.
  for (const at of [8, 16, 64]) { bytes[at + 7] = bytes[at + 3]; bytes[at + 3] = 0; }
  const sample = d.getByLabel("Sample bytes");
  await sample.setInputFiles(file(bytes));
  await d.getByText(/level offset must be/).waitFor();
  assert.ok(await button("Review changes").isDisabled());
  await level.fill("0x07");
  await d.getByLabel("HP offset", { exact: true }).fill("");
  await d.getByLabel("Max HP offset", { exact: true }).fill("");
  await button("Preview bytes").click();
  await d.locator(".layout-party").waitFor();
  assert.match(await d.locator(".layout-party").innerText(), /Lv. 8/);
  assert.ok(await d.evaluate(e => e.scrollWidth <= e.clientWidth + 1));
  const [result] = await Promise.all([p.waitForEvent("download"), button("Download layout").click()]);
  const saved = JSON.parse(await readFile(await result.path(), "utf8"));
  const expected = exampleLayout();
  expected.name = "Coast";
  expected.fields.level.at = 7;
  delete expected.fields.hp;
  delete expected.fields.maxHp;
  assert.deepEqual(saved, expected);
  await button("Start blank").click();
  const upload = d.getByLabel("Layout JSON");
  await upload.setInputFiles(file(JSON.stringify({ ...saved, script: "bad" }), "bad.json"));
  await d.getByText(/Unknown layout field/).waitFor();
  await upload.setInputFiles(file(JSON.stringify(saved), "coast.json"));
  await p.waitForFunction(() => document.querySelector('[aria-label="File size in bytes"]').value === "72");
  await sample.setInputFiles(file(bytes));
  await d.locator(".layout-party").waitFor();
  const check = await p.evaluate(([b, layout]) => {
    const t = window.nuzlocke.v1.tracking;
    const preview = t.readLayout(Uint8Array.from(b), t.checkLayout(layout));
    return [preview.frame.party[0].level, t.state().connected, window.nuzlocke.v1.get().members.length];
  }, [[...bytes], saved]);
  assert.deepEqual(check, [8, false, 0]);
  await button("Review changes").click();
  await button("Apply changes").click();
  await button("Choose next sample…").waitFor();
  await p.context().setOffline(false);
  await synced(p);
  await p.reload();
  await synced(p);
  assert.deepEqual(await p.evaluate(() => {
    const r = window.nuzlocke.v1.get();
    return [r.members.map(m => [m.species, m.level, m.slot]), JSON.stringify(r).includes("private-records"),
      JSON.stringify(r).includes("layout-7-"), window.nuzlocke.v1.tracking.state().connected];
  }), [[["Mudkip", 8, 1], ["Lotad", 6, 2], ["Wingull", 4, 0]], false, false, false]);
});

test("a bad custom sample leaves the party unchanged and an HP drop is always reviewed", async t => {
  const { p, d, button } = await layoutPage(t);
  await button("Example").click();
  const bytes = exampleSample();
  await d.getByLabel("Sample bytes").setInputFiles(file(bytes));
  await button("Review changes").click();
  await button("Apply changes").click();
  const next = d.getByLabel("Next sample");
  await next.setInputFiles(file(bytes.slice(1)));
  await d.getByText(/Expected exactly 72 bytes/).waitFor();
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.get().members[0].level), 8);
  bytes[11] = 11;
  bytes[12] = 0;
  await next.setInputFiles(file(bytes));
  await d.getByText(/Observed at 0 HP/).waitFor();
  assert.equal(await d.locator(".tracking-loss input[type=checkbox]").isChecked(), false);
  await button("Apply changes").click();
  await synced(p);
  assert.deepEqual(await p.evaluate(() => {
    const a = window.nuzlocke.v1;
    return [a.get().members[0].level, a.tracking.state().losses];
  }), [11, 0]);
  await button("Disconnect").click();
  await button("Layout").waitFor();
});
