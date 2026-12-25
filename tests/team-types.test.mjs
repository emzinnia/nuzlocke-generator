import { test } from "node:test";
import assert from "node:assert/strict";
import { command, newRun } from "../src/api.ts";
import { types } from "../src/api-analysis.ts";
import { loadEngine } from "../src/battle/engine.ts";
import { changedRun, createRun } from "../src/library.ts";
import { decodeSave, encodeSave } from "../src/save.ts";
import { abilityFactor, candidates, swapMoves, teamTypes, weakSpots } from "../src/team-types.ts";
import { partyMembers } from "../src/utils/pokemon.ts";

function team(game, list) {
  let run = createRun(newRun({ game, title: "T" }));
  for (const m of [...run.members]) run = changedRun(run, command(run, { action: "remove", member: m.id }));
  for (const [species, details, destination = "party"] of list)
    run = changedRun(run, command(run, { action: "add", species, level: 40, destination, ...(details && { details }) }));
  return run;
}
const row = (result, type) => result.rows.find((r) => r.type === type);

test("the chart counts weaknesses, resistances and immunities by generation", () => {
  const run = team("scarlet", [["Gyarados"], ["Gengar", { ability: "Levitate" }], ["Magnezone", { move1: "Thunderbolt" }]]);
  const result = teamTypes(run);
  assert.equal(result.rows.length, 18);
  assert.deepEqual(row(result, "Electric").factors, [4, 1, 0.5]);
  assert.deepEqual(row(result, "Ground").factors, [0, 0, 4]);
  const { weak, resist, immune } = row(result, "Ground");
  assert.deepEqual([weak, resist, immune], [1, 0, 2]);
  assert.deepEqual(row(teamTypes(run, undefined, false), "Ground").factors, [0, 2, 4]);
  // Steel resisted Ghost and Dark until Generation VI, and Gen I has neither Steel nor Dark.
  assert.deepEqual(row(teamTypes(team("emerald", [["Skarmory"]])), "Ghost").factors, [0.5]);
  assert.deepEqual(row(teamTypes(team("scarlet", [["Skarmory"]])), "Ghost").factors, [1]);
  assert.equal(teamTypes(team("red", [["Pikachu"]])).rows.length, 15);
  assert.equal(teamTypes(team("red", [])).rows[0].best, null);
});

test("best hit uses recorded damaging moves", () => {
  const run = team("scarlet", [["Magnezone", { move1: "Thunderbolt", move2: "Thunder Wave" }], ["Gengar", { move1: "Shadow Ball" }]]);
  const { rows, members } = teamTypes(run);
  const best = (type) => row({ rows }, type).best;
  assert.deepEqual(best("Water"), { member: members[0].id, move: "Thunderbolt", factor: 2 });
  assert.deepEqual(best("Ghost"), { member: members[1].id, move: "Shadow Ball", factor: 2 });
  assert.equal(best("Normal").move, "Thunderbolt");
  assert.deepEqual(members.map((m) => m.estimatedMoves), [false, false]);
});

test("abilities follow the generation they changed in", () => {
  assert.equal(abilityFactor("Lightning Rod", "Electric", 2, 4), 2);
  assert.equal(abilityFactor("Lightning Rod", "Electric", 2, 5), 0);
  assert.equal(abilityFactor("Dry Skin", "Fire", 2, 9), 2.5);
  assert.equal(abilityFactor("Wonder Guard", "Normal", 1, 3), 0);
  assert.equal(abilityFactor("Wonder Guard", "Fire", 2, 3), 2);
  assert.equal(abilityFactor("constructor", "Fire", 2, 9), 2);
  assert.equal(abilityFactor(undefined, "Fire", 2, 9), 2);
});

test("a proposed team swaps places, and every step is a valid edit", () => {
  const six = ["Gyarados", "Pidgeot", "Charizard", "Butterfree", "Zubat", "Scyther"].map((s) => [s]);
  let run = team("scarlet", [...six, ["Geodude", undefined, "0"], ["Mew", undefined, "0"]]);
  run = changedRun(run, command(run, { action: "box", name: "Farm" }));
  const farm = run.boxes.at(-1).id;
  const mew = run.members.find((m) => m.species === "Mew");
  run = changedRun(run, command(run, { action: "set", member: mew.id, field: "slot", value: farm }));
  // All six are weak to both.
  assert.deepEqual(weakSpots(teamTypes(run)).slice(0, 2).map((r) => [r.type, r.weak]), [["Electric", 6], ["Rock", 6]]);
  const party = partyMembers(run.members);
  const waiting = candidates(run);
  assert.deepEqual(waiting.map((m) => m.species).sort(), ["Geodude", "Mew"]);
  assert.deepEqual(swapMoves(run, party.map((m) => m.id)), []);
  const proposed = [...party.slice(2).map((m) => m.id), ...waiting.map((m) => m.id)];
  let next = run;
  for (const { member, value } of swapMoves(run, proposed)) next = changedRun(next, command(next, { action: "set", member, field: "slot", value }));
  assert.deepEqual(partyMembers(next.members).map((m) => m.id).sort(), [...proposed].sort());
  const out = (s) => next.members.find((m) => m.species === s);
  assert.equal(partyMembers(next.members).length, 6);
  assert.deepEqual([out("Gyarados").slot, out("Pidgeot").slot], [0, 0]);
  assert.deepEqual([out("Gyarados").box ?? "0", out("Pidgeot").box ?? "0"].sort(), ["0", farm].sort());
  decodeSave(encodeSave(next));
  // Only taking out, and only bringing in.
  assert.deepEqual(swapMoves(run, party.slice(1).map((m) => m.id)).map((m) => m.value), [0]);
});

test("the API reads any six members and works for every kind of game", async () => {
  const run = team("scarlet", [["Gyarados"], ["Mew", undefined, "0"]]);
  const mew = run.members.find((m) => m.species === "Mew").id;
  assert.deepEqual(types(run, { party: [mew] }).members.map((m) => m.species), ["Mew"]);
  assert.equal(types(run).members.length, 1);
  for (const [bad, status] of [[{ party: ["nope"] }, 404], [{ party: [mew, mew] }, 422], [{ abilities: "yes" }, 422], [{ other: 1 }, 400]])
    assert.throws(() => types(run, bad), (e) => e.status === status, JSON.stringify(bad));
  for (const game of ["crystal", "platinum", "white-2", "legends-za", "radical-red", "xd"]) {
    await loadEngine(game);
    const { rows } = types(team(game, [["Gengar"], ["Magneton"]]));
    assert(rows.every((r) => r.factors.length === 2 && r.factors.every((n) => typeof n === "number")), game);
  }
});
