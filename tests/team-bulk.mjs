import test from "node:test";
import assert from "node:assert/strict";
import { fixture, synced } from "./browser-fixture.mjs";

const command = (p, input) => p.evaluate((input) => window.nuzlocke.v1.command(input).id, input);
const snapshot = (p) => p.evaluate(() => window.nuzlocke.v1.get());
const row = (p, id) => p.locator(`#bulk-grid tr[data-id="${id}"]`);
const cell = (p, id, key) => row(p, id).locator(`[data-key="${key}"]`);
const select = (p, id) => row(p, id).locator("label input");
const all = (p) => p.locator("#bulk-grid th input");
async function fill(p, field, value) {
  await p.locator("#bulk-field").selectOption(field);
  const choice = p.locator("#bulk-choice");
  if (await choice.isVisible()) await choice.selectOption(value);
  else await p.locator("#bulk-value").fill(value);
  await p.locator("#bulk-apply").click();
}
async function paste(input, text) {
  await input.evaluate((input, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", text);
    input.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData }));
  }, text);
}

test("bulk edit follows roster search, stages several fields and saves or undoes as one shared edit", async (t) => {
  const f = await fixture(t);
  const p = await f.page(), other = await f.page();
  const issues = [];
  p.on("pageerror", (error) => issues.push(error.message));
  const before = await snapshot(p);
  await p.locator("#roster-search input").fill("level<=6");
  await p.locator("#bulk-edit").click();
  assert.equal(await p.locator("#bulk-search").inputValue(), "level<=6");
  assert.equal(await p.locator("#bulk-grid tbody tr").count(), 3);
  await select(p, "pidgey").click();
  await select(p, "pikachu").click({ modifiers: ["Shift"] });
  assert.equal(await all(p).isChecked(), true);
  await fill(p, "level", "+2");
  assert.equal(await cell(p, "pidgey", "level").inputValue(), "5");
  await fill(p, "shiny", "1");
  await fill(p, "slot", "0");
  await p.locator("#bulk-search").fill("pikachu");
  assert.match(await p.locator("#bulk-count").innerText(), /3 selected · 2 hidden/);
  await p.locator("#bulk-summary").click();
  assert.equal(await p.locator("#bulk-review li").count(), 3);
  assert.match(await p.locator("#bulk-review").innerText(), /Party → Box 1/);
  assert.deepEqual(await snapshot(p), before);
  await p.locator("#bulk-cancel").click();
  await p.locator("#bulk-save").click();
  await other.waitForFunction(() => nuzlocke.v1.get().members[0].level === 5);
  const after = await snapshot(other);
  assert.equal(after.revision, before.revision + 1);
  assert.deepEqual(after.members.filter((m) => !m.slot && m.details.shiny).map((m) => m.id), ["pidgey", "rattata", "pikachu"]);
  await p.locator("#undo").click();
  await other.waitForFunction(() => nuzlocke.v1.get().members[0].level === 3);
  assert.deepEqual((await snapshot(other)).members, before.members);
  await p.locator("#redo").click();
  await synced(p);
  assert.deepEqual((await snapshot(p)).members, after.members);
  assert.deepEqual(issues, []);
});

