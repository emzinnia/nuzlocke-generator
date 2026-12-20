// npm run build && node --test tests/collaboration.browser.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { fixture, synced } from "./browser-fixture.mjs";

const state = (p) => p.evaluate(() => window.nuzlocke.v1.sync());
const set = (p, member, field, value) =>
  p.evaluate((input) => window.nuzlocke.v1.command(input).id, {
    action: "set",
    member,
    field,
    value,
  });
async function saved(p) {
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.save()), true);
}
async function converge(pages, revision) {
  await Promise.all(
    pages.map((p) =>
      p.waitForFunction(
        (expected) => {
          const s = window.nuzlocke.v1.sync();
          return s.status === "Synced" && s.confirmed.revision === expected;
        },
        revision,
        { timeout: 15000 },
      ),
    ),
  );
  const runs = await Promise.all(pages.map(async (p) => (await state(p)).confirmed));
  for (const run of runs) assert.deepEqual(run, runs[0]);
  return runs[0];
}
async function discard(p, id) {
  await p.getByText("Review edit", { exact: true }).waitFor();
  assert.equal((await state(p)).conflict.id, id);
  await p.evaluate((id) => window.nuzlocke.v1.resolve(id, "theirs"), id);
  await synced(p);
}

function log(path, expected, reversals) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    assert.equal(
      db.prepare("SELECT revision FROM run_checkpoints WHERE run='red'").get().revision,
      128,
    );
    const rows = db.prepare("SELECT revision, id, body FROM edits ORDER BY revision").all();
    assert.equal(rows.length, expected.length + reversals);
    assert.deepEqual(
      rows.map((r) => r.revision),
      Array.from({ length: rows.length }, (_, i) => i + 1),
    );
    const edits = rows.map((r) => JSON.parse(r.body));
    assert.deepEqual(
      rows.map((r) => r.id),
      edits.map((e) => e.id),
    );
    assert.deepEqual(
      edits
        .filter((e) => e.action !== "reverse")
        .map((e) => e.id)
        .sort(),
      [...expected].sort(),
    );
    return edits;
  } finally {
    db.close();
  }
}

test("four editors converge through a slot race, lost receipt, offline undo and two service crashes", async (t) => {
  const f = await fixture(t);
  const race = [],
    errors = [],
    receipts = [];
  let lost;
  // Both players have made a valid local choice before either reaches SQLite.
  const intercept = (writer) => (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((data) => {
      const edit = JSON.parse(data);
      if (edit.field === "slot" && edit.value === 1) {
        race.push(() => server.send(data));
        if (race.length === 2) race.forEach((send) => send());
      } else server.send(data);
    });
    server.onMessage((data) => {
      const message = JSON.parse(data);
      if (writer && !lost && message.delta?.edit.value === "Orbit") {
        lost = message.id;
        return;
      }
      if (writer && message.status === "duplicate") receipts.push(message.id);
      socket.send(data);
    });
  };
  const pages = await Promise.all([
    f.page(0, intercept(true)),
    f.page(0, intercept(false)),
    f.page(),
    f.page(),
  ]);
  const [a, b, c, d] = pages;
  const members = ["pidgey", "bulbasaur", "rattata", "pikachu"];
  for (const p of pages) {
    p.on("pageerror", (error) => errors.push(error.message));
    await p.exposeFunction("badParty", (slots) => errors.push("duplicate slot " + slots.join(",")));
  }
  const monitor = (p) =>
    p.evaluate(async () => {
      const api = window.nuzlocke.v1;
      const check = () => {
        for (const run of [api.get(), api.sync().confirmed]) {
          const slots = run.members.map((m) => m.slot).filter(Boolean);
          if (new Set(slots).size !== slots.length) window.badParty(slots);
        }
      };
      api.subscribe(check);
      check();
      await navigator.serviceWorker.ready;
    });
  await Promise.all(pages.map(monitor));

  // 32 dependent writes per player cross both checkpoint boundaries.
  const expected = (
    await Promise.all(
      pages.map((p, i) =>
        p.evaluate((member) => {
          const editor = window.nuzlocke.v1;
          return Array.from(
            { length: 32 },
            (_, k) =>
              editor.command({
                action: "set",
                member,
                field: "level",
                value: k + 20,
              }).id,
          );
        }, members[i]),
      ),
    )
  ).flat();
  const checkpoint = await converge(pages, 128);
  assert.deepEqual(
    checkpoint.members.slice(0, 4).map((m) => m.level),
    [51, 51, 51, 51],
  );
  expected.push(
    ...(await Promise.all([set(a, members[0], "slot", 0), set(b, members[1], "slot", 0)])),
  );
  await converge(pages, 130);
  const claims = await Promise.all([set(a, members[0], "slot", 1), set(b, members[1], "slot", 1)]);
  const accepted = await converge([c, d], 131);
  assert.equal(race.length, 2);
  const occupants = accepted.members.filter((m) => m.slot === 1);
  assert.equal(occupants.length, 1);
  const winner = members.indexOf(occupants[0].id);
  assert.ok(winner === 0 || winner === 1);
  expected.push(claims[winner]);
  await discard(pages[1 - winner], claims[1 - winner]);
  await converge(pages, 131);

  // Other peers received the commit. Its author cannot tell whether it ran.
  const unknown = await set(a, "pidgey", "name", "Orbit");
  expected.push(unknown);
  await saved(a);
  await converge([b, c, d], 132);
  assert.equal(lost, unknown);
  await a.context().setOffline(true);
  await f.stop();
  await Promise.all(
    pages.map((p) =>
      p
        .getByText(/^Offline/)
        .first()
        .waitFor(),
    ),
  );
  log(f.path, expected, 0);

  await Promise.all([c, d].map((p) => p.context().setOffline(true)));
  const offline = await set(c, "rattata", "name", "Comet");
  expected.push(offline);
  assert.deepEqual(
    await c.evaluate(() => {
      const api = window.nuzlocke.v1;
      return [api.undo(), api.get().members[2].name, api.redo(), api.get().members[2].name];
    }),
    [true, "Biscuit", true, "Comet"],
  );
  expected.push(await set(b, "geodude", "name", "Cairn"));
  const stale = await set(d, "geodude", "name", "Stone");
  await Promise.all(pages.map(saved));
  for (const p of [c, d]) {
    await p.reload();
    await p.getByText("Offline · saved here", { exact: true }).waitFor();
    await monitor(p);
  }
  assert.equal(await c.evaluate(() => window.nuzlocke.v1.get().members[2].name), "Comet");
  assert.equal(await d.evaluate(() => window.nuzlocke.v1.get().members[5].name), "Stone");

  await f.start();
  await Promise.all([a, c].map((p) => p.context().setOffline(false)));
  const recovered = await converge([a, b, c], 136);
  assert.deepEqual(receipts, [unknown]);
  await d.context().setOffline(false);
  await discard(d, stale);
  await converge(pages, 136);
  assert.deepEqual(
    [0, 2, 5].map((i) => recovered.members[i].name),
    ["Orbit", "Comet", "Cairn"],
  );
  await f.stop();
  const edits = log(f.path, expected, 2);
  const [undo, redo] = edits.filter((e) => e.action === "reverse");
  assert.equal(undo.ref, offline);
  assert.equal(redo.ref, undo.id);
  await f.start();
  const fresh = await f.page();
  const final = await converge([...pages, fresh], 136);
  assert.deepEqual(final, recovered);
  const response = await fresh.request.get(new URL("/api/v1/runs/red", fresh.url()).href);
  assert.deepEqual(await response.json(), recovered);
  assert.deepEqual(errors, []);
});

