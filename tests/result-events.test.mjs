import test from "node:test";
import assert from "node:assert/strict";
import { initial } from "../src/run.ts";
import { resultEvents, timelineGroups } from "../src/result-events.ts";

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
  assert.deepEqual(events.map((e) => e.kind), ["met", "met"]);
  assert.equal(events[0].level, 2);
  assert.equal(events[1].unplaced, true);
  assert.deepEqual(run, before);
});

test("manual Met rows use the encounter stage, including evolved wild catches, without changing deaths", () => {
  const run = initial();
  run.game = "black";
  const records = [
    ["Adams", "Watchog", "Route 1", "2"],
    ["Jefferson", "Liepard", "Route 2", "4"],
    ["Madison", "Pansear", "Dreamyard", "10"],
    ["Wild", "Watchog", "Route 1", "34"],
    ["Unknown", "Watchog", "Route 1", ""],
  ];
  run.members = records.map(([name, species, met, metLevel], i) =>
    ({ ...run.members[i], id: name, name, species, level: 40, details: { met, metLevel } }));
  run.journal = [
    ...["Route 1", "Route 2", "Dreamyard"].map((step) => ({ kind: "skip", step })),
    { kind: "win", step: "Lenora", deaths: ["Adams"] },
  ];
  const rows = resultEvents(run);
  assert.deepEqual(rows.filter((e) => e.kind === "met").map((e) => [e.name, e.species]), [
    ["Adams", "Patrat"], ["Wild", "Watchog"], ["Unknown", undefined],
    ["Jefferson", "Purrloin"], ["Madison", "Pansear"],
  ]);
  assert.equal(rows.at(-1).species, "Watchog");
  assert.equal(rows.at(-1).kind, "death");
});

test("only bosses and fights with visible deaths survive, but notes, misses and the original log remain", () => {
  const run = initial();
  run.game = "black";
  run.journal = [
    { kind: "skip", step: "Route 1", note: "Saving my encounter" },
    { kind: "win", step: "Bianca · Route 2", deaths: [] },
    { kind: "loss", step: "Cheren · Route 3", deaths: [], note: "Close call" },
    { kind: "miss", step: "Route 4" },
    { kind: "win", step: "Cress", deaths: [] },
    { kind: "win", step: "Route 5", opponent: "Youngster", deaths: ["pidgey"], causes: { pidgey: "Crit" } },
    { kind: "loss", step: "Shauntal", deaths: [] },
    { kind: "win", step: "N · N’s Castle", deaths: [] },
    { kind: "win", step: "Shauntal · Pokémon League rematch", deaths: [] },
    { kind: "win", step: "Ghetsis", deaths: [] },
  ];
  const before = structuredClone(run);
  const rows = resultEvents(run);
  assert.deepEqual(rows.map((e) => e.kind), ["note", "note", "miss", "win", "win", "death", "loss", "win", "win", "win"]);
  assert.deepEqual(rows.slice(0, 2).map((e) => e.note), ["Saving my encounter", "Close call"]);
  assert.equal(rows[3].badge, "Trio");
  assert.equal(rows[4].opponent, "Youngster");
  assert.equal(rows[5].cause, "Crit");
  assert.deepEqual(run, before);
});

test("the timeline hides only automatic import notes on badge wins", () => {
  const run = initial();
  run.game = "black";
  const game = "Badge from your game save";
  run.journal = [
    { kind: "win", step: "Cress", deaths: [], note: "Badge from your v1 save" },
    { kind: "win", step: "Lenora", deaths: [], note: game + " — survived on 1 HP" },
    { kind: "win", step: "Clay", deaths: [], note: game },
    { kind: "note", step: "Route 6", note: game },
    { kind: "loss", step: "Skyla", deaths: [], note: game },
  ];
  const before = structuredClone(run);
  const rows = resultEvents(run);
  assert.deepEqual(rows.map((e) => e.badge), ["Trio", "Basic", "Quake", undefined, undefined]);
  assert.deepEqual(rows.map((e) => e.note), [undefined, run.journal[1].note, undefined, game, game]);
  assert.deepEqual(run, before);
});

test("each battle groups only its own deaths, including rematches and multiple casualties", () => {
  const run = initial();
  run.journal = [
    { id: "attempt1", kind: "loss", step: "Brock", deaths: ["pidgey", "pikachu"],
      note: "Two down", causes: { pidgey: "Bide", pikachu: "Tackle" } },
    { id: "attempt2", kind: "win", step: "Brock", deaths: ["rattata"] },
    { id: "unrelated", kind: "death", step: "Dead", deaths: ["geodude"] },
  ];
  const events = resultEvents(run);
  const groups = timelineGroups(events);
  assert.deepEqual(groups.map(({ event, casualties }) => [event.kind, event.battleId, casualties.map((e) => e.member)]), [
    ["loss", "attempt1", ["pidgey", "pikachu"]],
    ["win", "attempt2", ["rattata"]],
    ["death", undefined, []],
  ]);
  assert.equal(groups[0].event.note, "Two down");
  assert.deepEqual(groups[0].casualties.map((e) => e.cause), ["Bide", "Tackle"]);
  assert.deepEqual(groups.flatMap(({ event, casualties }) => [event, ...casualties]), events);
});
