import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { gunzipSync } from "node:zlib";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocket } from "ws";
import { createClient } from "../api/client.mjs";
import { database } from "./database.mjs";
import { attach, closeRevoked, ownerProtocol, shareProtocol } from "../server.mjs";
import { editProtocol } from "../src/publication.ts";

async function fixture(t, hosted = false) {
  const dir = mkdtempSync(join(tmpdir(), "nuz-share-"));
  const store = database();
  let http, origin;
  const sockets = new Set();
  async function start() {
    http = createServer();
    http.on("request", attach(http, join(dir, "db.sqlite"), { hosted, ...store }));
    http.listen(0, "127.0.0.1");
    await once(http, "listening");
    origin = "http://127.0.0.1:" + http.address().port;
  }
  async function stop() {
    for (const s of sockets) s.terminate();
    if (http.listening) await new Promise((r) => http.close(r));
  }
  await start();
  t.after(async () => {
    await stop();
    rmSync(dir, { recursive: true, force: true });
  });

  // Collect messages from the first one on, so no publication can be missed.
  // A secret is an invite; { owner } is an owner key.
  function connect(secret, from = origin) {
    const protocols =
      typeof secret === "object"
        ? [ownerProtocol + secret.owner]
        : secret
          ? [shareProtocol + secret]
          : [];
    const socket = new WebSocket(origin.replace("http", "ws") + "/sync", protocols, {
      origin: from,
    });
    sockets.add(socket);
    const inbox = [];
    const waiters = [];
    socket.on("message", (raw) => {
      inbox.push(JSON.parse(raw.toString()));
      for (const w of waiters.splice(0)) w();
    });
    const closed = new Promise((resolve) => socket.on("close", (code) => resolve(code)));
    socket.on("error", () => {});
    async function next(match, timeout = 2000) {
      const deadline = Date.now() + timeout;
      for (;;) {
        const i = inbox.findIndex(match);
        if (i !== -1) return inbox.splice(i, 1)[0];
        const left = deadline - Date.now();
        if (left <= 0) throw new Error("No matching message");
        await Promise.race([
          new Promise((r) => waiters.push(r)),
          new Promise((r) => setTimeout(r, left)),
        ]);
      }
    }
    async function open() {
      const hello = await next((m) => m.protocol === editProtocol);
      socket.send(JSON.stringify(editProtocol));
      return hello;
    }
    return { socket, inbox, next, open, closed, send: (edit) => socket.send(JSON.stringify(edit)) };
  }
  const settle = () => new Promise((r) => setTimeout(r, 150));
  return {
    origin: () => origin,
    api: (key) => createClient(origin + "/api/v1", { key }),
    connect,
    settle,
    restart: async () => {
      await stop();
      await start();
    },
  };
}

const rename = (run, title) => ({
  action: "rename",
  id: crypto.randomUUID(),
  runId: run.id,
  title,
  base: run.titleVersion ?? "",
});

