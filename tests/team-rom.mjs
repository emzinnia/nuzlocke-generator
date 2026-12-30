import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fixture, synced } from "./browser-fixture.mjs";
import { cartridge, offsets } from "./gba-fixture.mjs";
import { inspectGameRom } from "../src/rom/integration.ts";

const file = (b) => ({ name: "never-shared-123.gba", mimeType: "application/octet-stream", buffer: Buffer.from(b) });

async function reader(t) {
  const p = await (await fixture(t, { quickCatch: true })).page();
  await p.setViewportSize({ width: 360, height: 760 });
  await p.click("#menu-button");
  await p.click("#new-run");
  await p.click("#open-definition");
  await p.click("#definition-rom > details > summary");
  return { p, input: p.locator("#definition-cartridge"), info: p.locator(".rom-read-status") };
}

test("a local GBA file previews offline, matches the JS API and sends only the edited game on sync", async t => {
  const { p, input, info } = await reader(t);
  await p.waitForFunction(() => !!navigator.serviceWorker.controller);
  const writes = [];
  p.on("request", r => {
    if (r.method() !== "GET") writes.push([r.url(), r.postDataBuffer()?.length]);
  });
  const b = cartridge();
  const expected = await inspectGameRom(b);
  await p.context().setOffline(true);
  await p.evaluate(() => {
    document.querySelector("#definition-cartridge").addEventListener("change", e => {
      const f = e.target.files[0];
      window.localResult = f.arrayBuffer().then(data => window.nuzlocke.v1.readGameRom(new Uint8Array(data)));
    }, { capture: true, once: true });
  });
  await input.setInputFiles(file(b));
  await p.locator("#definition-preview h3").waitFor();
  assert.deepEqual(await p.evaluate(() => window.localResult), expected);
  await info.locator("summary").click();
  assert.ok((await info.innerText()).includes(expected.fingerprint));
  const widths = await p.locator(".definition-body").evaluate(e => [e.clientWidth, e.scrollWidth]);
  assert.ok(widths[1] <= widths[0] + 1);
  await p.click("#definition-build");
  const root = p.locator("#definition-maker");
  await root.getByLabel("Game name").fill("Moonlight Emerald");
  await root.getByRole("button", { name: "Pokédex", exact: true }).click();
  assert.equal(await root.getByLabel("Types", { exact: true }).first().inputValue(), "Water, Ice");
  await root.getByRole("button", { name: "Preview game" }).click();
  const [download] = await Promise.all([p.waitForEvent("download"), p.click("#definition-export")]);
  const text = await readFile(await download.path(), "utf8");
  const def = JSON.parse(text);
  assert.ok(!text.includes("never-shared") && !text.includes(expected.fingerprint));
  assert.deepEqual(def.dex, expected.definition.dex);
  assert.equal(def.name, "Moonlight Emerald");
  assert.deepEqual(writes, []);
  await p.click("#definition-apply");
  await p.click("#confirm-run");
  await p.waitForFunction(() => window.nuzlocke.v1.get()?.customGame?.name === "Moonlight Emerald");
  await p.context().setOffline(false);
  await synced(p);
  await p.reload();
  await synced(p);
  assert.deepEqual(await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    return [api.gameDefinition(), api.catchMoves({ species: "Mudkip", level: 5 })];
  }), [def, ["Tackle", "Ice Beam"]]);
  assert.ok(writes.every(([, length]) => !length || length < 1048576));
});

test("GBA errors clear the old selection and obsolete reads cannot overwrite newer choices", async t => {
  const { p, input, info } = await reader(t);
  await p.click("#definition-example");
  await input.setInputFiles(file([1, 2, 3]));
  assert.match(await info.innerText(), /16–32 MiB/);
  assert.ok(await p.locator("#definition-apply").isDisabled());
  await p.getByText("Optional table offsets", { exact: true }).click();
  const moves = p.locator("#definition-rom").getByLabel("Level moves");
  await moves.fill("address");
  const b = file(cartridge("BPRE"));
  await input.setInputFiles(b);
  assert.match(await info.innerText(), /decimal or hex/);
  await moves.fill("0x" + offsets.levels.toString(16));
  await p.locator("#definition-rom").getByLabel("Evolutions").fill("off");
  await input.setInputFiles(b);
  await p.locator("#definition-preview h3").waitFor();
  assert.match(await info.innerText(), /FireRed layout/);
  assert.equal(await info.locator(".rom-warning").count(), 0);
  const mon = JSON.parse(await p.locator("#definition-json textarea").inputValue()).dex.species[0];
  assert.ok(mon.levelMoves && !mon.evolutions);
  await p.evaluate(() => {
    const f = new File([new ArrayBuffer(16 << 20)], "pending.gba");
    f.arrayBuffer = () => new Promise(resolve => { window.finishRead = () => resolve(new ArrayBuffer(10)); });
    const dt = new DataTransfer();
    dt.items.add(f);
    const el = document.querySelector("#definition-cartridge");
    el.files = dt.files;
    el.dispatchEvent(new Event("change"));
  });
  assert.match(await info.innerText(), /Checking/);
  await p.click("#definition-dex-example");
  await p.evaluate(() => window.finishRead());
  assert.equal(await info.textContent(), "");
  assert.match(await p.locator("#definition-preview h3").innerText(), /Prism Isles/);
  assert.ok(await p.locator("#definition-rom button").isEnabled());
});

