import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fixture, synced } from "./browser-fixture.mjs";

test("a run is exported for v1 as a file or text, and pasted back as a new run", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  await p.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ title: "Round trip", game: "emerald" });
    api.command({ action: "add", species: "Ralts", level: 5, name: "Ivy" });
  });
  await p.waitForFunction(() => window.nuzlocke.v1.get().title === "Round trip");
  await synced(p);
  const menu = async (name) => {
    await p.locator("[popovertarget=menu]").click();
    await p.getByRole("button", { name, exact: true }).click();
  };
  await menu("Export for v1…");
  const out = p.getByRole("dialog", { name: "Export for v1" });
  await out.getByText("The image style is v1’s own.").waitFor();
  const text = await out.getByRole("textbox").inputValue();
  assert.equal(text, (await p.evaluate(() => window.nuzlocke.v1.writeV1())).text);
  await out.getByRole("button", { name: "Copy" }).click();
  await out.getByRole("button", { name: "Copied" }).waitFor();
  assert.equal(await p.evaluate(() => navigator.clipboard.readText()), text);
  const [file] = await Promise.all([p.waitForEvent("download"), out.getByRole("button", { name: "Download nuzlocke.json" }).click()]);
  assert.equal(file.suggestedFilename(), "nuzlocke.json");
  assert.equal(await readFile(await file.path(), "utf8"), text);

  const before = await p.evaluate(() => window.nuzlocke.v1.list().length);
  await menu("Paste a v1 save…");
  const paste = p.getByRole("dialog", { name: "Paste a v1 save" });
  const go = paste.getByRole("button", { name: "Continue" });
  assert(await go.isDisabled());
  await paste.getByRole("textbox").fill(text.slice(0, -40));
  await go.click();
  await paste.getByRole("alert").getByText("Check that you copied all of it").waitFor();
  await paste.getByRole("textbox").fill(text);
  assert.equal(await paste.getByRole("alert").count(), 0);
  await go.click();
  await p.getByRole("button", { name: "Import 1 run" }).click();
  await p.waitForFunction((n) => window.nuzlocke.v1.list().length === n + 1, before);
  assert.deepEqual(await p.evaluate(() => [window.nuzlocke.v1.get().title, window.nuzlocke.v1.get().members[0].name]), ["Round trip", "Ivy"]);
});
