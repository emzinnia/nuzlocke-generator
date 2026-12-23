// Server instances tell each other about committed writes and connected
// people over one Redis channel. Postgres stays the source of truth: an
// "edit" or "share" message only prompts the others to catch up from it.
import { Redis } from "ioredis";
import { randomUUID } from "node:crypto";

// Presence from an instance that stops sending is dropped after this long.
const presenceTimeout = 45_000;
const heartbeat = 15_000;

export async function openRelay({ url, channel }) {
  const instance = randomUUID();
  const options = { maxRetriesPerRequest: 2, lazyConnect: true };
  const publisher = new Redis(url, options);
  const subscriber = new Redis(url, options);
  for (const client of [publisher, subscriber])
    client.on("error", (error) => console.error("Relay error", error.message));
  await Promise.all([publisher.connect(), subscriber.connect()]);
  await subscriber.subscribe(channel);

  const handlers = { edit: [], share: [], presence: [], cursor: [] };
  const remote = new Map(); // instance → { people, seen }
  let local = [];
  subscriber.on("message", (_, raw) => {
    let message;
    try {
      message = JSON.parse(raw);
    } catch {
      return;
    }
    if (message.from === instance) return;
    if (message.type === "presence") {
      if (message.people.length) remote.set(message.from, { people: message.people, seen: Date.now() });
      else remote.delete(message.from);
    }
    for (const handler of handlers[message.type] ?? []) handler(message);
  });
  const send = (type, data = {}) =>
    publisher.publish(channel, JSON.stringify({ type, from: instance, ...data })).catch((error) =>
      console.error("Relay publish failed", error.message),
    );
  // Resend now and then, so new instances learn who is connected elsewhere
  // and a crashed instance's people disappear.
  const timer = setInterval(() => {
    if (local.length) send("presence", { people: local });
    const now = Date.now();
    let expired = false;
    for (const [id, entry] of remote)
      if (now - entry.seen > presenceTimeout) expired = remote.delete(id);
    if (expired) for (const handler of handlers.presence) handler({});
  }, heartbeat);
  timer.unref();
  // A newcomer asks the others to announce themselves.
  send("hello");
  handlers.hello = [() => local.length && send("presence", { people: local })];

  return {
    on(type, handler) {
      handlers[type].push(handler);
    },
    edit: () => send("edit"),
    // A pointer position, with just enough about its sender to decide who may see it.
    cursor: ({ id, role, run, owner }, cursor) =>
      send("cursor", { person: { id, role, run, owner }, cursor }),
    share: () => send("share"),
    // People connected to this instance, as { id, name, role, run?, owner?, share?, identity? }.
    present(people) {
      local = people;
      send("presence", { people });
    },
    // People connected to other instances.
    elsewhere() {
      return [...remote.values()].flatMap((entry) => entry.people);
    },
    async close() {
      clearInterval(timer);
      if (local.length) await send("presence", { people: [] });
      subscriber.disconnect();
      await publisher.quit().catch(() => publisher.disconnect());
    },
  };
}