test("a ROM or patch match remembers just the chosen game, works offline and can be forgotten", async t => {
  const { p } = await reader(t);
  await p.waitForFunction(() => !!navigator.serviceWorker.controller);
  const writes = [];
  p.on("request", r => { if (r.method() !== "GET") writes.push(r.url()); });
  await p.context().setOffline(true);
  await p.click("#definition-example");
  const block = p.locator("#definition-match");
  await block.locator("details > summary").first().click();
  const patch = file([1, 2, 3, 4]);
  const input = p.locator("#build-file");
  await input.setInputFiles(patch);
  await block.getByText("No exact match").waitFor();
  await block.getByLabel("Game and edition").selectOption("0");
  await block.getByRole("button", { name: "Remember on this device" }).click();
  await block.getByText("Remembered on this device", { exact: true }).waitFor();
  assert.ok(await block.evaluate(b => b.scrollWidth <= b.clientWidth + 1));
  const result = await p.evaluate(async () => {
    const api = window.nuzlocke.v1;
    const [row] = await api.rememberedGameBuilds();
    row.choice.customGame.name = "Changed";
    const { fingerprint, remembered } = await api.matchGameBuild(Uint8Array.of(1, 2, 3, 4));
    const errors = [];
    for (const [hash, game] of [
      [fingerprint, { game: "emerald" }],
      ["a".repeat(64), { game: "oops" }],
      ["a".repeat(64), { game: "red", trainer: "player" }],
      ["a".repeat(64), { game: "odyssey", customGame: { name: "Custom", gen: 3 } }],
      ["bad", { game: "red" }],
      [api.catalog().gameDefinitions.romReader.gameBuilds[0].fingerprint, { game: "odyssey" }],
    ]) {
      try { await api.rememberGameBuild(hash, game); } catch (e) { errors.push(e.status); }
    }
    return [fingerprint, remembered.customGame.name, errors, (await api.rememberedGameBuilds()).length];
  });
  assert.deepEqual(result.slice(1), ["Quartz Coast", [409, 422, 400, 422, 422, 409], 1]);
  await input.setInputFiles(file([1, 2, 3, 5]));
  await block.getByText("No exact match").waitFor();
  assert.equal(await block.getByText(/Use Quartz/).count(), 0);
  await input.setInputFiles({ ...patch, name: "renamed.ips" });
  await block.getByRole("button", { name: /Use Quartz Coast/ }).waitFor();
  assert.deepEqual(writes, []);
  await block.getByRole("button", { name: /Use Quartz Coast/ }).click();
  await p.locator('#starters [value="mudkip"]').click();
  await p.click("#confirm-run");
  await p.waitForFunction(() => window.nuzlocke.v1.get()?.customGame?.name === "Quartz Coast");
  await p.context().setOffline(false);
  await synced(p);
  await p.reload();
  await synced(p);
  const publicData = await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    return JSON.stringify([api.get(), api.gameDefinition(), api.gameProfile()]) + new TextDecoder().decode(api.exportRun());
  });
  assert.ok(!publicData.includes(result[0]) && !publicData.includes("never-shared") && !publicData.includes("renamed.ips"));
  await p.click("#menu-button");
  await p.click("#new-run");
  await p.click("#open-definition");
  await block.locator("details > summary").first().click();
  await block.getByRole("button", { name: "Remembered files" }).click();
  await block.getByText(/Quartz Coast/).waitFor();
  await block.getByRole("button", { name: "Forget" }).click();
  await block.getByText("No files remembered here.").waitFor();
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.rememberedGameBuilds()), []);
  // The result of a previous, slow file read must not replace a newer draft.
  await p.evaluate(() => {
    const data = new DataTransfer();
    const f = new File(["old"], "old.ips");
    f.arrayBuffer = () => new Promise(resolve => { window.finishMatch = () => resolve(new ArrayBuffer(4)); });
    data.items.add(f);
    const input = document.querySelector("#build-file");
    input.files = data.files;
    input.dispatchEvent(new Event("change"));
  });
  await p.click("#definition-dex-example");
  await p.evaluate(() => window.finishMatch());
  assert.equal(await block.locator(".build-result").textContent(), "");
  assert.equal(await p.locator("#definition-preview h3").innerText(), "Prism Isles");
});