test("an editor invite sees and edits only its run", async (t) => {
  const { api, connect, settle } = await fixture(t);
  const client = api();
  const { run: shared } = await client.create({ title: "Shared" });
  const invite = await client.changeAccess(shared.id, {
    action: "invite",
    role: "editor",
    label: "Sam",
  });
  assert.equal(invite.status, "accepted");
  assert.match(invite.secret, /^[\w-]{32}$/);

  const owner = connect();
  await owner.open();
  const editor = connect(invite.secret);
  const hello = await editor.open();
  assert.deepEqual(hello.scope, { run: shared.id, role: "editor" });
  assert.equal(hello.state, undefined, "a guest never receives Red");
  assert.deepEqual(
    hello.others.map((r) => r.id),
    [shared.id],
  );
  assert.equal(hello.head, shared.revision);

  // Edits to another run never reach the guest.
  const red = await client.get("red");
  await client.command(red, { action: "rename", title: "Private" });
  await owner.next((m) => m.status === "accepted");
  await settle();
  assert.equal(
    editor.inbox.filter((m) => m.status === "accepted").length,
    0,
    "no publication for an unrelated run",
  );

  // The guest checks continuity against the last revision it received.
  const edit = rename(shared, "Shared together");
  editor.send(edit);
  const mine = await editor.next((m) => m.id === edit.id);
  assert.equal(mine.after, shared.revision);
  assert.equal(mine.delta.edit.title, "Shared together");
  const seen = await owner.next((m) => m.id === edit.id);
  assert.equal(seen.delta.revision, mine.delta.revision);

  const latest = await client.get(shared.id);
  await client.command(latest, { action: "rename", title: "Owner title" });
  const next = await editor.next((m) => m.status === "accepted");
  assert.equal(next.after, mine.delta.revision);

  editor.send("ping");
  const pong = await editor.next((m) => m.pong);
  assert.equal(pong.head, next.delta.revision);

  // Writes outside the run and run-level actions are refused.
  for (const attempt of [
    rename(red, "Hijack"),
    { action: "delete", id: crypto.randomUUID(), runId: shared.id },
  ]) {
    editor.send(attempt);
    const reply = await editor.next((m) => m.id === attempt.id);
    assert.equal(reply.status, "forbidden");
    assert.equal(reply.runId, shared.id);
  }
  assert.equal((await client.get("red")).title, "Private");
  assert.ok(!(await client.get(shared.id)).deleted);
});

test("a viewer can read but never write", async (t) => {
  const { api, connect } = await fixture(t);
  const client = api();
  const { run } = await client.create({ title: "Watch" });
  const { secret } = await client.changeAccess(run.id, { action: "invite", role: "viewer" });
  const viewer = connect(secret);
  const hello = await viewer.open();
  assert.equal(hello.scope.role, "viewer");

  const attempt = rename(run, "Nope");
  viewer.send(attempt);
  assert.equal((await viewer.next((m) => m.id === attempt.id)).status, "forbidden");
  assert.equal((await client.get(run.id)).title, "Watch");

  await client.command(run, { action: "rename", title: "Live" });
  const update = await viewer.next((m) => m.status === "accepted");
  assert.equal(update.delta.edit.title, "Live");
});

test("revoking an invite disconnects the guest for good", async (t) => {
  const { api, connect, restart } = await fixture(t);
  const client = api();
  const { run } = await client.create({ title: "Revocable" });
  const { share, secret } = await client.changeAccess(run.id, { action: "invite", role: "editor" });

  const editor = connect(secret);
  await editor.open();
  const revoked = await client.changeAccess(run.id, { action: "revoke", share: share.id });
  assert.equal(revoked.status, "revoked");
  assert.ok(revoked.share.revoked);
  assert.equal(await editor.closed, closeRevoked);

  // The same secret is refused after a restart too.
  await restart();
  const again = connect(secret);
  assert.equal(await again.closed, closeRevoked);
  assert.equal(again.inbox.length, 0, "a revoked guest receives no run data");

  // Unknown secrets get the same final answer.
  const unknown = connect("x".repeat(32));
  assert.equal(await unknown.closed, closeRevoked);
  assert.equal(unknown.inbox.length, 0);
});

test("invites survive a restart and deleting the run ends them", async (t) => {
  const { api, connect, restart } = await fixture(t);
  let client = api();
  const { run } = await client.create({ title: "Durable" });
  const { secret } = await client.changeAccess(run.id, { action: "invite", role: "editor" });
  await restart();
  client = api();
  const editor = connect(secret);
  assert.equal((await editor.open()).scope.run, run.id);

  await client.command(run, { action: "delete" });
  assert.equal(await editor.closed, closeRevoked);
});

test("a guest must sync from the origin that served it", async (t) => {
  const { api, connect } = await fixture(t);
  const client = api();
  const { run } = await client.create({ title: "Origin" });
  const { secret } = await client.changeAccess(run.id, { action: "invite", role: "editor" });
  const foreign = connect(secret, "https://example.com");
  const code = await foreign.closed;
  assert.notEqual(code, closeRevoked);
  assert.equal(foreign.inbox.length, 0);
});

