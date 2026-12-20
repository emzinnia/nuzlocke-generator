import { test } from "node:test";
import assert from "node:assert/strict";
import { openRun } from "../server.mjs";
import { moveList, moveBase, movePatch, splitMoves } from "../src/moves.ts";

test("move tags read sparse old slots and preserve commas in numeric move names", () => {
  const name = "10,000,000 Volt Thunderbolt";
  const old = { move2: "Gust", move4: "Surf", extraMoves: "Custom; " + name + ", Ice Beam" };
  assert.deepEqual(moveList(old), ["Gust", "Surf", "Custom", name, "Ice Beam"]);
  const list = splitMoves("Gust, Surf; Fly\nFire Blast\n" + name + ", Ice Beam");
  assert.equal(list.length, 6);
  const patch = movePatch(old, list);
  assert.equal(patch.extraMoves, name + ", Ice Beam");
  assert.deepEqual(moveList({ ...old, ...patch }), list);
});

test("one revision per move gesture, independent edits merge and overlapping changes never partially apply", (t) => {
  const db = openRun(":memory:");
  t.after(() => db.close());
  const current = () => db.state.members[0];
  const change = (list) => {
    const member = current();
    const values = movePatch(member.details, list);
    return {
      action: "moves",
      member: member.id,
      runId: "red",
      id: crypto.randomUUID(),
      values,
      base: moveBase(member, values),
    };
  };
  const start = change(["Peck", "Surf", "Gust", "Cut", "Fly"]);
  assert.equal(db.submit(start), "accepted");
  assert.equal(db.submit(start), "duplicate");
  assert.equal(db.state.revision, 1);
  const rename = change(["Ember", "Surf", "Gust", "Cut", "Fly"]);
  const other = change(["Peck", "Ice Beam", "Gust", "Cut", "Fly"]);
  const reorder = change(["Surf", "Gust", "Cut", "Fly", "Peck"]);
  assert.equal(db.submit(rename), "accepted");
  assert.equal(db.submit(other), "accepted");
  assert.equal(db.submit(reorder), "conflict");
  assert.deepEqual(moveList(current().details), ["Ember", "Ice Beam", "Gust", "Cut", "Fly"]);
  const remove = change(["Ice Beam", "Gust", "Cut", "Fly"]);
  for (const values of [{}, { shiny: "1" }, { move1: 15 }, { extraMoves: "x".repeat(121) }]) {
    assert.equal(db.submit({ ...remove, values, base: "" }), "invalid");
  }
  assert.equal(db.submit(remove), "accepted");
  assert.equal(db.state.revision, 4);
  assert.deepEqual(current().details, {
    move1: "Ice Beam",
    move2: "Gust",
    move3: "Cut",
    move4: "Fly",
  });
});
