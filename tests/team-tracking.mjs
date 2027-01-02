import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fixture, synced } from "./browser-fixture.mjs";
import { goldEggSave } from "./gym-save.mjs";

const bytes = gunzipSync(readFileSync(new URL("./game-saves/yellow.sav.gz", import.meta.url)));
async function prepare(p) {
  const run = await p.evaluate(async (data) => {
    const api = window.nuzlocke.v1;
    window.source = Uint8Array.from(data);
    window.writeSave = async (hp, minutes = 46) => {
      const b = window.source.slice();
      b[0x2f35] = 0;
      b[0x2f36] = hp;
      b[0x2cef] = minutes;
      b[0x3523] = ~b.slice(0x2598, 0x3523).reduce((a, b) => a + b, 0) & 255;
      const stream = await window.handle.createWritable();
      await stream.write(b);
      await stream.close();
    };
    const root = await navigator.storage.getDirectory();
    window.handle = await root.getFileHandle("yellow.sav", { create: true });
    await window.writeSave(24);
    window.showOpenFilePicker = async () => [window.handle];
    const { file } = await api.readGameSave(window.source);
    return api.importRun(file, "Tracking").run;
  }, [...bytes]);
  await synced(p);
  return run;
}

test("the 0 HP egg in a Gold save has no death checkbox and joins the forecast on hatching", async t => {
  const p = await (await fixture(t)).page();
  const id = await p.evaluate(async data => {
    const a = window.nuzlocke.v1;
    const bytes = Uint8Array.from(data);
    const { file } = await a.readGameSave(bytes, { game: "gold" });
    const { run } = a.importRun(file, "Gold");
    await a.tracking.connect(bytes);
    return run.members.find(m => m.slot === 5).id;
  }, [...goldEggSave()]);
  await synced(p);
  await p.click("#game-tab");
  await p.click("#connect-game");
  const panel = p.locator("#tracking");
  const button = name => panel.getByRole("button", { name, exact: true });
  await button("Done").waitFor();
  assert.equal(await panel.locator(".tracking-loss").count(), 0);
  assert.equal(await panel.locator(".tracking-hp").count(), 5);
  await button("Done").click();
  const stats = () => p.evaluate(async id => {
    const a = window.nuzlocke.v1;
    const snapshot = a.tracking.analysisHP();
    const data = await a.analysis({ step: "Falkner", ...snapshot });
    return [data.party.length, snapshot.conditions.party[id]?.hp, a.get().members.find(m => m.id === id).details.egg, a.tracking.state().losses];
  }, id);
  assert.deepEqual(await stats(), [5, undefined, "1", 0]);
  await p.evaluate(data => window.nuzlocke.v1.tracking.connect(Uint8Array.from(data)), [...goldEggSave({ hatched: true, nickname: "FIN", hp: 17 })]);
  await panel.locator(".tracking-changes .save-difference", { hasText: "FIN hatched" }).waitFor();
  await button("Apply changes").click();
  await synced(p);
  assert.equal(await panel.locator(".tracking-hp").count(), 6);
  assert.deepEqual(await stats(), [6, 100, undefined, 0]);
});

test("a skipped save must be reviewed again before copying HP, and a faint never becomes 1 HP", async t => {
  const p = await (await fixture(t)).page();
  await prepare(p);
  const before = await p.evaluate(() => window.nuzlocke.v1.get());
  await p.click("#game-tab");
  await p.click("#connect-game");
  const panel = p.locator("#tracking");
  const button = name => panel.getByRole("button", { name, exact: true });
  const snapshot = () => p.evaluate(() => window.nuzlocke.v1.tracking.analysisHP());
  await p.evaluate(async () => {
    const t = window.nuzlocke.v1.tracking;
    await window.writeSave(11);
    await t.connect(new Uint8Array(await (await window.handle.getFile()).arrayBuffer()));
  });
  await button("Skip").click();
  assert.match((await snapshot()).reason, /Review/);
  await button("Review party").click();
  await button("Done").click();
  const id = before.members.find(m => m.slot === 1).id;
  const { party } = (await snapshot()).conditions;
  assert.equal(party[id].hp, 1100 / 24);
  assert.equal(Object.keys(party).length, 6);
  await p.evaluate(async () => {
    await window.writeSave(0);
    await window.nuzlocke.v1.tracking.connect(new Uint8Array(await (await window.handle.getFile()).arrayBuffer()));
  });
  assert.match((await snapshot()).reason, /Review/);
  await button("Keep alive").click();
  assert.match((await snapshot()).reason, /0 HP/);
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.get()), before);
});