test("the access API lists invites without secrets and retries safely", async (t) => {
  const { api } = await fixture(t);
  const client = api();
  const { run } = await client.create({ title: "Listed" });
  const key = crypto.randomUUID();
  const first = await client.changeAccess(
    run.id,
    { action: "invite", role: "viewer", label: "Stream" },
    key,
  );
  const retry = await client.changeAccess(
    run.id,
    { action: "invite", role: "viewer", label: "Stream" },
    key,
  );
  assert.equal(retry.status, "duplicate");
  assert.equal(retry.secret, first.secret);
  assert.equal(retry.share.id, first.share.id);
  await assert.rejects(client.changeAccess(run.id, { action: "invite", role: "editor" }, key), {
    status: 409,
  });

  const { shares } = await client.access(run.id);
  assert.equal(shares.length, 1);
  assert.deepEqual(Object.keys(shares[0]).sort(), [
    "created",
    "id",
    "label",
    "revoked",
    "role",
    "run",
  ]);
  assert.equal(shares[0].label, "Stream");
  assert.ok(!JSON.stringify(shares).includes(first.secret));

  await assert.rejects(client.changeAccess(run.id, { action: "invite", role: "owner" }), {
    status: 400,
  });
  await assert.rejects(
    client.changeAccess(run.id, { action: "invite", role: "editor", label: " " }),
    { status: 400 },
  );
  await assert.rejects(
    client.changeAccess(run.id, { action: "revoke", share: crypto.randomUUID() }),
    { status: 404 },
  );
  // A share for one run cannot be revoked through another.
  const red = await client.get("red");
  await assert.rejects(client.changeAccess(red.id, { action: "revoke", share: first.share.id }), {
    status: 404,
  });
});

test("presence names people per run and marks your own entry", async (t) => {
  const { api, connect } = await fixture(t);
  const client = api();
  const { run: first } = await client.create({ title: "First" });
  const { run: second } = await client.create({ title: "Second" });
  const sam = await client.changeAccess(first.id, { action: "invite", role: "editor", label: "Sam" });
  const kit = await client.changeAccess(second.id, { action: "invite", role: "viewer", label: "Kit" });

  const owner = connect();
  await owner.open();
  const editor = connect(sam.secret);
  await editor.open();
  const viewer = connect(kit.secret);
  await viewer.open();

  const latest = async (peer, size) => {
    let last;
    for (;;) {
      last = await peer.next((m) => Array.isArray(m.people));
      if (last.people.length === size) return last;
    }
  };
  const seen = await latest(owner, 3);
  assert.deepEqual(
    seen.people.map((p) => [p.name, p.role, p.run ?? null, !!p.self]).sort(),
    [
      ["Kit", "viewer", second.id, false],
      ["Owner", "owner", null, true],
      ["Sam", "editor", first.id, false],
    ],
  );
  // A guest never learns about other runs or their guests.
  const forSam = await latest(editor, 2);
  assert.deepEqual(
    forSam.people.map((p) => [p.name, p.role, p.run ?? null, !!p.self]).sort(),
    [
      ["Owner", "owner", null, false],
      ["Sam", "editor", null, true],
    ],
  );
  assert.equal(forSam.count, 2);

  editor.socket.close();
  const after = await latest(owner, 2);
  assert.ok(!after.people.some((p) => p.name === "Sam"));
});

