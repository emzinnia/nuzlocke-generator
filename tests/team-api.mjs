import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, synced } from "./browser-fixture.mjs";
import { level, rename, named } from "./team-helpers.mjs";

test("v1 HTTP commands and editor updates stay live in both directions", async (t) => {
  const f = await fixture(t),
    p = await f.page(),
    other = await f.page();
  const path = new URL("/api/v1/runs/red", p.url()).href;
  assert.equal((await p.request.get(new URL("/api/v1/docs", p.url()).href)).status(), 200);
  const result = await p.evaluate(async (path) => {
    const r = await fetch(path + "/commands", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        revision: 0,
        action: "set",
        member: "pidgey",
        field: "name",
        value: "Pigeon",
      }),
    });
    return r.json();
  }, path);
  assert.equal(result.status, "accepted");
  await named(p, "Pigeon");
  await named(other, "Pigeon");
  await other.locator("#up").click();
  await synced(other);
  await level(p, 4);
  const server = await (await p.request.get(path)).json();
  assert.equal(server.members[0].level, 4);
  assert.equal(server.revision, 2);
  const stale = await p.request.post(path + "/commands", {
    data: { revision: 1, action: "delete" },
  });
  assert.equal(stale.status(), 409);
  const history = await (await p.request.get(path + "/history")).json();
  assert.deepEqual(
    history.map((e) => e.field),
    ["name", "level"],
  );
  await p.evaluate(() =>
    window.nuzlocke.v1.command({ action: "trainer", key: "name", value: "Leaf" }),
  );
  await synced(p);
  assert.equal((await (await p.request.get(path)).json()).trainer.name, "Leaf");
});

test("v1 editor API works offline, renders PNG, respects history and reconnects", async (t) => {
  const f = await fixture(t),
    p = await f.page(),
    other = await f.page();
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  const result = await p.evaluate(async () => {
    const a = window.nuzlocke.v1;
    const events = [];
    const stop = a.subscribe(() => events.push(a.get().id));
    const { run } = a.create({ game: "red", starter: "Bulbasaur", title: "Offline API" });
    const member = run.members[0].id;
    a.command({ action: "set", member, field: "name", value: "Fern" });
    const snapshot = a.get();
    snapshot.members[0].name = "mutated";
    const name = a.get().members[0].name;
    a.undo();
    const undone = a.get().members[0].name;
    a.redo();
    const restored = a.get().members[0].name;
    const { next } = a.guide();
    const scout = await a.analysis({ step: "Brock" });
    const gen = a.roster().gen;
    // Pre-existing v1 integrations can still edit and save legacy designs.
    a.setTheme("Meadow");
    a.setTheme({ ...a.themes().current, css: ".name { color: navy }" });
    a.saveTheme("Blue");
    a.setTheme("Arcade");
    a.setTheme("Blue");
    const design = a.themes().current.design;
    const png = await a.png();
    const image = await createImageBitmap(png);
    const size = [image.width, image.height];
    image.close();
    const saved = a.themes().saved.length;
    a.deleteTheme("Blue");
    const after = a.themes().saved.length;
    a.appearance("dark");
    a.panel("timeline", { collapsed: true });
    a.panel("details", { size: 340 });
    a.zoom(150);
    a.pan(20, 10);
    const zoom = a.viewport().zoom;
    a.fit();
    const imported = a.importRun(a.exportRun(), "Import").run;
    const importedName = imported.members[0].name;
    await a.save();
    a.open(run.id);
    const ok = await a.save();
    stop();
    return {
      name,
      undone,
      restored,
      next,
      gen,
      design,
      saved,
      after,
      size,
      zoom,
      ok,
      importedName,
      events: events.length > 0,
      matchups: scout.matchups.length,
    };
  });
  assert.deepEqual(result, {
    name: "Fern",
    undone: "Bulbasaur",
    restored: "Fern",
    next: "Rival · Lab",
    gen: 1,
    design: "Meadow",
    saved: 1,
    after: 0,
    size: [1440, 1080],
    zoom: 150,
    ok: true,
    importedName: "Fern",
    events: true,
    matchups: 2,
  });
  await p.reload();
  await p.waitForFunction(() => window.nuzlocke?.v1);
  assert.deepEqual(
    await p.evaluate(() => {
      const a = window.nuzlocke.v1;
      return [
        a.get().title,
        a.appearance(),
        a.panel("timeline").collapsed,
        a.themes().current.design,
      ];
    }),
    ["Offline API", "dark", true, "Meadow"],
  );
  await p.context().setOffline(false);
  await synced(p);
  await other.waitForFunction(() => window.nuzlocke.v1.list().some((r) => r.title === "Import"));
  await other.evaluate(() => {
    const a = window.nuzlocke.v1;
    a.open(a.list().find((r) => r.title === "Offline API").id);
  });
  await named(other, "Fern");
});

test("v1 editor API reports conflicts and resolves against the confirmed version", async (t) => {
  const f = await fixture(t),
    p = await f.page(),
    other = await f.page();
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await p.evaluate(() =>
    window.nuzlocke.v1.command({ action: "set", field: "name", member: "pidgey", value: "Sky" }),
  );
  await p.getByText("Offline · saved here").waitFor();
  await rename(other, "Cloud");
  await synced(other);
  await p.context().setOffline(false);
  await p.waitForFunction(() => window.nuzlocke.v1.sync().conflict);
  const answer = await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    const { confirmed, conflict, canKeep } = api.sync();
    api.resolve(conflict.id, "mine");
    return [canKeep, confirmed.members[0].name];
  });
  assert.deepEqual(answer, [true, "Cloud"]);
  await synced(p);
  await named(other, "Sky");
});