test("remote field edits update just the changed roster row and keep selection local", async (t) => {
  const f = await fixture(t);
  const pages = await Promise.all([f.page(), f.page()]);
  const [writer, reader] = pages;
  const pip = reader.locator("#picker [data-member=pidgey]");
  const sprite = pip.locator("img");
  const original = await sprite.getAttribute("src");
  await reader.locator("#picker [data-member=bulbasaur]").click();
  await reader.evaluate(() => {
    const button = document.querySelector("#picker [data-member=geodude]");
    const party = button.closest("details");
    const query = button.querySelector.bind(button);
    let reads = 0;
    button.querySelector = (selector) => {
      if (selector === "img") reads++;
      return query(selector);
    };
    window.untouched = () => [button.isConnected, button.closest("details") === party, reads];
  });
  await set(writer, "pidgey", "level", 42);
  await set(writer, "pidgey", "name", "Bird");
  await set(writer, "pidgey", "egg", "1");
  await converge(pages, 3);
  assert.deepEqual(await reader.evaluate(() => window.untouched()), [true, true, 0]);
  assert.equal(await pip.getAttribute("data-tooltip"), "Bird (Pidgey) · Lv. 42");
  assert.notEqual(await sprite.getAttribute("src"), original);
  assert.equal(await reader.locator("#name").inputValue(), "Fern");
  assert.equal(await pip.getAttribute("aria-pressed"), "false");
  await pip.click();
  assert.equal(await reader.locator("#picker [aria-pressed=true]").count(), 1);
  assert.equal(await reader.locator("#name").inputValue(), "Bird");
  assert.equal(await reader.locator("#level").inputValue(), "42");
  assert.equal(await writer.evaluate(() => window.nuzlocke.v1.undo()), true);
  await converge(pages, 4);
  assert.equal(await sprite.getAttribute("src"), original);
  await set(writer, "pidgey", "species", "Pidgeotto");
  await set(writer, "pidgey", "slot", 0);
  await converge(pages, 6);
  assert.equal(await sprite.getAttribute("alt"), "Pidgeotto");
  assert.equal(await pip.getAttribute("aria-pressed"), "true");
  assert.equal(await pip.evaluate((button) => button.closest("details").dataset.location), "0");
  assert.equal(await reader.locator("#slot").inputValue(), "0");
});
