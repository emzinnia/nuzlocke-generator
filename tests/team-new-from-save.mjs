import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fixture, synced } from "./browser-fixture.mjs";
import { createRun } from "../src/library.ts";
import { encodeSave } from "../src/save.ts";

const v1 = JSON.stringify({
  game: { name: "FireRed", customName: "" },
  pokemon: [{ id: "00000000-0000-4000-8000-000000000001", species: "Pidgey", nickname: "Pip", status: "Team", level: 12 }],
  style: {},
});
const v2 = () => Buffer.from(encodeSave(createRun({ action: "create", id: crypto.randomUUID(), title: "Older run", game: "emerald" })));
const drop = (p, name, bytes) =>
  p.evaluateHandle(([name, bytes]) => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array(bytes)], name));
    return data;
  }, [name, [...bytes]]);

test("New Nuzlocke starts a run from a v1, v2 or game save", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const picker = p.getByRole("dialog", { name: "Choose a game" });
  const begin = async () => {
    await p.locator("#menu-button").click();
    await p.locator("#new-run").click();
    await picker.waitFor();
  };
  const title = () => p.evaluate(() => window.nuzlocke.v1.get().title);
  const count = () => p.evaluate(() => window.nuzlocke.v1.list().length);
  const before = await count();

  // v1, chosen with the button. Closing the import leaves nothing behind.
  await begin();
  const choosing = p.waitForEvent("filechooser");
  await picker.getByRole("button", { name: "Upload a save…" }).click();
  await (await choosing).setFiles({ name: "nuzlocke.json", mimeType: "application/json", buffer: Buffer.from(v1) });
  const old = p.getByRole("dialog", { name: "Import from the original generator" });
  await old.waitFor();
  assert.equal(await picker.isVisible(), false);
  assert(await old.evaluate((d) => d.contains(document.activeElement)));
  await p.keyboard.press("Escape");
  assert.equal(await count(), before);

  // The same file, dropped, with a name that says nothing about it.
  await begin();
  const file = await drop(p, "backup.txt", Buffer.from(v1));
  await picker.dispatchEvent("dragover", { dataTransfer: file });
  assert.equal(await picker.locator("[data-over]").count(), 1);
  await picker.dispatchEvent("drop", { dataTransfer: file });
  await old.getByRole("button", { name: "Import 1 run" }).click();
  await p.waitForFunction(() => window.nuzlocke.v1.get().members.some((m) => m.name === "Pip" && m.level === 12));
  assert.equal(await p.locator("#game-version").innerText(), "FireRed");

  // An unreadable file leaves the games to choose from.
  await begin();
  assert.equal(await picker.locator("[data-over]").count(), 0);
  await picker.dispatchEvent("drop", { dataTransfer: await drop(p, "photo.nuz", Buffer.from("nope")) });
  await p.getByRole("dialog", { name: "Save file error" }).getByRole("button", { name: "Close" }).click();
  assert(await picker.isVisible());
  // Then a v2 one works.
  await picker.locator("input[type=file]").setInputFiles({ name: "older.nuz", mimeType: "application/octet-stream", buffer: v2() });
  const portable = p.getByRole("dialog", { name: "Import Nuzlocke" });
  await portable.getByText("Emerald", { exact: true }).waitFor();
  assert.equal(await portable.locator(".save-totals").innerText(), "0 in party · 6 in boxes");
  assert.equal(await portable.locator(".save-party").count(), 0);
  await portable.getByRole("button", { name: "Import" }).click();
  await p.waitForFunction(() => window.nuzlocke.v1.get().title === "Older run");
  assert.equal(await title(), "Older run");
  await synced(p);
  assert.equal(await count(), before + 2);

  // A game's own save becomes a new run, even with a run of that game open.
  await p.evaluate(() => window.nuzlocke.v1.create({ title: "Open one", game: "red" }));
  await p.waitForFunction(() => window.nuzlocke.v1.get().title === "Open one");
  await begin();
  await picker.locator("input[type=file]").setInputFiles({ name: "red.sav", mimeType: "application/octet-stream", buffer: gunzipSync(readFileSync(new URL("./game-saves/red.sav.gz", import.meta.url))) });
  const game = p.getByRole("dialog", { name: "Import a game save" });
  await game.waitFor();
  assert.equal(await game.locator("#game-save-mode").isVisible(), false);
  await game.getByRole("button", { name: "Cancel" }).click();

  // Changing the open run's game has no upload.
  await p.locator("#game-version").click();
  await picker.waitFor();
  assert.equal(await picker.getByRole("button", { name: "Upload a save…" }).isVisible(), false);
});
