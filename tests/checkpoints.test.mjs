import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { openRun } from "../server.mjs";

const id = () => crypto.randomUUID();
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "nuz-checkpoints-"));
  const path = join(dir, "runs.sqlite");
  const sql = new DatabaseSync(path);
  let store;
  t.after(() => {
    store?.close();
    sql.close();
    rmSync(dir, { recursive: true, force: true });
  });
  function open() {
    store?.close();
    return (store = openRun(path));
  }
  const snapshot = (run) => sql.prepare("SELECT * FROM run_checkpoints WHERE run=?").get(run);
  return { sql, open, snapshot };
}
function level(db, runId = "red") {
  const member = db.runs.get(runId).members[0];
  return {
    id: id(),
    runId,
    member: member.id,
    field: "level",
    value: (member.level % 100) + 1,
    base: member.versions.level,
  };
}
function write(db, count, runId) {
  for (let i = 0; i < count; i++) assert.equal(db.submit(level(db, runId)), "accepted");
}

test("runs recover in creation order with independent checkpoints and a global revision", (t) => {
  const { open, snapshot, sql } = fixture(t);
  let db = open();
  const first = { action: "create", id: id(), title: "First", starter: "pidgey" };
  const copy = {
    action: "create",
    id: id(),
    title: "Copy",
    copy: { members: db.state.members, activity: db.state.activity },
  };
  assert.equal(db.submit(first), "accepted");
  assert.equal(db.submit(copy), "accepted");
  write(db, 126, first.id);
  write(db, 125);
  assert.equal(snapshot(first.id), undefined);
  db = open(); // Recover both partial intervals.
  const mark = level(db, first.id);
  assert.equal(db.submit(mark), "accepted");
  const saved = snapshot(first.id);
  assert.equal(saved.edit, mark.id);
  assert.equal(saved.revision, 254);
  assert.equal(snapshot("red"), undefined);
  assert.equal(db.submit({ action: "delete", id: id(), runId: copy.id }), "accepted");
  write(db, 131);
  assert.equal(snapshot("red").revision, 386);
  assert.deepEqual(snapshot(first.id), saved);
  assert.equal(snapshot(copy.id), undefined);
  const expected = structuredClone(db.runs);
  db = open();
  assert.deepEqual([...db.runs], [...expected]);
  assert.equal(db.submit(mark), "duplicate");
  assert.equal(db.submit({ ...mark, id: id() }), "conflict");
  assert.equal(db.submit({ action: "restore", id: id(), runId: copy.id }), "accepted");
  assert.equal(db.runs.get(copy.id).revision, 387);
  assert.equal(db.runs.get(copy.id).members[0].level, 3);
  assert.equal(db.history(first.id, 0).length, 100);
  assert.equal(db.history(first.id, 253)[0].id, mark.id);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM edits").get().n, 387);
});

test("a failed checkpoint rolls back the edit, receipt and undo together, then retries once", (t) => {
  const { open, sql, snapshot } = fixture(t);
  let db = open();
  write(db, 127);
  const before = structuredClone(db.state);
  const edit = level(db);
  const request = { key: id(), fingerprint: "level" };
  sql.exec(`CREATE TRIGGER stop_save BEFORE INSERT ON run_checkpoints
    BEGIN SELECT RAISE(ABORT, 'checkpoint interrupted'); END;`);
  assert.throws(() => db.submit(edit, request), /checkpoint interrupted/);
  assert.deepEqual(db.state, before);
  assert.equal(db.receipt(request.key), undefined);
  assert.equal(db.reversal("red", edit.id), undefined);
  assert.deepEqual(db.history("red", 127), []);
  assert.equal(snapshot("red"), undefined);
  sql.exec("DROP TRIGGER stop_save");
  assert.equal(db.submit(edit, request), "accepted");
  assert.equal(snapshot("red").revision, 128);
  const patch = db.reversal("red", edit.id);
  db = open();
  assert.equal(db.receipt(request.key).edit, edit.id);
  assert.equal(db.submit(edit), "duplicate");
  const undo = { action: "reverse", id: id(), runId: "red", ref: edit.id, patch };
  assert.equal(db.submit(undo), "accepted");
  db = open();
  assert.equal(db.reversal("red", edit.id), undefined);
  assert.equal(db.submit({ ...undo, id: id() }), "conflict");
  assert.deepEqual(db.state.members, before.members);
  assert.equal(db.state.revision, 129);
});

test("an edit-only Red database upgrades once and a damaged checkpoint rebuilds from history", (t) => {
  const { open, sql, snapshot } = fixture(t);
  sql.exec(
    "CREATE TABLE edits(revision INTEGER PRIMARY KEY,id TEXT UNIQUE NOT NULL,body TEXT NOT NULL) STRICT",
  );
  const insert = sql.prepare("INSERT INTO edits VALUES(?,?,?)");
  let base = "";
  for (let i = 1; i <= 150; i++) {
    const edit = { id: id(), member: "pidgey", field: "level", value: (i % 100) + 1, base };
    insert.run(i, edit.id, JSON.stringify(edit));
    base = edit.id;
  }
  let db = open();
  assert.equal(db.state.members[0].level, 51);
  assert.equal(snapshot("red").revision, 150);
  write(db, 3);
  const expected = structuredClone(db.state);
  db = open();
  assert.deepEqual(db.state, expected);
  assert.equal(snapshot("red").revision, 150);
  const { payload } = snapshot("red");
  payload[payload.length - 1] ^= 1;
  sql.prepare("UPDATE run_checkpoints SET payload=? WHERE run='red'").run(payload);
  db = open();
  assert.deepEqual(db.state, expected);
  assert.equal(snapshot("red").revision, 153);
  assert.equal(db.history("red", 0)[0].revision, 1);
  assert.deepEqual(open().state, expected);
});
