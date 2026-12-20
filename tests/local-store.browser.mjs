import test from "node:test";
import assert from "node:assert/strict";
import { chromium, firefox, webkit } from "playwright";
import { createServer } from "vite";

// Load the actual storage module on an empty origin, without the app or a
// synchronization server. Two connections exercise the browser's write lock.
const browsers =
  process.env.TEST_STORAGE_BROWSERS === "all" ? [chromium, firefox, webkit] : [chromium];
for (const engine of browsers) {
  test(engine.name() + " keeps a bounded edit tail and an atomic multi-tab queue", async (t) => {
    const server = await createServer({
      root: "src",
      configFile: false,
      logLevel: "error",
      server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
      optimizeDeps: { noDiscovery: true },
    });
    t.after(() => server.close());
    await server.listen();
    const browser = await engine.launch(engine === chromium ? { channel: "chromium" } : {});
    t.after(() => browser.close());
    const page = await browser.newPage();
    await page.route("**/proof", (route) =>
      route.fulfill({ contentType: "text/html", body: "<!doctype html>" }),
    );
    await page.goto(server.resolvedUrls.local[0] + "proof");
    const result = await page.evaluate(async () => {
      const { localStore } = await import("/local-store.ts");
      const { advance } = await import("/publication.ts");
      const open = () =>
        localStore(() => {
          throw Error("unexpected upgrade contention");
        });
      const a = await open(),
        b = await open(),
        ids = ["red"];
      const request = (q) =>
        new Promise((resolve, reject) => {
          q.onsuccess = () => resolve(q.result);
          q.onerror = () => reject(q.error);
        });
      const db = await request(indexedDB.open("red-team-v1"));
      function inspect(name, method, key) {
        const tx = db.transaction(name, method === "delete" ? "readwrite" : "readonly");
        return request(tx.objectStore(name)[method](key));
      }
      const checkpoint = async () => ({
        revision: (await inspect("runs", "get", "red")).confirmed.revision,
        edits: await inspect("edits", "count"),
        pending: await inspect("pending", "count"),
      });
      const change = (value, base = "") => ({
        id: crypto.randomUUID(),
        member: "pidgey",
        field: "level",
        value,
        base,
      });
      await a(ids, () => {});
      // Count real object store accesses, excluding the independent inspector.
      const accesses = [];
      for (const key of ["get", "getAll", "put", "add", "delete"]) {
        const method = IDBObjectStore.prototype[key];
        IDBObjectStore.prototype[key] = function (...args) {
          if (this.transaction.db !== db) accesses.push(this.name + "." + key);
          return method.apply(this, args);
        };
      }
      const first = change(5),
        second = change(6, first.id);
      await Promise.all([
        a(ids, (s) => s.pending.push(first)),
        b(ids, (s) => s.pending.push(second)),
      ]);
      const both = (await a(ids))[0].pending.map((e) => e.value);
      let current;
      async function commit(edit, revision, writer = a) {
        const delta = { edit, previous: current?.revision ?? 0, revision };
        const [row] = await writer(
          ids,
          (s) => {
            const next = advance(s.confirmed, delta);
            if (!next) throw Error("invalid delta " + revision);
            s.confirmed = next;
            s.pending = s.pending.filter((e) => e.id !== edit.id);
          },
          delta,
        );
        current = row.confirmed;
      }
      await commit(first, 1);
      // An interrupted head write cannot delete the pending item or
      // commit just the edit. The same tab must be able to retry safely.
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args) {
        if (this.name === "heads") throw Error("injected write failure");
        return put.apply(this, args);
      };
      let error;
      try {
        await commit(second, 2);
      } catch (e) {
        error = e.message;
      }
      IDBObjectStore.prototype.put = put;
      const afterFailure = await checkpoint();
      const pending = (await (await open())(ids))[0].pending.map((e) => e.value);
      await commit(second, 2, b);
      accesses.length = 0;
      for (let i = 3; i <= 127; i++) await commit(change(i, current.members[0].versions.level), i);
      const hot = {
        snapshots: accesses.filter((k) => k.startsWith("runs.")).length,
        appends: accesses.filter((k) => k === "edits.add").length,
      };
      const before = await checkpoint();
      const recovered = (await (await open())())[0].confirmed;
      await commit(change(128, current.members[0].versions.level), 128);
      const after = await checkpoint();
      await commit(change(129, current.members[0].versions.level), 139, b);
      await commit(change(130, current.members[0].versions.level), 140);
      const tail = await checkpoint();
      const replay = await (await open())();
      const same = JSON.stringify(replay[0].confirmed) === JSON.stringify(current);
      // Simulate a torn cache. A later event cannot bridge the missing
      // predecessor, and the server snapshot must retain offline work.
      const draft = change(131, current.members[0].versions.level);
      await a(ids, (s) => s.pending.push(draft));
      await inspect("edits", "delete", ["red", 139]);
      const repair = await open();
      const prefix = (await repair(ids))[0].confirmed.revision;
      await repair(ids, (s) => {
        s.confirmed = current;
      });
      const [fixed] = await (await open())();
      return {
        both,
        error,
        afterFailure,
        pending,
        hot,
        before,
        recovered: recovered.members[0].level,
        after,
        tail,
        same,
        prefix,
        fixed: [fixed.confirmed.revision, fixed.pending[0].value],
        final: await checkpoint(),
      };
    });
    assert.deepEqual(result.both, [5, 6]);
    assert.match(result.error, /injected write failure/);
    assert.deepEqual(result.afterFailure, { revision: 0, edits: 1, pending: 1 });
    assert.deepEqual(result.pending, [6]);
    assert.deepEqual(result.hot, { snapshots: 0, appends: 125 });
    assert.deepEqual(result.before, { revision: 0, edits: 127, pending: 0 });
    assert.equal(result.recovered, 127);
    assert.deepEqual(result.after, { revision: 128, edits: 0, pending: 0 });
    assert.deepEqual(result.tail, { revision: 128, edits: 2, pending: 0 });
    assert.ok(result.same);
    assert.equal(result.prefix, 128);
    assert.deepEqual(result.fixed, [140, 131]);
    assert.deepEqual(result.final, { revision: 140, edits: 0, pending: 1 });
  });
}
