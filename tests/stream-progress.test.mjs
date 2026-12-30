import { test } from "node:test";
import assert from "node:assert/strict";
import { newRun } from "../src/api.ts";
import { createRun } from "../src/library.ts";
import { layouts, streamDefaults, streamImage, validateStream } from "../src/stream.ts";
import { streamScore } from "../src/stream-progress.ts";
import { streamQueue } from "../src/stream-queue.ts";

const full = { ...streamDefaults(), badges: true, cap: true, deaths: true, catches: true, memorial: true, alerts: true };

test("an existing OBS configuration stays private and stream options are validated", () => {
  const { layout, theme, names, levels, tiles, transparent } = streamDefaults();
  const legacy = { layout, theme, names, levels, tiles, transparent };
  assert.deepEqual(validateStream(legacy), streamDefaults());
  for (const change of [{ delay: -1 }, { delay: 121 }, { delay: 1.1 }, { delay: "1" }, { deaths: 3 }, { badges: null }, { alerts: "yes" }, { cap: 1 }])
    assert.throws(() => validateStream({ ...full, ...change }), { status: 422 });
  assert.equal(validateStream({ ...full, delay: 120 }).delay, 120);
});

test("stream progress uses the report, respects hidden members and never publishes causes, private names or event IDs", () => {
  const run = createRun(newRun({ game: "emerald", guided: true, starter: "Treecko" }));
  run.members.push({ id: "private-id", name: "Secret <&>", species: "Wingull", level: 9, slot: 0 },
    { id: "hidden-id", name: "Private", species: "Abra", level: 5, slot: 0, details: { hidden: "1" } });
  run.journal.push(
    { id: "private-id", step: "Route 103", kind: "catch", species: "Wingull" },
    { id: "hidden-id", step: "Route 102", kind: "catch", species: "Abra" },
    { id: "badge-id", step: "Roxanne", kind: "win" },
    { id: "battle-id", step: "Brawly", kind: "loss", wipe: true, note: "Private",
      deaths: ["private-id", "hidden-id"], causes: { "private-id": "Poison" } },
  );
  const score = streamScore(run, full);
  assert.deepEqual(score.cells.map((c) => c.value), ["1/8", "19", "1", "Wingull", "Wingull"]);
  assert.deepEqual(score.events.map((e) => e.text), ["Team wipe", "Farewell, Wingull", "Stone Badge earned", "Caught Wingull"]);
  for (const [layout, { width, height }] of Object.entries(layouts)) {
    const svg = streamImage({ ...full, layout }, Array(6).fill(null), [], score);
    assert.ok(svg.includes('width="' + width + '" height="' + height + '"'));
    assert.doesNotMatch(svg, /Secret|Private|Poison|Abra|private-id|badge-id|hidden-id|battle-id|Brawly/);
    assert.match(svg, /Last loss/);
    assert.match(svg, /Wingull/);
  }
  const config = { ...full, names: true };
  const render = (sample) => streamImage(config, [null], [], streamScore(run, config, sample));
  assert.match(render(false), /Secret &lt;&amp;&gt;/);
  assert.doesNotMatch(render(true), /Secret|Private|Wingull|Abra/);
  assert.deepEqual(streamScore(run, streamDefaults()), { cells: [], events: [] });
  run.trainer = { checkpoints: "[ ] Stone Badge", levelCap: "31" };
  assert.deepEqual(streamScore(run, full).cells.slice(0, 2).map((c) => c.value), ["0/8", "31"]);
});

test("delay applies to the very first frame, announcements expire and undo or redo never replay one", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 0 });
  const frames = [];
  const q = streamQueue(2, (image) => frames.push(image), Date.now);
  const a = { image: "A<!--news-->", events: [{ key: "a", text: "Existing" }] };
  const b = { image: "B<!--news-->", events: [...a.events, { key: "b", text: "New <&>" }] };
  q.push(a);
  t.mock.timers.tick(1000);
  q.push(b);
  assert.equal(q.image, null);
  assert.equal(q.held, null);
  t.mock.timers.tick(1000);
  assert.deepEqual(frames, [a.image]);
  t.mock.timers.tick(1000);
  assert.match(q.image, /New &lt;&amp;&gt;/);
  assert.equal(q.held, b.image);
  t.mock.timers.tick(5999);
  assert.equal(frames.length, 2);
  t.mock.timers.tick(1);
  assert.equal(q.image, b.image);
  q.push(a);
  t.mock.timers.tick(2000);
  q.push(b);
  t.mock.timers.tick(2000);
  assert.deepEqual(frames.slice(-2), [a.image, b.image]);
  q.push(a);
  q.close();
  t.mock.timers.tick(5000);
  assert.equal(q.image, null);
  assert.equal(frames.at(-1), b.image);
});

test("a burst of edits never shortens the delay or releases a frame after the source closes", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 0 });
  const frames = [];
  const q = streamQueue(5, (image) => frames.push(image), Date.now);
  for (let i = 0; i < 100; i++) {
    q.push({ image: "frame" + i, events: [] });
    t.mock.timers.tick(10);
  }
  t.mock.timers.tick(4000);
  assert.equal(frames.length, 0);
  t.mock.timers.tick(990);
  assert.equal(frames.at(-1), "frame99");
  q.close();
  q.push({ image: "late", events: [] });
  t.mock.timers.tick(6000);
  assert.equal(frames.at(-1), "frame99");
});
