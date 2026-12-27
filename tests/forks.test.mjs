import { test } from "node:test";
import assert from "node:assert/strict";
import { addTurn, cutFrom, endings, fork, lineOf, removeFork, removeTurn, wholeWay } from "../src/battle/forks.ts";
import { longest, readFightPlan } from "../src/battle/fight-plan.ts";

const turn = (move) => ({ party: { a: { move } } });
const moves = (plan, way) => lineOf(plan, way).turns.map((t) => t.party?.a.move ?? "-").join(" ");
const set = (plan, way, n, move) => void (lineOf(plan, way).turns[n].party = { a: { move } });
const plan = (...list) => ({ luck: "worst", turns: list.map(turn) });
const known = { party: ["a"], opponents: 1 };

test("a fork shares the turns before it and has its own after", () => {
  const p = plan("1", "2", "3");
  const way = fork(p, [], 1);
  assert.deepEqual(way, [1]);
  assert.deepEqual([moves(p, [0]), moves(p, way)], ["1 2 3", "1 2"]);
  set(p, way, 1, "x");
  addTurn(p, way);
  assert.deepEqual([moves(p, [0]), moves(p, way)], ["1 2 3", "1 x -"]);
  // A shared turn changes both.
  set(p, way, 0, "y");
  assert.equal(moves(p, [0]), "y 2 3");
  assert.equal(lineOf(p, way).luck, "worst");
  assert.equal(lineOf(p, way).forks, undefined);
  assert.deepEqual(readFightPlan(p, known), p);
});

test("forks sit side by side, and can fork again", () => {
  const p = plan("1", "2", "3");
  fork(p, [], 1);
  assert.deepEqual(fork(p, [0], 1), [2]);
  assert.deepEqual(fork(p, [0], 2), [0, 1]);
  assert.deepEqual(endings(p), [[0, 0], [0, 1], [1], [2]]);
  assert.deepEqual(wholeWay(p, []), [0, 0]);
  // Forking a turn before a split takes the split along.
  assert.deepEqual(fork(p, [1], 0), [1]);
  assert.deepEqual(endings(p), [[0, 0, 0], [0, 0, 1], [0, 1], [0, 2], [1]]);
  assert.equal(moves(p, [0, 0, 0]), "1 2 3");
});

test("the last fork left goes back into the plan", () => {
  const p = plan("1", "2", "3");
  const way = fork(p, [], 1);
  assert.deepEqual(removeFork(p, way, 0), []);
  assert.deepEqual(p, plan("1", "2", "3"));
  // Its only turn is the fork.
  assert.deepEqual(removeTurn(p, fork(p, [], 2), 2), []);
  assert.deepEqual(p, plan("1", "2", "3"));
  // With its first turn gone, a fork's own forks move up beside the others.
  fork(p, [], 1);
  fork(p, [0], 2);
  assert.deepEqual(removeTurn(p, [0, 1], 1), [1]);
  assert.deepEqual(endings(p).map((w) => moves(p, w)), ["1 3", "1 3", "1 2"]);
});

test("turns after the end go, with any forks past it", () => {
  const p = plan("1", "2", "3");
  fork(p, [], 2);
  assert.deepEqual(cutFrom(structuredClone(p), [1], 1), []);
  const early = structuredClone(p);
  cutFrom(early, [1], 1);
  assert.deepEqual(early, plan("1"));
  cutFrom(p, [1], 2);
  assert.deepEqual(p, plan("1", "2"));
});

test("a plan from outside keeps its forks within reason", () => {
  const read = (forks, turns = [{}]) => readFightPlan({ turns, forks }, known);
  assert.equal(read([{ turns: [{}] }, { turns: [{}, {}] }]).forks.length, 2);
  for (const forks of [[], [{ turns: [{}] }], [{ turns: [{}] }, { turns: [] }], [{ turns: [{}] }, {}], Array(13).fill({ turns: [{}] }), "no"]) assert.throws(() => read(forks), { status: 422 });
  assert.throws(() => read([{ turns: [{}] }, { turns: [{}] }], Array(longest).fill({})), { status: 422 });
  const four = { turns: [{}], forks: Array(4).fill({ turns: [{}] }) };
  assert.throws(() => read(Array(4).fill(four)), { status: 422 });
});