test("Spreadsheet Mode opens a sorted cell with F2 or double click, accepts tabular paste and protects unsaved changes", async (t) => {
  const p = await (await fixture(t)).page();
  await p.locator("#sheet").click();
  await p.locator('#sheet-sort [data-by="level"]').click();
  const pip = p.locator('#picker [data-member="pidgey"]');
  await pip.press("F2");
  assert.ok(await cell(p, "pidgey", "name").evaluate((e) => document.activeElement === e));
  await paste(cell(p, "pidgey", "name"), "Fly\tPidgey\t20\nCheese\tRattata\t21\n");
  assert.equal(await cell(p, "rattata", "name").inputValue(), "Cheese");
  await cell(p, "pidgey", "level").press("Enter");
  assert.ok(await cell(p, "rattata", "level").evaluate((e) => document.activeElement === e));
  await paste(cell(p, "butterfree", "name"), "Too\nFar");
  assert.match(await p.locator("#bulk-message").innerText(), /past the last/);
  assert.equal(await cell(p, "butterfree", "name").inputValue(), "Mabel");
  await p.keyboard.press("Escape");
  await p.getByText("Discard changes?", { exact: true }).waitFor();
  await p.locator("#bulk-cancel").click();
  await p.locator("#bulk-save").click();
  await synced(p);
  assert.equal(await p.locator("#sheet-dialog").isVisible(), true);
  const { members } = await snapshot(p);
  assert.deepEqual(members.map((m) => m.level), [20, 8, 21, 6, 10, 9]);
  assert.equal(members[0].name, "Fly");
  await pip.locator("span").dblclick();
  assert.ok(await cell(p, "pidgey", "species").evaluate((e) => e === document.activeElement));
  await cell(p, "pidgey", "level").fill("300");
  await p.locator("#bulk-save").click();
  assert.match(await p.locator("#bulk-message").innerText(), /255/);
  await p.locator("#bulk-cancel").click();
  await p.locator("#bulk-save").click();
  assert.deepEqual((await snapshot(p)).members, members);
});

test("both the first and named boxes can be cleared, canceled and restored, and a stale confirmation never deletes new arrivals", async (t) => {
  const f = await fixture(t);
  const p = await f.page(), other = await f.page();
  const box = await command(p, { action: "box", name: "Reserve" });
  await command(p, { action: "bulk", members: ["pidgey", "pikachu"], destination: "0" });
  await command(p, { action: "bulk", members: ["geodude", "bulbasaur"], destination: box });
  await synced(p);
  const before = await snapshot(p);
  for (const name of ["Box 1", "Reserve"]) {
    await p.getByLabel("Edit box " + name).click();
    await p.locator("#clear-box").click();
    assert.equal(await p.locator("#bulk-review li").count(), 2);
    await p.locator("#bulk-cancel").click();
    assert.equal((await snapshot(p)).members.length, 6);
    await p.locator("#clear-box").click();
    await p.locator("#bulk-save").click();
    await other.waitForFunction(() => nuzlocke.v1.get().members.length === 4);
    assert.deepEqual((await snapshot(other)).boxes, before.boxes);
    await p.locator("#undo").click();
    await other.waitForFunction(() => nuzlocke.v1.get().members.length === 6);
    assert.deepEqual((await snapshot(other)).members, before.members);
  }
  await p.getByLabel("Edit box Reserve").click();
  await p.locator("#clear-box").click();
  await command(other, { action: "add", species: "Oddish", destination: box });
  await p.waitForFunction(() => nuzlocke.v1.get().members.length === 7);
  await p.locator("#bulk-save").click();
  assert.match(await p.locator("#bulk-message").innerText(), /shared roster changed/);
  assert.equal((await snapshot(p)).members.length, 7);
  await p.locator("#bulk-cancel").click();
  await p.locator("#box-cancel").click();
  await p.locator("#bulk-edit").click();
  await select(p, "bulbasaur").check();
  await select(p, "pidgey").check();
  await p.locator("#bulk-remove").click();
  assert.equal(await p.locator("#bulk-review li").count(), 2);
  await p.locator("#bulk-save").click();
  await other.waitForFunction(() => nuzlocke.v1.get().members.length === 5);
  assert.ok((await snapshot(other)).members.every((m) => !["bulbasaur", "pidgey"].includes(m.id)));
  await p.locator("#undo").click();
  await synced(p);
  assert.equal((await snapshot(p)).members.length, 7);
});

