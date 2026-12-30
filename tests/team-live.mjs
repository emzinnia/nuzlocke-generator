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

test("souldew pairs to one run and player with a private header, records a faint and pins reconnects", async (t) => {
  const p = await page(t);
  const token = "fake-for-local-test";
  let stream;
  const urls = [];
  const state = (hp) => ({ api: 1, run: { id: "abcd1234", gen: 5, game: { name: "Pokémon Black" } },
    players: [{ slot: "p1", name: "Ignored", party: [] }, { slot: "p2", name: "Ash", live: true, location: { name: "Route 3" },
      party: [{ key: "a", name: "Oshawott", level: 9, hp: 20, maxHp: 20 },
        { key: "b", name: "Pidove", nickname: "Pip", level: 9, hp, maxHp: 23 }] }] });
  const write = (hp) => stream.write("event: state\ndata: " + JSON.stringify(state(hp)) + "\n\n");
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
