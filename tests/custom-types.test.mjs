import { test } from "node:test";
import assert from "node:assert/strict";
import { moveTypeFor, readMoveTypes, readTypes, typesFor, writeMoveTypes, writeTypes } from "../src/custom-types.ts";
import { createRun } from "../src/library.ts";
import { decodeSave, encodeSave } from "../src/save.ts";
import { readV1 } from "../src/v1-save.ts";

const make = (trainer) => createRun({ action: "create", id: crypto.randomUUID(), title: "Types", game: "firered", ...(trainer && { trainer }) });

test("lines read as types and moves, skip what isn't one, and write back the same", () => {
  const types = readTypes({ types: "Cosmic #8B6FD1\nHot Stuff#ff0000\ncosmic #000000\nNo color\n#123456\n??? #123456" });
  assert.deepEqual(types, [{ name: "Cosmic", color: "#8b6fd1" }, { name: "Hot Stuff", color: "#ff0000" }]);
  assert.deepEqual(readTypes({ types: writeTypes(types) }), types);
  const moves = readMoveTypes({ moveTypes: "Star Fall | Cosmic\nstar fall|Fire\nNothing\n | Fire\nCut | " });
  assert.deepEqual(moves, [{ name: "Star Fall", type: "Cosmic" }]);
  assert.deepEqual(readMoveTypes({ moveTypes: writeMoveTypes(moves) }), moves);
});
test("a run's types and moves join the game's, or change them", () => {
  const plain = make();
  const run = make({ types: "Cosmic #8b6fd1\nfire #ff0000", moveTypes: "Star Fall | Cosmic\nCut | Grass" });
  assert.deepEqual([typesFor(run).Cosmic, typesFor(run).Fire, typesFor(run).fire], ["#8b6fd1", "#ff0000", undefined]);
  assert.equal(typesFor(plain).Fire, "#eb683a");
  assert.deepEqual(["Star Fall", "cut", "Surf"].map((m) => moveTypeFor(run, m)), ["Cosmic", "Grass", "Water"]);
  assert.equal(moveTypeFor(plain, "Cut"), "Normal");
  const { trainer } = decodeSave(encodeSave(run));
  assert.deepEqual(trainer, run.trainer);
});
test("v1's custom types come along, without the unreadable ones", () => {
  const state = { game: { name: "FireRed" }, pokemon: [], box: [], trainer: {}, customTypes: [{ id: "1", type: "Cosmic", color: "#abc" }, { id: "2", type: "Odd", color: "red" }], customMoveMap: [{ id: "1", move: "Star Fall", type: "Cosmic" }] };
  const [{ change, notes }] = readV1(JSON.stringify(state)).runs;
  assert.deepEqual([change.trainer.types, change.trainer.moveTypes], ["Cosmic #aabbcc", "Star Fall | Cosmic"]);
  assert(notes.some((n) => n.startsWith("Some custom types")));
});