test("PC box loss matches can be split or reset without touching the cartridge run", async (t) => {
  const p = await (await fixture(t)).page();
  const r = await prepare(p);
  await p.click("#game-tab");
  await p.click("#connect-game");
  const before = await p.evaluate(async () => {
    const t = window.nuzlocke.v1.tracking;
    await t.connect(window.source);
    return (await t.refresh({ 12: "Dead" })).pending;
  });
  const d = p.locator("#tracking");
  const openMatches = async () => {
    const panel = d.locator(".tracking-matches");
    if (!await panel.evaluate((el) => el.open)) await panel.locator("summary").click();
  };
  await openMatches();
  await d.getByLabel("Find a Pokémon or location").fill("Charcoal");
  assert.equal(await d.getByLabel("Match Charcoal").count(), 2);
  await d.getByLabel("Match Charcoal · PC Box 12 · row 11", { exact: true }).selectOption("new");
  await d.getByRole("button", { name: "Review matches" }).click();
  await p.waitForFunction((id) => window.nuzlocke.v1.tracking.state().pending?.id !== id, before.id);
  const split = await p.evaluate(() => window.nuzlocke.v1.tracking.state().pending);
  assert.deepEqual(split.added, ["Charcoal"]);
  assert.notEqual(split.candidates[0].member, before.candidates[0].member);
  await openMatches();
  await d.getByRole("button", { name: "Reset to automatic" }).click();
  await d.getByRole("button", { name: "Review matches" }).click();
  await p.waitForFunction((id) => window.nuzlocke.v1.tracking.state().pending?.id !== id, split.id);
  const [same, count] = await p.evaluate(() => {
    const a = window.nuzlocke.v1;
    return [a.tracking.state().pending.candidates[0].member, a.get().members.length];
  });
  assert.equal(same, before.candidates[0].member);
  assert.equal(count, r.members.length);
});

