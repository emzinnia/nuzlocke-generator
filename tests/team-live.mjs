import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { WebSocketServer } from "ws";
import { fixture, synced } from "./browser-fixture.mjs";

async function page(t) {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => window.nuzlocke.v1.create({ title: "Live", game: "black", starter: "Oshawott", guided: true }));
  await synced(p);
  await p.locator("#game-tab").click();
  await p.locator("#connect-game").click();
  return p;
}

test("correcting an evolved teammate keeps the journal and queued heal through offline approval", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  await p.setViewportSize({ width: 360, height: 790 });
  const [id, member] = await p.evaluate(() => {
    const a = window.nuzlocke.v1;
    const r = a.create({ title: "Black", game: "black", guided: true, starter: "Oshawott",
      starterProfile: { name: "Poppy" } }).run;
    return [r.id, r.members[0].id];
  });
  await synced(p);
  const other = await f.page();
  await other.evaluate((id) => window.nuzlocke.v1.open(id), id);
  await p.click("#game-tab");
  await p.click("#connect-game");
  const d = p.locator("#tracking");
  const original = await p.evaluate(() => {
    const t = window.nuzlocke.v1.tracking;
    t.startLive({ source: "custom" });
    const mon = { key: "starter", species: "Dewott", name: "River", level: 18, hp: 0, maxHp: 53 };
    const next = { key: "second", species: "Pidove", level: 10 };
    const s = t.push({ party: [mon, next] });
    t.push({ party: [next, { ...mon, hp: 53 }] });
    return s.pending.id;
  });
  await d.getByLabel("Match River", { exact: false }).selectOption(member);
  assert(await d.getByRole("button", { name: "Apply changes" }).isDisabled());
  assert(await d.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await d.getByRole("button", { name: "Review matches" }).click();
  const preview = await p.evaluate(() => window.nuzlocke.v1.tracking.state().pending);
  assert.notEqual(preview.id, original);
  assert.equal(preview.candidates[0].member, member);
  assert.deepEqual(preview.added, ["Pidove"]);
  assert.equal(await d.locator(".tracking-alias").innerText(), "In run · Poppy");
  await d.locator(".tracking-loss input[type=checkbox]").check();
  await d.getByLabel("Cause of death for Poppy").fill("Retaliate");
  await d.getByRole("button", { name: "Confirm 1 death" }).click();
  await p.waitForFunction(() => window.nuzlocke.v1.tracking.state().live.queued === 0);
  await p.context().setOffline(false);
  await synced(p);
  await other.waitForFunction(() => window.nuzlocke.v1.runReport().deaths === 1);
  assert.deepEqual(await other.evaluate((member) => {
    const r = window.nuzlocke.v1.get(), m = r.members.find((p) => p.id === member);
    return [r.members.length, m.name, m.species, m.level, m.slot, r.journal.at(-1).causes[member]];
  }, member), [2, "Poppy", "Dewott", 18, 0, "Retaliate"]);
});

