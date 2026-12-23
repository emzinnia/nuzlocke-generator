import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import pg from "pg";
import { postgres } from "./database.mjs";
import { attach } from "../server.mjs";

// A hosted instance can live long after its first connection attempt, so a
// failed open (a reset during a cold start, say) must be retried, not kept.
async function serve(t, database) {
  const http = createServer();
  const quiet = console.error;
  console.error = () => {};
  t.after(() => {
    console.error = quiet;
  });
  http.on("request", attach(http, undefined, { hosted: true, database }));
  http.listen(0, "127.0.0.1");
  await once(http, "listening");
  t.after(() => new Promise((r) => http.close(r)));
  return "http://127.0.0.1:" + http.address().port;
}
const list = (origin) =>
  fetch(origin + "/api/v1/runs", { headers: { authorization: "Bearer " + "k".repeat(32) } });

test("a store that fails to open is tried again on the next request", async (t) => {
  let attempts = 0;
  const pool = {
    async query() {
      attempts++;
      throw Object.assign(new Error("Client network socket disconnected"), { code: "ECONNRESET" });
    },
    async end() {},
  };
  const origin = await serve(t, { pool });
  assert.equal((await list(origin)).status, 503);
  const before = attempts;
  assert.equal((await list(origin)).status, 503);
  assert.ok(attempts > before, "the second request opened the store again");
});

test(
  "a store that fails once serves later requests",
  { skip: !postgres && "Set TEST_DATABASE_URL to test the Postgres store." },
  async (t) => {
    const schema = "test_" + crypto.randomUUID().replaceAll("-", "").slice(0, 16);
    const real = new pg.Pool({ connectionString: postgres, max: 2, options: "-c search_path=" + schema });
    t.after(async () => {
      await real.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await real.end();
    });
    let fail = true;
    const pool = new Proxy(real, {
      get(target, key) {
        if (key === "query")
          return (...args) => {
            if (fail) {
              fail = false;
              return Promise.reject(new Error("Client network socket disconnected"));
            }
            return target.query(...args);
          };
        const value = Reflect.get(target, key);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const origin = await serve(t, { pool, schema });
    // The instance's first attempt, at startup, fails.
    while (fail) await new Promise((r) => setTimeout(r, 10));
    await new Promise((r) => setTimeout(r, 50));
    const response = await list(origin);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), []);
  },
);
