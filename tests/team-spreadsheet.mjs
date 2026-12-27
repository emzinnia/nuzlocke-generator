import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, synced } from "./browser-fixture.mjs";
import { level, rename, named } from "./team-helpers.mjs";

test("box artwork, folding and spreadsheet rows preserve the roster and selection", async (t) => {
  const p = await (await fixture(t)).page();
  const box = p.locator('#picker [data-location="0"]');
  await p.locator("#slot").selectOption("0");
  const pip = box.locator('[data-species="Pidgey"]');
  await pip.waitFor();
  assert.equal(await pip.evaluate(el => getComputedStyle(el).outlineStyle), "dashed");
  const art = () => box.locator(".slots").evaluate(el => getComputedStyle(el).backgroundImage);
  assert.match(await art(), /url\(/);
  await p.emulateMedia({colorScheme:"dark"});
  assert.match(await art(), /url\(/);
  await box.locator("summary").click();
  assert.ok(await pip.isHidden());
  await box.locator("summary").click();
  await p.locator("#sheet").click();
  const dialog = p.getByRole("dialog", { name: "Spreadsheet Mode" });
  assert.ok(await dialog.locator("#name").isEditable());
  assert.ok(await dialog.locator("#slot").isEnabled());
  assert.equal(await art(), "none");
  await pip.click();
  await p.locator("#up").click();
  assert.equal(await pip.getAttribute("data-level"), "Lv. 4");
  await p.keyboard.press("Escape");
  assert.ok(await dialog.isHidden());
  assert.equal(await pip.getAttribute("aria-pressed"), "true");
  await synced(p);
});

test("spreadsheet sorting is keyboard accessible and leaves saves, PNG and party slots intact", async (t) => {
  const p = await (await fixture(t)).page();
  const party = p.locator('#picker [data-location="party"] button');
  const ids = () => party.evaluateAll((rows) => rows.map((row) => row.dataset.member));
  const original = await ids();
  const snapshot = () => p.evaluate(async () => {
    const api = window.nuzlocke.v1;
    const png = await (await api.png()).arrayBuffer();
    return {
      save: [...api.exportRun()],
      png: [...new Uint8Array(await crypto.subtle.digest("SHA-256", png))],
      revision: api.get().revision,
    };
  });
  const before = await snapshot();
  const sort = p.getByRole("group", { name: "Sort within the party and each box" });
  const reset = p.getByRole("button", { name: "Restore original order" });
  const byLevel = p.getByRole("button", { name: "Sort by level" });
  assert.ok(await sort.isHidden());
  await p.locator("#sheet").press("Enter");
  assert.ok(await reset.isDisabled());
  assert.ok(await p.getByRole("button", { name: "Pip Pidgey Lv. 3", exact: true }).isVisible());
  await p.locator('#picker [data-location="0"] summary').click();
  await byLevel.press("Enter");
  assert.deepEqual(await ids(), ["pidgey", "rattata", "pikachu", "bulbasaur", "geodude", "butterfree"]);
  assert.equal(await byLevel.getAttribute("aria-description"), "Ascending");
  await byLevel.press("Space");
  assert.equal(await byLevel.getAttribute("aria-description"), "Descending");
  assert.equal(await sort.locator("[aria-live]").innerText(), "Sorted by level, descending");
  assert.deepEqual(await ids(), ["butterfree", "geodude", "bulbasaur", "pikachu", "rattata", "pidgey"]);
  assert.equal(await party.last().getAttribute("aria-pressed"), "true");
  assert.equal(await p.locator("#name").inputValue(), "Pip");
  assert.ok(await p.locator("#undo").isDisabled());
  assert.deepEqual(await snapshot(), before);
  await p.getByRole("button", { name: "Sort by species" }).click();
  assert.deepEqual(await ids(), ["bulbasaur", "butterfree", "geodude", "pidgey", "pikachu", "rattata"]);
  await p.getByRole("button", { name: "Sort by name" }).click();
  const names = ["rattata", "bulbasaur", "butterfree", "pidgey", "geodude", "pikachu"];
  assert.deepEqual(await ids(), names);
  await p.locator("#sheet").click();
  assert.ok(await sort.isHidden());
  assert.deepEqual(await ids(), original);
  await p.locator("#sheet").click();
  assert.deepEqual(await ids(), names);
  assert.equal(await p.locator('#picker [data-location="0"]').getAttribute("open"), null);
  await reset.press("Enter");
  assert.deepEqual(await ids(), original);
  assert.equal(await sort.locator('[aria-pressed="true"]').count(), 0);
  await byLevel.click();
  await p.reload();
  await synced(p);
  assert.ok(await sort.isHidden());
  assert.deepEqual(await ids(), original);
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.spreadsheet().sort), null);
});