test("a saved offline batch survives reload, merges independent edits and rejects overlaps on reconnect", async (t) => {
  const f = await fixture(t);
  const p = await f.page(), other = await f.page();
  const members = ["pidgey", "geodude"];
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await p.locator("#bulk-edit").click();
  for (const id of members) await select(p, id).check();
  await fill(p, "level", "34");
  await p.locator("#bulk-save").click();
  await p.getByText("Offline · saved here").waitFor();
  await p.reload();
  await p.getByText("Offline · saved here").waitFor();
  assert.equal((await snapshot(p)).members[0].level, 34);
  await command(other, { action: "set", member: "pidgey", field: "name", value: "Sky" });
  await synced(other);
  await p.context().setOffline(false);
  await synced(p);
  await other.waitForFunction(() => nuzlocke.v1.get().members[0].level === 34);
  assert.equal((await snapshot(p)).members[0].name, "Sky");
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await command(p, { action: "bulk", members, values: { level: 40 } });
  await p.getByText("Offline · saved here").waitFor();
  await command(other, { action: "set", member: "pidgey", field: "level", value: 35 });
  await synced(other);
  await p.context().setOffline(false);
  await p.locator("#conflict").getByText("can no longer be applied").waitFor({ timeout: 15000 });
  assert.ok(await p.locator("#mine").isHidden());
  await p.locator("#theirs").click();
  await synced(p);
  const latest = (await snapshot(p)).members;
  assert.equal(latest[0].level, 35);
  assert.equal(latest.at(-1).level, 34);
  assert.deepEqual(latest, (await snapshot(other)).members);
});

test("selection spans pages on a narrow screen, pasting crosses a page, and a full party never partially moves", async (t) => {
  const f = await fixture(t);
  const p = await f.page(), other = await f.page();
  await p.evaluate(() => {
    const added = Array.from({ length: 294 }, (_, i) => ({
      id: crypto.randomUUID(), name: "Bird " + (i + 1), species: "Pidgey", level: 5, slot: 0,
    }));
    nuzlocke.v1.command({ action: "update", added });
  });
  await synced(p);
  await p.setViewportSize({ width: 320, height: 660 });
  await p.locator("#bulk-edit").click();
  await p.locator("#bulk-location").selectOption("0");
  assert.equal(await p.locator("#bulk-grid tbody tr").count(), 50);
  await all(p).check();
  await fill(p, "slot", "party");
  await p.locator("#bulk-save").click();
  assert.match(await p.locator("#bulk-message").innerText(), /room for 0/);
  assert.equal((await snapshot(p)).members.filter((m) => m.slot).length, 6);
  await fill(p, "slot", "0");
  await fill(p, "mvp", "1");
  assert.equal(await p.locator("#bulk-grid tbody input[data-key=mvp]:checked").count(), 50);
  await paste(p.locator("#bulk-grid tbody tr").last().locator("[data-key=level]"), "42\n43");
  await p.locator("#bulk-next").click();
  assert.equal(await p.locator("#bulk-grid tbody tr").first().locator("[data-key=level]").inputValue(), "43");
  assert.equal(await p.locator("#bulk-grid tbody input[data-key=mvp]:checked").count(), 50);
  for (const width of [320, 375, 780, 1260]) {
    await p.setViewportSize({ width, height: 670 });
    assert.ok(await p.locator("#bulk-dialog").evaluate((dialog) =>
      dialog.scrollWidth <= dialog.clientWidth && [...dialog.querySelectorAll("button")].every((b) => b.scrollWidth <= b.clientWidth + 1)));
  }
  await p.locator("#bulk-save").click();
  await synced(p);
  const boxed = (await snapshot(p)).members.filter((m) => !m.slot);
  assert.ok(boxed.every((m) => m.details.mvp === "1"));
  assert.equal(boxed.length, 294);
  assert.deepEqual(boxed.slice(49, 51).map((m) => m.level), [42, 43]);
  await other.waitForFunction(() => nuzlocke.v1.get().members.at(-1)?.details?.mvp === "1");
  const csv = await other.evaluate(() => nuzlocke.v1.csv());
  const lines = csv.trim().split("\r\n");
  assert.equal(lines.length, 301);
  assert.match(lines[56], /^Box 1,Bird 50,Pidgey,42,/);
  assert.match(lines[57], /^Box 1,Bird 51,Pidgey,43,/);
  await p.locator("#undo").click();
  await other.waitForFunction(() => !nuzlocke.v1.get().members.at(-1).details?.mvp);
  assert.equal((await snapshot(other)).members[56].level, 5);
  await p.locator("#redo").click();
  await synced(p);
  await p.reload();
  await synced(p);
  assert.equal(await p.evaluate(() => nuzlocke.v1.csv()), csv);
});

