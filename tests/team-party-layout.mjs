import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fixture, synced } from "./browser-fixture.mjs";
import { once } from "node:events";
import { createServer } from "node:http";
import { exampleLayout, exampleMemoryLayout, exampleSample } from "../src/rom/layout.mjs";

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
  // Two explicit selections, even with identical bytes. Layout JSON and previews never count.
  assert.deepEqual(await p.evaluate(async () => (await window.nuzlocke.v1.gameSaveBackups()).map(s => s.fileName)),
    ["private-records.sav", "private-records.sav"]);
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
  await next.setInputFiles(file(bytes.slice(1), "memory.bin"));
  await d.getByText(/Expected exactly 72 bytes/).waitFor();
  assert.equal(await p.evaluate(async () => (await window.nuzlocke.v1.gameSaveBackups()).length), 1);
  await next.setInputFiles(file(bytes.slice(1)));
  await p.waitForFunction(async () => (await window.nuzlocke.v1.gameSaveBackups()).length === 2);
  await d.getByText(/Expected exactly 72 bytes/).waitFor();
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.get().members[0].level), 8);
  bytes[11] = 11;
  bytes[12] = 0;
  await next.setInputFiles(file(bytes));
  await d.getByText(/Observed at 0 HP/).waitFor();
  assert.deepEqual(await p.evaluate(async () => {
    const a = window.nuzlocke.v1;
    const files = await a.gameSaveBackups();
    return [files.map(s => s.size), [...await a.readGameSaveBackup(a.tracking.state().backupId)]];
  }), [[72, 71, 72], [...bytes]]);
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

test("a paired mGBA layout holds each change, recovers after a bad ID and ignores a late response", async t => {
  const { p, d, button } = await layoutPage(t);
  const origin = new URL(p.url()).origin;
  const sample = exampleSample();
  const { source, address, code } = exampleMemoryLayout();
  const packet = () => ({ source, address, code, data: Buffer.from(sample).toString("hex") });
  let reads = 0, token, hold = false, sendLate;
  const server = createServer((req, res) => {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Cache-Control");
    res.setHeader("Access-Control-Allow-Private-Network", "true");
    if (req.method === "OPTIONS") return res.end();
    assert.equal(req.url, "/v1/party");
    assert.equal(req.headers.origin, origin);
    assert.equal(req.headers.authorization, "Bearer " + token);
    assert.equal(req.headers.cookie, undefined);
    // Unused bytes are constantly changing. The first reading is transient.
    sample[7] = ++reads % 256;
    if (reads <= 2) sample[11] = reads === 1 ? 77 : 8;
    const send = () => {
      const body = JSON.stringify(packet());
      res.writeHead(200, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) });
      res.end(body);
    };
    if (hold) sendLate = send;
    else send();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  const port = server.address().port;
  await button("mGBA example").click();
  await d.getByLabel("Data source").selectOption("iwram");
  await button("Set up mGBA").click();
  await d.getByText(/IWRAM start address/).waitFor();
  assert.equal(await button("Download mGBA script").count(), 0);
  await d.getByLabel("Data source").selectOption("ewram");
  await button("Set up mGBA").click();
  await d.getByText(/0x02000100–0x02000147/).waitFor();
  await d.getByLabel("Start address").fill("0x0203fff0");
  assert.equal(await button("Connect mGBA").count(), 0);
  await button("Set up mGBA").click();
  await d.getByText(/past the end of EWRAM/).waitFor();
  await d.getByLabel("Start address").fill(String(address));
  await button("Set up mGBA").click();
  await d.getByLabel("Local port").fill(String(port));
  const [download] = await Promise.all([p.waitForEvent("download"), button("Download mGBA script").click()]);
  assert.equal(download.suggestedFilename(), "nuzlocke-layout.lua");
  const script = await readFile(await download.path(), "utf8");
  token = await d.getByLabel("Pairing code").inputValue();
  assert.ok(script.includes(token) && script.includes("emu:readRange(0x02000100, 72)"));
  const parity = await p.evaluate(async packet => {
    const t = window.nuzlocke.v1.tracking;
    const layout = t.exampleMemoryLayout();
    const { frame, player } = await t.readMGBA(packet, layout);
    return [t.mgbaScript(4567, layout).fileName, frame.party[0].level, player, t.currentLayout()];
  }, packet());
  assert.deepEqual(parity, ["nuzlocke-layout.lua", 8, "7", undefined]);
  await button("Connect mGBA").click();
  await button("Apply changes").waitFor();
  assert.ok(reads >= 3);
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.get().members.length), 0);
  await button("Apply changes").click();
  await synced(p);
  const state = () => p.evaluate(() => {
    const a = window.nuzlocke.v1;
    return [a.get().members[0].level, a.tracking.state().losses, a.tracking.state().connected];
  });
  assert.deepEqual(await state(), [8, 0, true]);
  const chosen = await p.evaluate(token => {
    const api = window.nuzlocke.v1;
    const t = api.tracking;
    t.configure({ automatic: true, deaths: "automatic" });
    const profile = t.currentLayout();
    profile.fields.level.at = 7;
    return [t.currentLayout().fields.level.at, t.state().live.layout, JSON.stringify([api.get(), t.state(), localStorage, sessionStorage]).includes(token)];
  }, token);
  assert.deepEqual(chosen, [3, true, false]);
  sample[10] = 99;
  await d.getByText(/unmapped species ID 99/).waitFor();
  await d.getByText(/Last good party/).waitFor();
  assert.deepEqual(await state(), [8, 0, true]);
  await button("Pause").click();
  sample[10] = 1;
  sample[11] = 10;
  sample[12] = 0;
  await button("Resume").click();
  await d.getByText(/Observed at 0 HP/).waitFor();
  assert.deepEqual(await state(), [8, 0, true]);
  assert.ok(!await d.locator(".tracking-loss input[type=checkbox]").isChecked());
  await button("Apply changes").click();
  await synced(p);
  assert.deepEqual(await state(), [10, 0, true]);
  sample[11] = 12;
  await button("Apply changes").waitFor();
  assert.deepEqual(await state(), [10, 0, true]);
  await button("Apply changes").click();
  await synced(p);
  hold = true;
  for (let i = 0; i < 80 && !sendLate; i++) await p.waitForTimeout(50);
  assert.ok(sendLate);
  await button("Disconnect").click();
  sample[11] = 88;
  sendLate();
  await d.getByLabel("Start address").waitFor();
  assert.equal(await d.getByLabel("Start address").inputValue(), "0x02000100");
  assert.equal(await button("Connect mGBA").count(), 0);
  await p.waitForTimeout(400);
  assert.deepEqual(await state(), [12, undefined, false]);
  await p.reload();
  await synced(p);
  assert.deepEqual(await state(), [12, undefined, false]);
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.get().journal.flatMap(e => e.deaths ?? []).length), 0);
});
