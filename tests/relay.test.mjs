// Two hosted servers share one database and one relay channel, standing in
// for two Vercel instances. People on different instances see each other's
// edits, presence and revocations.
import assert from "node:assert/strict";
import { test } from "node:test";
import { once, on } from "node:events";
import { createServer } from "node:http";
import { WebSocket } from "ws";
import { createClient } from "../api/client.mjs";
import { advance } from "../src/publication.ts";
import { attach, closeRevoked, ownerProtocol, shareProtocol } from "../server.mjs";
import { database, postgres, redis } from "./database.mjs";

const skip = !(postgres && redis) && "Set TEST_DATABASE_URL and TEST_REDIS_URL.";
const key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString("base64url");

async function cluster(t) {
  const { database: shared } = database();
  const channel = "test:" + crypto.randomUUID();
  const servers = [];
  for (let i = 0; i < 2; i++) {
    const http = createServer();
    const handler = attach(http, ":memory:", {
      hosted: true,
      database: shared,
      relay: { url: redis, channel },
    });
    http.on("request", handler);
    http.listen(0, "127.0.0.1");
    await once(http, "listening");
    await handler.ready;
    servers.push({ http, origin: "http://127.0.0.1:" + http.address().port });
  }
  const sockets = [];
  t.after(async () => {
    for (const s of sockets) s.terminate();
    for (const { http } of servers) await new Promise((r) => http.close(r));
  });
  function connect(server, protocol) {
    const socket = new WebSocket(server.origin.replace("http", "ws") + "/sync", [protocol], {
      origin: server.origin,
    });
    sockets.push(socket);
    const inbox = [];
    const events = on(socket, "message", { signal: AbortSignal.timeout(60000) });
    const closed = new Promise((r) => socket.once("close", (code) => r(code)));
    return {
      socket,
      closed,
      send: (m) => socket.send(JSON.stringify(m)),
      async next(match) {
        for (;;) {
          const found = inbox.findIndex(match);
          if (found >= 0) return inbox.splice(found, 1)[0];
          const {
            value: [data],
          } = await events.next();
          inbox.push(JSON.parse(data));
        }
      },
    };
  }
  return { servers, connect };
}

async function sees(peer, names) {
  for (;;) {
    const m = await peer.next((m) => Array.isArray(m.people));
    if (JSON.stringify(m.people.map((p) => p.name).sort()) === JSON.stringify(names)) return m;
  }
}

test("party resize, a bulk move, clearing a box and undo each publish a single usable delta", { skip }, async (t) => {
  const { servers: [a, b], connect } = await cluster(t);
  const api = createClient(a.origin + "/api/v1", { key: key() });
  const { run } = await api.create({ title: "Roster relay", game: "red", guided: true, starter: "Squirtle" });
  const { secret } = await api.changeAccess(run.id, { action: "invite", role: "viewer", label: "Guest" });
  const guest = connect(b, shareProtocol + secret);
  let received = (await guest.next((m) => m.scope)).others[0];
  guest.send("nuzlocke.edits.v1");
  await sees(guest, ["Guest"]);
  async function send(input) {
    const result = await api.command(received, input);
    const { delta } = await guest.next((m) => m.id === result.id);
    assert.equal(delta.previous, received.revision);
    received = advance(received, delta);
    assert.deepEqual(received, result.run);
    return result.id;
  }
  await send({ action: "partySize", size: 9 });
  const added = await send({ action: "add", species: "Pidgey" });
  await send({ action: "bulk", members: [added, run.members[0].id], destination: "0", values: { level: "+2" } });
  const boxed = received.members;
  assert.ok(boxed.every((m) => m.slot === 0));
  const clear = await send({ action: "removeMany", boxId: "0" });
  assert.equal(received.members.length, 0);
  await send({ action: "reverse", ref: clear });
  assert.deepEqual(received.members, boxed);
});

test("edits, presence and revocation cross instances", { skip }, async (t) => {
  const {
    servers: [a, b],
    connect,
  } = await cluster(t);
  const owner = key();
  const api = createClient(a.origin + "/api/v1", { key: owner });
  const { run } = await api.create({ title: "Across" });
  const { secret, share } = await api.changeAccess(run.id, {
    action: "invite",
    role: "viewer",
    label: "Kit",
  });

  const host = connect(a, ownerProtocol + owner);
  await host.next((m) => m.scope);
  host.send("nuzlocke.edits.v1");
  const guest = connect(b, shareProtocol + secret);
  const hello = await guest.next((m) => m.scope);
  assert.equal(hello.others[0].id, run.id);
  guest.send("nuzlocke.edits.v1");

  // Each side sees the other, though they are on different instances.
  await sees(guest, ["Kit", "Owner"]);
  await sees(host, ["Kit", "Owner"]);

  // An edit on A reaches the guest on B as an incremental delivery.
  const current = await api.get(run.id);
  const rename = {
    action: "rename",
    id: crypto.randomUUID(),
    runId: run.id,
    title: "Renamed on A",
    base: current.titleVersion,
  };
  host.send(rename);
  assert.equal((await host.next((m) => m.id === rename.id)).status, "accepted");
  const delivery = await guest.next((m) => m.id === rename.id);
  assert.equal(delivery.status, "accepted");
  assert.equal(delivery.after, hello.head);
  assert.deepEqual(delivery.delta.edit, rename);

  // Another owner's connection on B is invisible to both.
  const stranger = connect(b, ownerProtocol + key());
  await stranger.next((m) => m.scope);
  await sees(stranger, ["Owner"]);

  // A chosen name crosses instances, and so do pointers, but only to people
  // who can see the run.
  guest.send({ identity: { name: "Kit", icon: "Pichu", shiny: true } });
  const named = await host.next((m) => m.people?.some((p) => p.icon === "Pichu"));
  assert.equal(named.people.find((p) => p.icon === "Pichu").shiny, true);
  const at = [["stage", 0.5, 0.5]];
  host.send({ cursor: { run: run.id, at } });
  assert.deepEqual((await guest.next((m) => m.cursor)).cursor.at, at);
  guest.send({ cursor: { run: run.id, at: [["timeline", 0.1, 0.2]] } });
  assert.equal((await host.next((m) => m.cursor)).cursor.at[0][0], "timeline");
  const strangerSaw = await Promise.race([
    stranger.next((m) => m.cursor).then(() => "a pointer"),
    new Promise((r) => setTimeout(() => r("nothing"), 500)),
  ]);
  assert.equal(strangerSaw, "nothing");

  // Revoking on A closes the guest's socket on B and updates A's presence.
  await api.changeAccess(run.id, { action: "revoke", share: share.id });
  assert.equal(await guest.closed, closeRevoked);
  await sees(host, ["Owner"]);
});
