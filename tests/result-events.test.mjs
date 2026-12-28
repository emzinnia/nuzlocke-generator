import test from "node:test";
import assert from "node:assert/strict";
import { initial } from "../src/run.ts";
import { resultEvents } from "../src/result-events.ts";

test("the timeline keeps catch species, battle notes and each visible death in journal order", () => {
  const run = initial();
  run.members[0].species = "Pidgeotto";
  run.members[1].details = { hidden: "1" };
  run.journal = [
    { kind: "death", step: "Dead", id: "rattata", deaths: ["rattata"] },
    { kind: "catch", id: "pidgey", step: "Route 1", species: "Pidgey", level: 3, method: "Grass" },
    { kind: "catch", id: "bulbasaur", step: "Starter", species: "Bulbasaur", level: 5, method: "Starter" },
    { kind: "win", step: "Brock", note: "Just made it", deaths: ["pidgey", "bulbasaur", "pikachu"],
      causes: { pidgey: "Bide", bulbasaur: "Hidden" } },
    { kind: "note", step: "Brock", note: "On to Mt. Moon" },
    { kind: "miss", step: "Mt. Moon" },
    { kind: "loss", step: "Misty", deaths: [] },
  ];
  const events = resultEvents(run);
  assert.deepEqual(events.map((e) => e.kind), ["catch", "win", "death", "death", "note", "miss", "loss"]);
  assert.equal(events[0].species, "Pidgey");
  assert.equal(events[0].name, "Pip");
  assert.equal(events[1].badge, "Boulder");
  assert.equal(events[1].note, "Just made it");
  assert.equal(events[2].species, "Pidgeotto");
  assert.equal(events[2].cause, "Bide");
  assert.equal(events[3].member, "pikachu");
  assert.equal(events[4].note, "On to Mt. Moon");
  assert.doesNotMatch(JSON.stringify(events), /Hidden|bulbasaur|rattata/);
});

test("manual encounters match skipped steps once and undated records stay separate", () => {
  const run = initial();
  assert.deepEqual(resultEvents(run), []);
  run.members[0].details = { met: "Route 1", metLevel: "2" };
  run.members[1].details = { met: "Unknown place" };
  run.members[2].slot = 0;
  run.members[2].box = "champs";
  run.members[2].details = { met: "Route 1" };
  run.boxes.push({ id: "champs", name: "Champs", version: "" });
  run.journal = [{ kind: "skip", step: "Route 1" }, { kind: "skip", step: "Route 2" }];
  const before = structuredClone(run);
  const events = resultEvents(run);
  assert.deepEqual(events.map((e) => e.kind), ["met", "skip", "met"]);
  assert.equal(events[0].level, 2);
  assert.equal(events[2].unplaced, true);
  assert.deepEqual(run, before);
});