test("people choose how they appear, and pointers reach only those who can see the run", async (t) => {
  const { api, connect, settle } = await fixture(t, true);
  const alice = key(),
    bob = key();
  const { run: mine } = await api(alice).create({ title: "Shared" });
  const { run: other } = await api(alice).create({ title: "Private" });
  await api(bob).create({ title: "Bob's" });
  const sam = await api(alice).changeAccess(mine.id, { action: "invite", role: "editor" });
  const kit = await api(alice).changeAccess(other.id, { action: "invite", role: "viewer" });

  const owner = connect({ owner: alice });
  await owner.open();
  const editor = connect(sam.secret);
  await editor.open();
  const viewer = connect(kit.secret);
  await viewer.open();
  const stranger = connect({ owner: bob });
  await stranger.open();
  await settle();

  // A chosen name and Pokémon replace the invite's label for everyone.
  editor.send({ identity: { name: "  Sam  ", icon: "Eevee", shiny: true } });
  const named = await owner.next((m) => m.people?.some((p) => p.name === "Sam"));
  const entry = named.people.find((p) => p.name === "Sam");
  assert.equal(entry.icon, "Eevee");
  assert.equal(entry.shiny, true);
  assert.equal(entry.share, sam.share.id, "owners see which link a guest used");
  assert.match(entry.id, /^[\w-]{36}$/);
  const forSam = await editor.next((m) => m.people?.some((p) => p.self && p.name === "Sam"));
  assert.ok(forSam.people.every((p) => p.share === undefined), "guests never see link IDs");

  // A pointer on the shared run reaches its owner and its guest, nobody else.
  const at = [["stage", 0.25, 0.5], ["result", 0.4, 0.5]];
  owner.send({ cursor: { run: mine.id, at } });
  const seen = await editor.next((m) => m.cursor);
  assert.deepEqual(seen.cursor, { id: named.people.find((p) => p.self).id, run: mine.id, at });
  editor.send({ cursor: { run: mine.id, at: [["details", 0.5, 0.5]] } });
  assert.equal((await owner.next((m) => m.cursor)).cursor.id, entry.id);
  // A pointer on another run reaches only that run's people.
  await new Promise((r) => setTimeout(r, 40));
  owner.send({ cursor: { run: other.id, at } });
  await viewer.next((m) => m.cursor?.run === other.id);
  // A guest cannot point at a run it doesn't hold.
  await new Promise((r) => setTimeout(r, 40));
  editor.send({ cursor: { run: other.id, at } });
  await new Promise((r) => setTimeout(r, 40));
  owner.send({ cursor: null });
  assert.equal((await editor.next((m) => m.cursor?.gone)).cursor.gone, true);
  await settle();
  assert.equal(stranger.inbox.filter((m) => m.cursor).length, 0);
  assert.equal(viewer.inbox.filter((m) => m.cursor && !m.cursor.gone).length, 0, "only the one for its run");
  assert.equal(editor.inbox.filter((m) => m.cursor?.run === other.id).length, 0);
  assert.equal(owner.inbox.filter((m) => m.cursor?.run === other.id).length, 0);

  // Bad presence messages end the connection.
  for (const bad of [
    { identity: { name: "x".repeat(25), icon: "Eevee", shiny: false } },
    { identity: { name: "Sam", icon: "<script>", shiny: false } },
    { identity: { name: "Sam", icon: "Eevee", shiny: "yes" } },
    { identity: { name: "Sam", icon: "Eevee", shiny: false, admin: true } },
    { cursor: { run: mine.id, at: [["body", 0.5, 0.5]] } },
    { cursor: { run: mine.id, at: [["stage", 9, 0.5]] } },
  ]) {
    const peer = connect(sam.secret);
    await peer.open();
    peer.send(bad);
    assert.equal(await peer.closed, 1008, JSON.stringify(bad));
  }
});

const key = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Buffer.from(bytes).toString("base64url");
};