test("strict bulk edits preview the fixed gender and undo it with the species", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => window.nuzlocke.v1.create({ game: "black", guided: true, strict: true }));
  const id = await command(p, { action: "add", species: "Rufflet" });
  await synced(p);
  await p.locator("#bulk-edit").click();
  const gender = cell(p, id, "gender");
  const species = cell(p, id, "species");
  assert.equal(await gender.inputValue(), "Male");
  await species.fill("Magnemite");
  assert.equal(await gender.inputValue(), "Genderless");
  await species.fill("Rufflet");
  assert.equal(await gender.inputValue(), "Male");
  await species.fill("Vullaby");
  assert.equal(await gender.inputValue(), "Female");
  await p.locator("#bulk-summary").click();
  assert.match(await p.locator("#bulk-review").innerText(), /Gender · Male → Female/);
  await p.locator("#bulk-save").click();
  await synced(p);
  assert.equal((await snapshot(p)).members[0].details.gender, "Female");
  await p.locator("#undo").click();
  await synced(p);
  const [bird] = (await snapshot(p)).members;
  assert.equal(bird.species, "Rufflet");
  assert.equal(bird.details.gender, "Male");
});

test("strict columns, a rejected fill and automatic species names agree with the preview", async (t) => {
  const p = await (await fixture(t)).page();
  await command(p, { action: "game", game: "red", strict: true });
  const id = await command(p, { action: "add", species: "Mew", level: 100 });
  await synced(p);
  await p.locator("#bulk-edit").click();
  assert.equal(await p.locator('#bulk-field option[value="ability"]').count(), 0);
  assert.equal(await p.locator('#bulk-field option[value="shiny"]').count(), 0);
  await all(p).check();
  await fill(p, "level", "+1");
  assert.match(await p.locator("#bulk-message").textContent(), /Mew.*100/);
  assert.equal(await cell(p, "pidgey", "level").inputValue(), "3");
  await cell(p, id, "species").fill("Ditto");
  await p.locator("#bulk-summary").click();
  assert.match(await p.locator("#bulk-review").innerText(), /Nickname · Mew → Ditto/);
  await p.locator("#bulk-save").click();
  await synced(p);
  assert.equal((await snapshot(p)).members.at(-1).name, "Ditto");
});

test("a stale offline box clear preserves other players’ work and releases subsequent edits after review", async (t) => {
  const f = await fixture(t);
  const p = await f.page(), other = await f.page();
  await command(p, { action: "bulk", members: ["pidgey", "pikachu"], destination: "0" });
  await other.waitForFunction(() => !nuzlocke.v1.get().members[0].slot);
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await command(p, { action: "removeMany", boxId: "0" });
  await command(p, { action: "set", member: "rattata", field: "level", value: 12 });
  await p.getByText("Offline · saved here").waitFor();
  assert.equal((await snapshot(p)).members.length, 4);
  await command(other, { action: "set", member: "pidgey", field: "name", value: "Sky" });
  await synced(other);
  await p.context().setOffline(false);
  await p.locator("#conflict").getByText("can no longer be applied").waitFor({ timeout: 15000 });
  assert.ok(await p.locator("#mine").isHidden());
  await p.locator("#theirs").click();
  await synced(p);
  await other.waitForFunction(() => nuzlocke.v1.get().members[2].level === 12);
  assert.equal((await snapshot(p)).members[0].name, "Sky");
  assert.equal((await snapshot(p)).members.length, 6);
});