test("spreadsheet reorders live and offline edits locally and drags the displayed member", async (t) => {
  const f = await fixture(t);
  const a = await f.page(), b = await f.page();
  const party = (p) => p.locator('#picker [data-location="party"] button');
  const first = (p) => party(p).first().getAttribute("data-member");
  const sheet = () => a.evaluate(() => window.nuzlocke.v1.spreadsheet());
  const path = new URL("/api/v1/runs/red/spreadsheet?by=level&direction=desc", a.url()).href;
  const local = await a.evaluate(() => {
    const result = window.nuzlocke.v1.spreadsheet({ by: "level", direction: "desc" });
    result.groups[0].members[0].name = "changed copy";
    result.sort.direction = "asc";
    return window.nuzlocke.v1.spreadsheet();
  });
  assert.deepEqual(local, await (await a.request.get(path)).json());
  assert.equal(await first(a), "butterfree");
  assert.equal(await first(b), "pidgey");
  assert.ok(await b.locator("#sheet-sort").isHidden());
  await a.locator("#picker [data-member=pidgey]").focus();
  await b.locator("#level").fill("12");
  await b.locator("#level").press("Enter");
  await level(a, 12);
  assert.equal(await first(a), "pidgey");
  assert.ok(await party(a).first().evaluate((button) => button === document.activeElement));
  await a.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await a.context().setOffline(true);
  await a.getByText("Offline", { exact: true }).waitFor();
  await a.getByRole("button", { name: "Sort by name" }).click();
  await rename(a, "Acorn");
  await a.getByText("Offline · saved here").waitFor();
  assert.equal(await first(a), "pidgey");
  assert.equal((await sheet()).groups[0].members[0].name, "Acorn");
  await named(b, "Pip");
  await a.context().setOffline(false);
  await named(b, "Acorn");
  await synced(a);
  await a.getByRole("button", { name: "Sort by species" }).click();
  const box = a.locator('#picker [data-location="0"] .slots');
  await party(a).first().dragTo(box);
  await b.locator('#picker [data-location="0"] [data-member=bulbasaur]').waitFor();
  await synced(a);
  assert.equal(await a.locator("#name").inputValue(), "Fern");
  assert.equal((await sheet()).groups[1].members[0].id, "bulbasaur");
  await a.evaluate(() => window.nuzlocke.v1.undo());
  await synced(a);
  assert.equal(await first(a), "bulbasaur");
  assert.equal(await first(b), "pidgey");
  assert.deepEqual(await a.evaluate(() => {
    const api = window.nuzlocke.v1;
    const errors = [null, { extra: true }, { by: "item" }, { direction: "desc" }].map((input) => {
      try { api.spreadsheet(input); } catch (error) { return error.status; }
    });
    return [errors, api.spreadsheet().sort, api.spreadsheet({}).sort];
  }), [[400, 400, 422, 422], { by: "species", direction: "asc" }, null]);
  assert.equal(await first(a), "pidgey");
});

test("spreadsheet keeps 300 catches in their boxes at narrow and wide sizes", async (t) => {
  const { encodeSave } = await import("../src/save.ts");
  const p = await (await fixture(t)).page();
  const reserve = crypto.randomUUID();
  const members = Array.from({ length: 300 }, (_, i) => ({
    id: crypto.randomUUID(), species: i % 2 ? "Pikachu" : "Eevee",
    name: "Catch " + (300 - i), level: (i * 43) % 255 + 1, slot: 0,
    ...(i % 3 ? {} : { box: reserve }),
  }));
  const file = encodeSave({
    title: "Long roster", game: "red", members, activity: [],
    boxes: [{ id: "0", name: "Box 1" }, { id: reserve, name: "Reserve" }],
  });
  await p.evaluate((data) => {
    const api = window.nuzlocke.v1;
    api.importRun(new Uint8Array(data));
    api.spreadsheet({ by: "level" });
  }, [...file]);
  await synced(p);
  const check = async (order) => {
    const actual = await p.locator("#picker .slots").evaluateAll((groups) =>
      groups.map((group) => [...group.children].map((row) => row.dataset.member)),
    );
    const ids = (box) => members.filter((m) => m.box === box)
      .sort((a, b) => order * (a.level - b.level)).map((m) => m.id);
    assert.deepEqual(actual, [[], ids(undefined), ids(reserve)]);
  };
  await check(1);
  await p.getByRole("button", { name: "Sort by level" }).click();
  await check(-1);
  for (const width of [1440, 320]) {
    await p.setViewportSize({ width, height: 850 });
    if (width === 1440) await p.getByRole("separator", { name: "Pokémon details" }).press("Home");
    await p.emulateMedia({ colorScheme: width === 320 ? "dark" : "light" });
    assert.ok(await p.locator("#details").evaluate((panel) =>
      [panel, ...panel.querySelectorAll("#sheet-sort, #sheet-sort button, #picker, #picker button")]
        .every((el) => el.scrollWidth <= el.clientWidth),
    ));
  }
  await p.getByRole("button", { name: "Restore original order" }).click();
  await check(0);
  // The full spreadsheet, with a Pokémon open in it, never scrolls sideways.
  await p.locator("#sheet").click();
  for (const [width, scroller] of [[390, "#sheet-dialog"], [1100, "#sheet-dialog #member-form"]]) {
    await p.setViewportSize({ width, height: 850 });
    await p.locator("#sheet-dialog .member-heading").waitFor();
    assert.equal(await p.locator(scroller).evaluate((el) => el.scrollWidth - el.clientWidth), 0);
  }
});