test("a hosted server has no superuser and keeps each owner's runs apart", async (t) => {
  const { api, connect, origin } = await fixture(t, true);
  // Without a key there is no access at all, even from loopback.
  await assert.rejects(api().list(), { status: 401 });
  const stranger = connect();
  assert.notEqual(await stranger.closed, closeRevoked);
  assert.equal(stranger.inbox.length, 0);
  const bad = await fetch(origin() + "/api/v1/runs", { headers: { Authorization: "Bearer nope" } });
  assert.equal(bad.status, 401);

  const alice = key(),
    bob = key();
  const a = api(alice),
    b = api(bob);
  assert.deepEqual(await a.list(), [], "no shared Red run");
  const { run: mine } = await a.create({ title: "Alice's run" });
  assert.deepEqual(
    (await a.list()).map((r) => r.id),
    [mine.id],
  );
  assert.deepEqual(await b.list(), []);
  await assert.rejects(b.get(mine.id), { status: 404 });
  await assert.rejects(b.get("red"), { status: 404 });
  await assert.rejects(b.command(mine, { action: "rename", title: "Bob's now" }), { status: 404 });
  await assert.rejects(
    b.changeAccess(mine.id, { action: "invite", role: "editor" }),
    { status: 404 },
  );
  // OBS sources only exist on a local server.
  await assert.rejects(a.stream(mine.id), { status: 403 });

  // Sockets follow the same ownership.
  const aliceSocket = connect({ owner: alice });
  const hello = await aliceSocket.open();
  assert.deepEqual(hello.scope, { role: "owner" });
  assert.equal(hello.state, undefined);
  assert.deepEqual(
    hello.others.map((r) => r.id),
    [mine.id],
  );
  assert.equal(hello.head, mine.revision);
  const bobSocket = connect({ owner: bob });
  assert.deepEqual((await bobSocket.open()).others, []);

  // A run created over the socket belongs to its creator and arrives with `after`.
  const create = {
    action: "create",
    id: crypto.randomUUID(),
    title: "Made live",
    game: "red",
  };
  bobSocket.send(create);
  const made = await bobSocket.next((m) => m.id === create.id);
  assert.equal(made.status, "accepted");
  assert.equal(made.after, 0);
  assert.equal(made.others[0].id, create.id);
  assert.deepEqual(
    (await b.list()).map((r) => r.id),
    [create.id],
  );

  // Alice's edits never reach Bob, and Bob cannot touch Alice's run.
  await a.command(mine, { action: "rename", title: "Still Alice's" });
  await aliceSocket.next((m) => m.status === "accepted");
  const attempt = rename(mine, "Bob was here");
  bobSocket.send(attempt);
  const refused = await bobSocket.next((m) => m.id === attempt.id);
  assert.equal(refused.status, "forbidden");
  assert.equal(refused.revision, 0, "no hint about another owner's run");
  assert.equal((await a.get(mine.id)).title, "Still Alice's");
  assert.ok(!bobSocket.inbox.some((m) => m.delta?.edit.runId === mine.id));

  // Presence: an owner sees its own connections and its guests, not other owners.
  const { secret } = await a.changeAccess(mine.id, { action: "invite", role: "viewer", label: "Kit" });
  const guest = connect(secret);
  await guest.open();
  const seen = async (peer, names) => {
    for (;;) {
      const m = await peer.next((m) => Array.isArray(m.people));
      const got = m.people.map((p) => p.name).sort();
      if (JSON.stringify(got) === JSON.stringify(names)) return m;
    }
  };
  await seen(aliceSocket, ["Kit", "Owner"]);
  await seen(guest, ["Kit", "Owner"]);
  await seen(bobSocket, ["Owner"]);
});

