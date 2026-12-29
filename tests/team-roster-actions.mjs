import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, synced } from "./browser-fixture.mjs";

const party = (p) => p.locator('#picker [data-location="party"] button').evaluateAll((all) => all.map((b) => b.dataset.member));
const order = ["pidgey", "bulbasaur", "rattata", "pikachu", "butterfree", "geodude"];

test("a late death moves offline, syncs to the other timeline and follows undo and redo", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const { runId, deathId, before } = await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ game: "black", guided: true, starter: "Oshawott" });
    const { id: runId, members: [starter] } = api.get();
    const before = api.command({
      action: "log", entry: { kind: "catch", step: "Route 1", species: "Patrat", method: "Walk", level: 3 },
    }).id;
    api.command({ action: "box", name: "Dead", assign: starter.id });
    const deathId = api.command({ action: "set", member: starter.id, field: "cause", value: "Tackle" }).id;
    return { runId, deathId, before };
  });
  await synced(p);
  const other = await f.page();
  await other.evaluate((id) => {
    window.nuzlocke.v1.open(id);
    window.nuzlocke.v1.resultView("timeline");
  }, runId);
  const deathAt = async (index) => {
    const row = other.locator("#result-history [data-kind]").nth(index);
    await row.getByText("Tackle", { exact: true }).waitFor();
    assert.equal(await row.getAttribute("data-kind"), "death");
  };
  await deathAt(2);
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await p.evaluate((input) => window.nuzlocke.v1.command(input), { action: "order", deathId, before });
  await p.getByText("Offline · saved here").waitFor();
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.journal().events.map(e => e.kind)), ["catch", "death", "catch"]);
  await deathAt(2);
  await p.context().setOffline(false);
  await synced(p);
  await deathAt(1);
  await p.locator("header #undo").click();
  await deathAt(2);
  await p.locator("header #redo").click();
  await deathAt(1);
});

test("Pokémon copy, delete, reorder and undo in the editor, for everyone on the run", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const other = await f.page();
  assert.deepEqual(await party(p), order);
  const remove = p.locator("#delete-member");
  await p.locator('#picker [data-member="bulbasaur"]').click();
  await remove.click();
  assert.equal(await remove.innerText(), "Delete");
  // Looking elsewhere cancels.
  await p.locator("#name").focus();
  assert.equal(await remove.getAttribute("aria-label"), "Delete Pokémon");
  await remove.click();
  await remove.click();
  assert.equal(await p.locator("#species").innerText(), "Rattata");
  await synced(p);
  await other.waitForFunction(() => window.nuzlocke.v1.get().members.length === 5);
  await p.locator("header #undo").click();
  assert.deepEqual(await party(p), order);

  await p.locator('#picker [data-member="pikachu"]').click();
  await remove.click();
  await remove.click();
  await p.locator('#picker [data-member="pidgey"]').click();
  await p.locator("#copy-member").click();
  const now = await party(p);
  assert.equal(now.length, 6);
  // The copy takes the open slot and is selected.
  assert.equal(await p.locator(`#picker [data-member="${now[3]}"]`).getAttribute("aria-pressed"), "true");
  assert.equal(await p.locator("#name").inputValue(), "Pip");
  await p.locator("header #undo").click();
  await p.locator("header #undo").click();

  // Drag within the party, then by keyboard.
  const at = async (id) => (await p.locator(`#picker [data-member="${id}"]`).boundingBox());
  const [from, to] = [await at("geodude"), await at("bulbasaur")];
  await p.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await p.mouse.down();
  await p.mouse.move(to.x + 12, to.y + to.height / 2, { steps: 5 });
  assert.equal(await p.locator("#picker .drop-before").getAttribute("data-member"), "bulbasaur");
  await p.mouse.up();
  assert.deepEqual(await party(p), ["pidgey", "geodude", "bulbasaur", "rattata", "pikachu", "butterfree"]);
  assert.equal(await p.locator("#picker .drop-before, #picker .drop-after").count(), 0);
  // The first click after a drag still counts.
  await p.getByLabel("Edit box Box 1").click();
  assert.equal(await p.locator("#box-form").isVisible(), true);
  await p.getByLabel("Edit box Box 1").click();
  await p.locator('#picker [data-member="geodude"]').press("Alt+ArrowLeft");
  assert.equal((await party(p))[0], "geodude");
  await p.keyboard.press("Alt+ArrowRight");
  await p.keyboard.press("Alt+ArrowRight");
  assert.deepEqual((await party(p)).slice(0, 3), ["pidgey", "bulbasaur", "geodude"]);
  await synced(p);
  await other.waitForFunction(() => window.nuzlocke.v1.get().members.find((m) => m.id === "geodude").slot === 3);
});

test("boxes move, delete after a warning, and keep their Pokémon", async (t) => {
  const p = await (await fixture(t)).page();
  const command = (input) => p.evaluate((input) => window.nuzlocke.v1.command(input), input);
  await command({ action: "box", name: "Bench" });
  await command({ action: "box", name: "Vault" });
  const boxes = () => p.locator("#picker details").evaluateAll((all) => all.map((d) => d.ariaLabel));
  const vault = await p.evaluate(() => window.nuzlocke.v1.get().boxes.at(-1).id);
  await command({ action: "set", member: "rattata", field: "slot", value: vault });
  await p.getByLabel("Edit box Box 1").click();
  assert.equal(await p.locator("#box-actions").isVisible(), false);
  await p.getByLabel("Edit box Vault").click();
  assert.equal(await p.locator("#box-down").isDisabled(), true);
  await p.locator("#box-up").click();
  assert.deepEqual(await boxes(), ["Party", "Box 1", "Vault", "Bench"]);
  assert.equal(await p.locator("#box-up").isDisabled(), true);
  await p.locator("#delete-box").click();
  await p.getByText("Its 1 Pokémon will move to Box 1.").waitFor();
  await p.locator("#delete-box").click();
  assert.deepEqual(await boxes(), ["Party", "Box 1", "Bench"]);
  assert.equal(await p.locator('#picker [data-location="0"] [data-member="rattata"]').count(), 1);
  await p.locator("header #undo").click();
  assert.deepEqual(await boxes(), ["Party", "Box 1", "Vault", "Bench"]);
  assert.equal(await p.locator(`#picker [data-location="${vault}"] [data-member="rattata"]`).count(), 1);
});

test("an offline edit to a Pokémon someone deleted asks for review instead of getting stuck", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const other = await f.page();
  await p.context().setOffline(true);
  await p.evaluate(() => window.nuzlocke.v1.command({ action: "set", member: "pidgey", field: "level", value: 9 }));
  await p.evaluate(() => window.nuzlocke.v1.command({ action: "set", member: "rattata", field: "level", value: 9 }));
  await other.evaluate(() => window.nuzlocke.v1.command({ action: "remove", member: "pidgey" }));
  await synced(other);
  await p.context().setOffline(false);
  await p.locator("#conflict").getByText("can no longer be applied").waitFor({ timeout: 15000 });
  await p.locator("#theirs").click();
  await synced(p);
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.get().members.map((m) => [m.id, m.level])).then((all) => [all.length, all.find(([id]) => id === "rattata")[1]]), [5, 9]);
});