test("Game tracking reviews a cartridge dump, records a confirmed loss offline and syncs one undo", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const run = await prepare(p);
  const other = await f.page();
  await other.waitForFunction((id) => window.nuzlocke.v1.list().some((r) => r.id === id), run.id);
  await other.evaluate((id) => window.nuzlocke.v1.open(id), run.id);
  await p.locator("#game-tab").click();
  await p.locator("#connect-game").click();
  const dialog = p.locator("#tracking");
  const stats = dialog.getByRole("checkbox", { name: /Show hidden stats .*DVs and stat experience/ });
  assert.ok(await stats.isChecked());
  await stats.uncheck();
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.showHiddenStats()), false);
  const [input] = await Promise.all([p.waitForEvent("filechooser"), dialog.getByText("Choose one save…").click()]);
  await input.setFiles({ name: "yellow.sav", mimeType: "application/octet-stream", buffer: bytes });
  await dialog.getByText(/Original saved in this browser/).waitFor();
  assert.deepEqual(await p.evaluate(async () => {
    const api = window.nuzlocke.v1;
    const originals = await api.gameSaveBackups();
    const bytes = await api.readGameSaveBackup(api.tracking.state().backupId);
    return [originals.map(b => b.fileName), bytes.length === window.source.length && bytes.every((b, i) => b === window.source[i])];
  }), [["yellow.sav"], true]);
  await dialog.locator(".tracking-maps summary").click();
  await dialog.getByLabel("PC Box 12", { exact: true }).selectOption("Dead");
  await dialog.getByText("Possible deaths · 1").waitFor();
  const member = await p.evaluate(async () => {
    const a = window.nuzlocke.v1;
    const preview = await a.tracking.readSave(window.source, { boxes: { 12: "Dead" } });
    const state = a.tracking.state();
    if (state.pending.candidates[0].member !== preview.candidates[0].member) throw Error("Different match");
    state.pending.candidates.length = 0;
    return a.tracking.state().pending.candidates[0].member;
  });
  await p.setViewportSize({ width: 375, height: 740 });
  assert(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth));
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await dialog.locator(".tracking-loss input[type=checkbox]").check();
  await dialog.getByPlaceholder("Cause of death (optional)").fill("Poison");
  await dialog.getByText("Confirm 1 death", { exact: true }).click();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  assert.equal(await p.evaluate((id) => window.nuzlocke.v1.get().journal.at(-1).causes[id], member), "Poison");
  await p.context().setOffline(false);
  await synced(p);
  await other.waitForFunction((id) => window.nuzlocke.v1.get().journal.at(-1).causes?.[id] === "Poison", member);
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.tracking.state().losses), 1);
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.undo()), true);
  await synced(p);
  await other.waitForFunction((id) => !window.nuzlocke.v1.get().journal.some((e) => e.deaths?.includes(id)), member);
  assert.deepEqual(await p.evaluate(async () => {
    const t = window.nuzlocke.v1.tracking;
    return [t.state().losses, (await t.refresh()).pending.candidates.length];
  }), [0, 0]);
});

test("watching a file waits for stable saves, pauses, refuses stale reviews and disconnects on run switch", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  await prepare(p);
  const result = await p.evaluate(async () => {
    const a = window.nuzlocke.v1.tracking;
    const s = await a.connect(window.handle);
    a.apply(s.pending.id);
    a.pause();
    await window.writeSave(24, 47);
    await a.check();
    return [a.state().paused, window.nuzlocke.v1.get().trainer.time];
  });
  assert.deepEqual(result, [true, "6:46:54"]);
  await p.evaluate(() => window.nuzlocke.v1.tracking.pause(false));
  await p.waitForFunction(() => window.nuzlocke.v1.get().trainer.time === "6:47:54", null, { timeout: 9000 });
  await synced(p);
  await p.evaluate(async () => {
    const a = window.nuzlocke.v1;
    await a.tracking.check();
    if (a.tracking.state().applied !== 1) throw Error("Duplicate save");
    await window.writeSave(0, 48);
    await a.tracking.check();
    const before = a.tracking.state().pending;
    if (before.candidates[0].reason !== "Saved at 0 HP") throw Error("Missing zero HP");
    a.command({ action: "trainer", key: "notes", value: "Manually edited" });
    if (!a.tracking.state().pending.stale) throw Error("Didn’t detect the edit");
    let failed;
    try { a.tracking.apply(before.id); } catch (e) { failed = e.status; }
    if (failed !== 409) throw Error("Accepted a stale review");
    const { pending } = await a.tracking.refresh();
    a.tracking.apply(pending.id, []);
    await window.writeSave(0, 49);
    await a.tracking.check();
    if (a.tracking.state().pending || a.get().trainer.notes !== "Manually edited") throw Error("Reopened dismissed loss");
    a.open("red");
  });
  await p.waitForFunction(() => !window.nuzlocke.v1.tracking.state().connected);
  assert.equal(await p.locator("#tracking-status").isVisible(), false);
  assert.deepEqual(await p.evaluate(async () => (await window.nuzlocke.v1.gameSaveBackups()).map(f => f.time)),
    ["6:49:54", "6:48:54", "6:47:54", "6:46:54"], "watching keeps each stable version and skips unchanged checks");
});