test("a Soul Link swaps view links between two owners", async (t) => {
  const { api, connect, restart, settle } = await fixture(t, true);
  let [a, b, c] = ["a", "b", "c"].map((x) => api(x.repeat(32)));
  const { run: mine } = await a.create({ title: "Mine" });
  const { run: theirs } = await b.create({ title: "Theirs" });
  const { run: other } = await c.create({ title: "Other" });
  const refused = (work, status) => assert.rejects(work, (e) => e.status === status);

  const key = crypto.randomUUID();
  const invite = await a.changeAccess(mine.id, { action: "link" }, key);
  assert.equal(invite.share.role, "viewer");
  assert.equal(invite.share.link, true);
  assert.equal((await a.changeAccess(mine.id, { action: "link" }, key)).secret, invite.secret);
  assert.equal((await a.access(mine.id)).link, undefined, "an unanswered invite is not a link");
  await refused(a.partner(mine.id), 404);

  // An ordinary view link can't be used to join, and only your own run can.
  const plain = await a.changeAccess(mine.id, { action: "invite", role: "viewer" });
  const joining = (secret) => ({ action: "join", secret });
  await refused(b.changeAccess(theirs.id, joining(plain.secret)), 404);
  await refused(b.changeAccess(theirs.id, joining("x".repeat(32))), 404);
  await refused(b.changeAccess(theirs.id, joining("short")), 400);
  await refused(a.changeAccess(mine.id, joining(invite.secret)), 409);
  await refused(b.changeAccess(mine.id, joining(invite.secret)), 404);

  const owner = connect({ owner: "a".repeat(32) });
  await owner.open();
  const outsider = connect({ owner: "c".repeat(32) });
  await outsider.open();
  const joined = await b.changeAccess(theirs.id, joining(invite.secret));
  assert.equal(joined.status, "accepted");
  assert.equal(joined.link.partner, mine.id);
  assert.deepEqual((await owner.next((m) => m.link)).link, { run: mine.id });
  assert.equal((await b.changeAccess(theirs.id, joining(invite.secret))).status, "duplicate");
  await refused(c.changeAccess(other.id, joining(invite.secret)), 409);
  await refused(a.changeAccess(mine.id, { action: "link" }), 409);

  // Each side can watch the other, live, but not change it. Nobody else learns of it.
  const { link, shares } = await a.access(mine.id);
  assert.equal(link.partner, theirs.id);
  assert.ok(!JSON.stringify(shares).includes(link.secret), "listed shares never hold secrets");
  await refused(b.access(mine.id), 404);
  await refused(a.get(theirs.id), 404);
  const watching = connect(link.secret);
  assert.deepEqual((await watching.open()).scope, { run: theirs.id, role: "viewer" });
  watching.send(rename(theirs, "Not yours"));
  await watching.next((m) => m.status === "forbidden");
  await b.command(await b.get(theirs.id), { action: "rename", title: "Renamed" });
  assert.equal((await watching.next((m) => m.status === "accepted")).delta.edit.title, "Renamed");
  assert.equal((await a.partner(mine.id)).run.title, "Renamed");
  assert.deepEqual((await a.partner(mine.id)).prompts, []);
  assert.equal(outsider.inbox.filter((m) => m.link).length, 0);

  await restart();
  // The server came back on another port.
  [a, b, c] = ["a", "b", "c"].map((x) => api(x.repeat(32)));
  assert.deepEqual((await a.access(mine.id)).link, link);

  // Ending either side ends both.
  const again = connect(link.secret);
  await again.open();
  await b.changeAccess(theirs.id, { action: "revoke", share: (await b.access(theirs.id)).link.share });
  assert.equal(await again.closed, closeRevoked);
  await settle();
  for (const [client, run] of [[a, mine], [b, theirs]])
    assert.equal((await client.access(run.id)).link, undefined);
  const fresh = await a.changeAccess(mine.id, { action: "link" });
  assert.equal((await c.changeAccess(other.id, joining(fresh.secret))).status, "accepted");
});

test("hosted tracking and save requests ignore the rewrite capture without trusting it as a run or option", async (t) => {
  const { api, origin } = await fixture(t, true);
  const owner = key();
  const client = api(owner);
  const bytes = gunzipSync(readFileSync(new URL("./game-saves/yellow.sav.gz", import.meta.url)));
  const { run } = await client.importRun((await client.readGameSave(bytes)).file);
  async function track(path, as = owner, extra = "") {
    const url = new URL("/api/v1/" + path, origin());
    url.searchParams.set("path", "runs/ignored/track");
    url.searchParams.set("boxes", JSON.stringify({ 12: "Dead" }));
    if (extra) url.searchParams.set(extra, "1");
    return fetch(url, { method: "POST", headers: { Authorization: "Bearer " + as, "Content-Type": "application/octet-stream" }, body: bytes });
  }
  const path = "runs/" + run.id + "/track";
  const preview = await track(path);
  assert.equal(preview.status, 200);
  assert.equal((await preview.json()).candidates.length, 1);
  assert.equal((await track(path, key())).status, 404);
  assert.equal((await track(path, owner, "unknown")).status, 400);
  assert.equal((await track("import/game")).status, 200);
  assert.equal((await track("runs/" + run.id + "/save")).status, 200);
});