test("souldew pairs to one run and player with a private header, records a faint and pins reconnects", async (t) => {
  const p = await page(t);
  const token = "fake-for-local-test";
  let stream;
  const urls = [];
  const state = (hp) => ({ api: 1, run: { id: "abcd1234", gen: 5, game: { name: "Pokémon Black" } },
    players: [{ slot: "p1", name: "Ignored", party: [] }, { slot: "p2", name: "Ash", live: true, location: { name: "Route 3" },
      party: [{ key: "a", name: "Oshawott", level: 9, hp: 20, maxHp: 20 },
        { key: "b", name: "Pidove", nickname: "Pip", level: 9, hp, maxHp: 23 }] }] });
  const write = (hp, online = true) => {
    const data = state(hp);
    data.players[1].live = online;
    stream.write("event: state\ndata: " + JSON.stringify(data) + "\n\n");
  };
  const server = createServer((req, res) => {
    res.setHeader("Access-Control-Allow-Origin", new URL(p.url()).origin);
    res.setHeader("Access-Control-Allow-Headers", "Authorization,Cache-Control");
    res.setHeader("Access-Control-Allow-Private-Network", "true");
    if (req.method === "OPTIONS") return res.end();
    assert.equal(req.headers.authorization, "Bearer " + token);
    urls.push(req.url);
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    stream = res;
    write(23);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  const d = p.locator("#tracking");
  await d.getByRole("button", { name: "souldew", exact: true }).click();
  await d.getByLabel("Player slot").selectOption("p2");
  await d.getByLabel("Local port").fill(String(server.address().port));
  await d.getByLabel("API token").fill(token);
  await d.getByText("Connect souldew", { exact: true }).filter({ visible: true }).last().click();
  await d.getByText("Apply changes").click();
  await synced(p);
  assert.deepEqual(urls, ["/api/v1/runs/current/events?lang=en"]);
  write(23, false);
  await d.getByText(/player offline/).waitFor();
  write(0);
  await d.getByText("Observed at 0 HP").waitFor();
  const gap = await p.evaluate(async () => (await window.nuzlocke.v1.tracking.refresh()).pending);
  assert(!gap.candidates[0].confirmed);
  assert(gap.warnings.some((w) => w.startsWith("Reconnected")));
  await d.getByRole("button", { name: "Skip", exact: true }).click();
  write(23);
  await p.waitForFunction(() => window.nuzlocke.v1.tracking.state().party[1].hp === 23);
  write(0);
  await d.getByText(/Fainted · 23 → 0 HP/).waitFor();
  await d.locator(".tracking-loss input[type=checkbox]").check();
  await d.getByText("Confirm 1 death", { exact: true }).click();
  await synced(p);
  stream.end();
  await p.waitForFunction(() => window.nuzlocke.v1.tracking.state().live.network.includes("Retrying"));
  await p.waitForFunction(() => !window.nuzlocke.v1.tracking.state().live.network);
  assert.equal(urls[1], "/api/v1/runs/abcd1234/events?lang=en");
  const result = await p.evaluate((token) => {
    const api = window.nuzlocke.v1;
    const s = api.tracking.state();
    return [s.live.player, s.live.label, s.losses, api.get().members.filter((m) => m.slot).length,
      JSON.stringify([s, api.get(), localStorage, sessionStorage]).includes(token)];
  }, token);
  assert.deepEqual(result, ["p2", "Ash", 1, 1, false]);
  await d.getByText("Disconnect").click();
});

test("PokéLink classic socket selects a player, handles slot deltas, and deduplicates a reported death", async (t) => {
  const p = await page(t);
  const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  t.after(() => { for (const client of server.clients) client.terminate(); server.close(); });
  await once(server, "listening");
  let socket;
  const send = (event, data) => socket.send("42" + JSON.stringify([event, data]));
  const pokemon = { pid: 8, speciesName: "Pidove", nickname: "Pip", level: 9, hp: { current: 16, max: 16 } };
  server.on("connection", (peer, req) => {
    socket = peer;
    assert.equal(req.url, "/socket.io/?EIO=3&transport=websocket");
    socket.send('0{"sid":"test","pingInterval":25000}');
    socket.send("40");
    send("client:players:list", [{ username: "Red", party: [] }, { username: "Blue", party: [
      { slotId: 1, pokemon: { pid: 7, speciesName: "Oshawott", level: 9, hp: { current: 21, max: 21 } } },
      { slotId: 2, pokemon },
    ], trainer: { game: { generation: 5, friendlyName: "Black" } } }]);
  });
  await p.evaluate((port) => {
    const t = window.nuzlocke.v1.tracking;
    t.configure({ deaths: "automatic" });
    t.startLive({ source: "pokelink", port, player: "Blue" });
  }, server.address().port);
  await p.getByText("Apply changes", { exact: true }).click();
  await synced(p);
  send("client:party:updated", { username: "Blue", update: { party: [{ slotId: 2, pokemon: { ...pokemon, level: 10 } }] } });
  await p.waitForFunction(() => window.nuzlocke.v1.get().members.some((m) => m.level === 10));
  send("player:party:death", { username: "Red", pokemon });
  send("player:party:death", { username: "Blue", pokemon: { ...pokemon, level: 10 } });
  send("player:party:death", { username: "Blue", pokemon: { ...pokemon, level: 10 } });
  await p.waitForFunction(() => window.nuzlocke.v1.tracking.state().losses === 1);
  await synced(p);
  const result = await p.evaluate(() => {
    const a = window.nuzlocke.v1;
    a.tracking.disconnect();
    return [a.get().journal.flatMap((e) => e.deaths ?? []).length, a.get().members.filter((m) => m.slot).length];
  });
  assert.deepEqual(result, [1, 1]);
});

test("undo dismisses the current faint, then a recovery allows the next drop", async t => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => {
    const a = window.nuzlocke.v1;
    a.create({ game: "black", guided: true });
    const tracker = a.tracking;
    tracker.startLive({ source: "custom" });
    tracker.configure({ deaths: "automatic" });
    window.observe = (hp, time) => tracker.push({ time, party: [
      { key: "a", species: "Oshawott", level: 15, hp: 40, maxHp: 40 },
      { key: "b", species: "Pidove", level: 12, hp, maxHp: 30 },
    ] });
    tracker.apply(window.observe(30, "1:00:00").pending.id);
    window.observe(0, "1:00:01");
  });
  await synced(p);
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.tracking.state().losses), 1);
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.undo()), true);
  await synced(p);
  assert.deepEqual(await p.evaluate(() => {
    const a = window.nuzlocke.v1;
    const still = window.observe(0, "1:00:02");
    return [still.party[1].fallen, still.losses, !!still.pending, a.get().journal.flatMap(e => e.deaths ?? [])];
  }), [false, 0, false, []]);
  const next = await p.evaluate(() => {
    window.observe(30, "1:00:03");
    return window.observe(0, "1:00:04").pending;
  });
  assert.equal(next.candidates.length, 1);
  assert.equal(next.candidates[0].reason, "Fainted · 30 → 0 HP");
  assert.ok(next.warnings.some(w => w.includes("edited since the last sync")));
});

