import { test } from "node:test";
import assert from "node:assert/strict";
import { command, newRun } from "../src/api.ts";
import { carriedOver, dupesClause } from "../src/areas.ts";
import { lostMembers } from "../src/bench.ts";
import { journalText } from "../src/journal.ts";
import { changedRun, createRun } from "../src/library.ts";
import { planUpdate } from "../src/save-update.ts";
import { runReport } from "../src/report/history.ts";
import { streamDefaults } from "../src/stream.ts";
import { streamScore } from "../src/stream-progress.ts";
import { decodeSave, encodeSave } from "../src/save.ts";

const act = (run, input) => changedRun(run, command(run, input));

test("the fallen rest in the next game without counting in it", () => {
  let run = createRun(newRun({ game: "heartgold", guided: true, starter: "Cyndaquil" }));
  const add = (species) => {
    run = act(run, { action: "add", species, details: { met: "Route 1" } });
    return run.members.at(-1).id;
  };
  const [second, first, unlogged] = ["Pidgey", "Geodude", "Abra"].map(add);
  run = act(run, { action: "log", entry: { kind: "loss", step: "Falkner", deaths: [first], causes: { [first]: "Gust" } } });
  run = act(run, { action: "log", entry: { kind: "win", step: "Falkner", deaths: [second] } });
  const dead = run.boxes.find((b) => b.name === "Dead").id;
  run = act(run, { action: "set", member: unlogged, field: "slot", value: dead });

  const change = command(run, { action: "next", game: "black", members: run.members.map((m) => m.id) });
  let next = createRun(change);
  assert.deepEqual(lostMembers(next).map((l) => [l.member.species, l.cause, l.member.details.extra]), [
    ["Geodude", "Gust", "Died at: Falkner, HeartGold"],
    ["Pidgey", undefined, "Died at: Falkner, HeartGold"],
    ["Abra", undefined, undefined],
  ]);
  const carried = carriedOver(next);
  assert.ok(next.members.every(carried));
  assert.doesNotMatch(journalText(next), /death|Died/);
  assert.deepEqual(decodeSave(encodeSave(next)).journal, next.journal);
  const overlay = () => streamScore(next, { ...streamDefaults(), deaths: true, memorial: true, alerts: true });
  assert.equal(runReport(run).deaths, 3);
  assert.equal(runReport(next).deaths, 0);
  assert.deepEqual(runReport(next).memorial, []);
  assert.deepEqual(overlay().cells.map((c) => c.value), ["0", "—"]);
  assert.deepEqual(overlay().events, []);

  // One caught and lost in the new game does count.
  next = act(next, { action: "add", species: "Lillipup" });
  const own = next.members.at(-1).id;
  next = act(next, { action: "log", entry: { kind: "win", step: "Chili", deaths: [own] } });
  assert.equal(carriedOver(next)(next.members.at(-1)), false);
  assert.deepEqual(runReport(next).memorial.map((m) => m.member), [own]);
  assert.deepEqual(overlay().cells.map((c) => c.value), ["1", "Lillipup"]);
  assert.equal(overlay().events.length, 1);
  assert.match(journalText(next), /1 death\b/);

  // A newer save of this game neither matches the fallen nor reports them missing.
  const save = newRun({ game: "black", guided: true });
  save.copy.members.push({ id: crypto.randomUUID(), species: "Geodude", name: "Geodude", level: 5, slot: 1 });
  const plan = planUpdate(next, save);
  assert.deepEqual(plan.added, ["Geodude"]);
  assert.ok(!plan.missing.includes("Pidgey") && !plan.missing.includes("Geodude"));
});

test("a carried loss never supplies or masks a family match, even with Champs enabled", () => {
  const rules = { enabled: ["dupes", "dupeChamps"], notes: "" };
  let run = createRun(newRun({ game: "black", guided: true, rules }));
  for (const species of ["Excadrill", "Drilbur", "Boldore"])
    run = act(run, { action: "add", species });
  const deaths = run.members.slice(1).map((m) => m.id);
  run = act(run, { action: "log", entry: { kind: "win", step: "Chili", deaths } });
  const next = createRun(command(run, { action: "next", game: "white", members: run.members.map((m) => m.id) }));
  const match = dupesClause(next);
  assert.equal(match("Drilbur"), "Excadrill");
  assert.equal(match("Roggenrola"), undefined);
  const without = dupesClause({ ...next, rules: { enabled: ["dupes"], notes: "" } });
  assert.equal(without("Drilbur"), undefined);
  assert.equal(without("Roggenrola"), undefined);
  const caught = act(next, { action: "add", species: "Roggenrola" });
  assert.equal(dupesClause(caught)("Gigalith"), "Roggenrola");
});

test("Champs and dead boxes keep their names, and later losses join them", () => {
  let run = createRun(newRun({ game: "red", guided: true, starter: "Squirtle" }));
  const box = (name, inheritFrom) => {
    run = act(run, { action: "box", name, style: { background: "sky", inheritFrom } });
    return run.boxes.at(-1).id;
  };
  const [hall, first, second] = [box("Legends", "Champs"), box("Graveyard", "Dead"), box("Traitors", "Dead")];
  const add = (species, destination) => act(run, { action: "add", species, destination });
  run = add("Mew", hall);
  run = add("Zubat", second);
  const all = { action: "next", game: "gold", starter: "Totodile", members: run.members.map((m) => m.id) };
  let next = createRun(command(run, all));
  const where = (species) => next.boxes.find((b) => b.id === next.members.find((m) => m.species === species).box)?.name;
  assert.deepEqual(["Squirtle", "Mew", "Zubat"].map(where), ["Legends", "Legends", "Traitors"]);
  assert.deepEqual(next.boxes.map((b) => b.name), ["Box 1", "Legends", "Graveyard", "Traitors"]);
  assert.deepEqual(next.boxes[2].style, { background: "sky", inheritFrom: "Dead" });
  assert.notEqual(next.boxes[2].id, first);
  next = act(next, { action: "log", entry: { kind: "loss", step: "Falkner", deaths: [next.members[0].id] } });
  assert.equal(where("Totodile"), "Graveyard");
});
