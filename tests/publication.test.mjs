import assert from "node:assert/strict";
import { test } from "node:test";
import { once, on } from "node:events";
import { createServer } from "node:http";
import { WebSocket } from "ws";
import { database, postgres } from "./database.mjs";
import { attach } from "../server.mjs";
import { initial } from "../src/run.ts";
import { advance, editProtocol } from "../src/publication.ts";

const id = () => crypto.randomUUID();
const level = (member = "pidgey") => ({ id: id(), member, field: "level", value: 12, base: "" });

async function room(t) {
  const server = createServer();
  server.on("request", attach(server, ":memory:", database()));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const host = "127.0.0.1:" + server.address().port;
  const origin = "http://" + host;
  const sockets = [];
  t.after(async () => {
    for (const socket of sockets) socket.terminate();
    await new Promise((resolve) => server.close(resolve));
  });
  async function connect(compact = true) {
    const socket = new WebSocket("ws://" + host + "/sync", { origin });
    sockets.push(socket);
    // A remote test database adds a round trip per query.
    const events = on(socket, "message", { signal: AbortSignal.timeout(postgres ? 120000 : 10000) });
    async function read() {
      for (;;) {
        const {
          value: [data],
        } = await events.next();
        const msg = JSON.parse(data);
        if (msg.count === undefined) return msg;
      }
    }
    const send = (msg) => socket.send(JSON.stringify(msg));
    const hello = await read();
    assert.equal(hello.protocol, editProtocol);
    if (compact) send(editProtocol);
    send("ping");
    assert.deepEqual(await read(), compact ? { pong: true, head: hello.head } : { pong: true });
    return { read, send, hello };
  }
  return { connect, origin };
}

test("a delta needs the preceding run revision and valid field and party guards", () => {
  const run = initial();
  const message = { edit: level(), revision: 4, previous: 0 };
  const result = advance(run, message);
  assert.equal(result.revision, 4);
  assert.equal(result.members[0].level, 12);
  assert.equal(run.members[0].level, 3);
  assert.equal(advance(result, message), result);
  for (const patch of [
    { previous: 1 },
    { revision: 0 },
    { revision: 1.5 },
    { revision: 2 ** 53 },
    { edit: { ...level(), runId: id() } },
    { edit: { ...level(), base: id() } },
    { edit: { ...level(), field: "slot", value: 2 } },
    { edit: level(id()) },
    { edit: { action: "create", id: id(), title: "bad" } },
  ])
    assert.equal(advance(run, { ...message, ...patch }), undefined);
});

test("old and current clients converge across runs, HTTP commands, retries and conflicts", async (t) => {
  const { connect, origin } = await room(t);
  const legacy = await connect(false),
    a = await connect(),
    b = await connect();
  const create = { action: "create", id: id(), title: "Other run" };
  legacy.send(create);
  for (const client of [a, b, legacy]) assert.equal((await client.read()).others[0].revision, 1);
  const edit = level();
  a.send(edit);
  const accepted = await a.read();
  assert.deepEqual(accepted, {
    id: edit.id,
    status: "accepted",
    delta: { previous: 0, revision: 2, edit },
  });
  assert.deepEqual(await b.read(), accepted);
  const red = advance(b.hello.state, accepted.delta);
  assert.deepEqual((await legacy.read()).state, red);
  a.send(edit);
  assert.deepEqual(await a.read(), { id: edit.id, status: "duplicate", runId: "red", revision: 2 });
  const stale = level();
  b.send(stale);
  assert.deepEqual(await b.read(), { id: stale.id, status: "conflict", runId: "red", revision: 2 });

  const key = id();
  async function rename() {
    const response = await fetch(origin + "/api/v1/runs/" + create.id + "/commands", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": key },
      body: JSON.stringify({ revision: 1, action: "rename", title: "Changed" }),
    });
    assert.equal(response.status, 200);
    return response.json();
  }
  const result = await rename();
  assert.equal(result.status, "accepted");
  const msg = await a.read();
  assert.equal(msg.delta.previous, 1);
  assert.equal(msg.delta.revision, 3);
  assert.deepEqual(msg, await b.read());
  assert.deepEqual((await legacy.read()).others[0], result.run);
  assert.equal((await rename()).status, "duplicate");
  b.send("ping");
  assert.deepEqual(await b.read(), { pong: true, head: 3 });
  const late = await connect();
  assert.deepEqual(late.hello.state, red);
  assert.deepEqual(late.hello.others, [result.run]);
});

test("ordinary edits stay under 1 KiB for both author and viewer, even on the largest roster", async (t) => {
  const { connect } = await room(t);
  const a = await connect(),
    b = await connect();
  for (const n of [18, 8192]) {
    const runId = id();
    const members = Array.from({ length: n }, (_, i) => ({
      id: id(),
      name: "Catch " + i,
      species: "Pidgey",
      level: 5,
      slot: i < 6 ? i + 1 : 0,
    }));
    a.send({ action: "create", id: runId, title: "Large", copy: { members, activity: [] } });
    let run = (await a.read()).others[0];
    assert.deepEqual((await b.read()).others[0], run);
    for (const [field, value] of [
      ["name", "Café"],
      ["level", 31],
      ["slot", 0],
      ["slot", "party"],
    ]) {
      const edit = {
        id: id(),
        runId,
        member: members[0].id,
        field,
        value,
        base: run.members[0].versions[field],
      };
      a.send(edit);
      const delivery = await b.read();
      assert.deepEqual(await a.read(), delivery);
      assert.ok(Buffer.byteLength(JSON.stringify(delivery)) < 1024);
      assert.deepEqual(delivery.delta.edit, edit);
      run = advance(run, delivery.delta);
    }
    assert.equal(run.members[0].name, "Café");
    assert.equal(run.members[0].level, 31);
    assert.equal(run.members[0].slot, 1);
    const fresh = await connect();
    assert.deepEqual(
      fresh.hello.others.find((r) => r.id === runId),
      run,
    );
  }
});
