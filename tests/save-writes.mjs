// Run with node tests/save-writes.mjs. Keep stdout as JSON for later comparisons.
import { chromium } from "playwright";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const profile = await mkdtemp(join(tmpdir(), "save-writes-"));
let context;
try {
  context = await chromium.launchPersistentContext(profile, { channel: "chromium" });
  const page = await context.newPage();
  await page.route("**/*", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html>" }),
  );
  await page.goto("http://localhost:39891/");
  const trials = [];
  for (let repeat = 1; repeat <= 3; repeat++) {
    for (const size of [6, 546]) {
      const modes = ["roster", "member", "pending"];
      for (const mode of modes.slice(repeat - 1).concat(modes.slice(0, repeat - 1))) {
        trials.push(await page.evaluate(measure, { size, mode, repeat }));
      }
    }
  }
  console.log(JSON.stringify({ browser: context.browser().version(), trials }));
} finally {
  await context?.close();
  await rm(profile, { recursive: true, force: true });
}

// A single writer, a warm in-memory roster and an on-disk profile.
// All three policies write a revision and a unique operation in the same transaction.
async function measure({ size, mode, repeat }) {
  const run = crypto.randomUUID();
  const roster = Array.from({ length: size }, (_, i) => ({
    id: crypto.randomUUID(),
    species: i ? "Rattata" : "Pidgey",
    nickname: i ? `Johto ${i}` : "Pip",
    level: 3,
    moves: ["Tackle", "Sand Attack"],
    caughtAt: "Route 1",
    location: i < 6 ? "party" : `box-${1 + Math.floor((i - 6) / 30)}`,
    slot: i < 6 ? i : (i - 6) % 30,
  }));
  const pip = roster[0];
  const stores = ["head", "data", "operations"];
  const request = (req) => new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const completed = (tx) => new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error ?? new Error("Aborted"));
  });
  const open = indexedDB.open(run, 1);
  open.onupgradeneeded = () => stores.forEach((name) => open.result.createObjectStore(name));
  const db = await request(open);
  const write = () => db.transaction(stores, "readwrite", { durability: "strict" });
  const seed = write();
  if (seed.durability !== "strict") throw new Error("Strict durability unavailable");
  seed.objectStore("head").put(0, run);
  if (mode === "roster") seed.objectStore("data").put(roster, run);
  else for (const member of roster) seed.objectStore("data").put(member, member.id);
  await completed(seed);

  const samples = [];
  const warmup = 10;
  const total = warmup + 100;
  for (let i = 0; i < total; i++) {
    const start = performance.now();
    const op = {
      id: crypto.randomUUID(), run, pokemon: pip.id, kind: "setLevel",
      previous: pip.level, next: 4 + (i % 90), sequence: i + 1, pending: mode === "pending",
    };
    const tx = write();
    const done = completed(tx);
    const head = tx.objectStore("head");
    if ((await request(head.get(run))) !== i) throw new Error("Unexpected local revision");
    pip.level = op.next;
    if (mode === "roster") tx.objectStore("data").put(roster, run);
    if (mode === "member") tx.objectStore("data").put(pip, pip.id);
    tx.objectStore("operations").add(op, op.id);
    head.put(i + 1, run);
    await done;
    if (i >= warmup) samples.push(performance.now() - start);
  }
  db.close();

  // Reload the confirmed base and replay queued edits only for the pending policy.
  const reopened = await request(indexedDB.open(run));
  const read = reopened.transaction(stores);
  const [sequence, data, ops] = await Promise.all([
    request(read.objectStore("head").get(run)),
    request(read.objectStore("data").getAll()),
    request(read.objectStore("operations").getAll()),
  ]);
  reopened.close();
  const members = mode === "roster" ? data[0] : data;
  const saved = members.find((m) => m.id === pip.id);
  if (members.length !== size || sequence !== total || ops.length !== total ||
      saved.level !== (mode === "pending" ? 3 : pip.level)) throw new Error("Bad stored state");
  let level = 3;
  for (const [i, op] of ops.sort((a, b) => a.sequence - b.sequence).entries()) {
    if (op.sequence !== i + 1 || op.previous !== level || op.pokemon !== pip.id ||
        op.run !== run || op.pending !== (mode === "pending")) throw new Error("Bad log");
    level = op.next;
  }
  if (level !== pip.level) throw new Error("Replay mismatch");
  const sorted = samples.toSorted((a, b) => a - b);
  const percentile = (p) => sorted[Math.ceil(p * sorted.length) - 1];
  return { size, mode, repeat, p50: percentile(0.5), p95: percentile(0.95),
    p99: percentile(0.99), max: sorted.at(-1), samples };
}