test("waiting frames and a pause keep the live loss form intact, including focus and the cause", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => {
    const a = window.nuzlocke.v1;
    a.create({ game: "black", guided: true });
    const t = a.tracking;
    t.startLive({ source: "custom" });
    const first = { key: "a", species: "Oshawott", level: 15, hp: 40, maxHp: 40 };
    const second = { key: "b", name: "Pip", species: "Pidove", level: 12, hp: 30, maxHp: 30 };
    t.apply(t.push({ party: [first, second] }).pending.id);
    t.push({ party: [first, { ...second, hp: 0 }] });
    window.heal = () => t.push({ party: [first, second] });
  });
  await synced(p);
  await p.click("#game-tab");
  await p.click("#connect-game");
  const d = p.locator("#tracking");
  const cause = d.getByLabel("Cause of death for Pip");
  await d.locator(".tracking-loss input[type=checkbox]").check();
  await cause.fill("Rock Slide");
  await p.evaluate(() => { window.heal(); window.heal(); });
  await d.getByText("1 update waiting", { exact: true }).waitFor();
  assert(await cause.evaluate((input) => input === document.activeElement));
  await d.getByRole("button", { name: "Pause", exact: true }).click();
  await d.getByRole("button", { name: "Resume", exact: true }).click();
  await p.evaluate(() => window.heal());
  await d.getByText("2 updates waiting", { exact: true }).waitFor();
  await d.getByRole("button", { name: "Close", exact: true }).click();
  await p.click("#connect-game");
  assert.equal(await cause.inputValue(), "Rock Slide");
  await d.getByRole("button", { name: "Confirm 1 death", exact: true }).click();
  await synced(p);
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.runReport().memorial.map((m) => m.cause)), ["Rock Slide"]);
});

test("the live review shows both slot moves when a pair switches places", async (t) => {
  const p = await page(t);
  await p.evaluate(() => {
    const t = window.nuzlocke.v1.tracking;
    t.configure({ automatic: false });
    t.startLive({ source: "custom" });
    const party = [{ key: "a", species: "Oshawott", level: 8 }, { key: "b", species: "Pidove", level: 7 }];
    t.apply(t.push({ party }).pending.id);
    t.push({ party: party.reverse() });
  });
  const changes = p.locator("#tracking .tracking-changes .save-difference");
  assert.deepEqual(await changes.allTextContents(), ["Pidove · Party slot 2 → 1", "Oshawott · Party slot 1 → 2"]);
});

test("live wipe review records one selected death offline and shares the team on reconnect", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const id = await p.evaluate(() => {
    const a = window.nuzlocke.v1;
    const id = a.create({ title: "Battle review", game: "black", guided: true, starter: "Oshawott" }).run.id;
    const tracker = a.tracking;
    tracker.startLive({ source: "custom" });
    const party = [{ key: "starter", species: "Oshawott", level: 17, hp: 41, maxHp: 41 },
      { key: "pip", species: "Pidove", name: "Pip", level: 13, hp: 29, maxHp: 30 }];
    tracker.apply(tracker.push({ party }).pending.id);
    tracker.push({ party, opponent: "Lenora", wipe: true });
    return id;
  });
  await synced(p);
  const other = await f.page();
  await other.waitForFunction((id) => window.nuzlocke.v1.list().some((r) => r.id === id), id);
  await other.evaluate((id) => window.nuzlocke.v1.open(id), id);
  await p.locator("#game-tab").click();
  await p.locator("#connect-game").click();
  const d = p.locator("#tracking");
  await d.getByText("Review possible wipe").waitFor();
  await d.getByLabel("Battle result", { exact: true }).selectOption("wipe");
  assert.equal(await d.getByLabel("Guide battle", { exact: true }).inputValue(), "Lenora");
  await d.getByLabel("Battle note").fill("Last stand");
  await d.locator(".tracking-loss input[type=checkbox]").last().check();
  await d.getByLabel("Cause of death for Pip").fill("Retaliate");
  await p.setViewportSize({ width: 360, height: 760 });
  assert(await d.evaluate((node) => node.scrollWidth <= node.clientWidth));
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.getByText("Offline", { exact: true }).waitFor();
  await d.getByRole("button", { name: "Record wipe & 1 death", exact: true }).click();
  await p.waitForFunction(() => window.nuzlocke.v1.get().journal.at(-1)?.wipe);
  await p.context().setOffline(false);
  await synced(p);
  await other.waitForFunction(() => window.nuzlocke.v1.get().journal.at(-1)?.wipe);
  const e = await other.evaluate(() => window.nuzlocke.v1.get().journal.at(-1));
  assert.deepEqual(e.team.map((m) => m.species), ["Oshawott", "Pidove"]);
  assert.deepEqual(e.deaths, [e.team[1].member]);
  assert.equal(e.causes[e.deaths[0]], "Retaliate");
  assert.equal(e.note, "Last stand");
  assert.equal(await p.evaluate(() => window.nuzlocke.v1.undo()), true);
  await synced(p);
  await other.waitForFunction(() => window.nuzlocke.v1.get().members.every((m) => m.slot) &&
    !window.nuzlocke.v1.get().journal.some((e) => e.wipe));
});
