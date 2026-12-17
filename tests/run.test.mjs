import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openRun } from "../server.mjs";

function edit(field, value, member = "pidgey", base = "") {
  return { id: crypto.randomUUID(), field, value, member, base };
}
test("a commit survives restart and lost receipts, independent fields merge", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "red-run-"));
  const path = join(dir, "run.sqlite");
  let run = openRun(path);
  t.after(() => {
    run.close();
    rmSync(dir, { recursive: true });
  });
  const change = edit("level", 4);
  assert.equal(run.submit(change), "accepted");
  assert.equal(run.submit(edit("name", "Pippa")), "accepted");
  const before = run.state;
  run.close();
  run = openRun(path);
  assert.equal(run.submit(change), "duplicate");
  assert.equal(run.submit({ ...change, value: 5 }), "invalid");
  assert.deepEqual(run.state, before);
  assert.equal(run.state.revision, 2);
  assert.equal(run.state.members[0].name, "Pippa");
  assert.equal(run.state.members[0].level, 4);
  assert.equal(run.submit(edit("level", 6)), "conflict");
  assert.equal(run.submit(edit("level", 6, "pidgey", change.id)), "accepted");
});
test("two claims on a free slot leave the second member in place", (t) => {
  const run = openRun(":memory:");
  t.after(() => run.close());
  assert.equal(run.submit(edit("slot", 0)), "accepted");
  assert.equal(run.submit(edit("slot", 1, "rattata")), "accepted");
  assert.equal(run.submit(edit("slot", 1, "pikachu")), "conflict");
  assert.deepEqual(
    run.state.members.map((m) => m.slot),
    [0, 2, 1, 4, 5, 6],
  );
  for (const bad of [
    edit("name", "  "),
    edit("level", 0),
    edit("slot", 7),
    edit("species", "Ditto"),
    null,
  ])
    assert.equal(run.submit(bad), "invalid");
  assert.equal(run.state.revision, 2);
});
