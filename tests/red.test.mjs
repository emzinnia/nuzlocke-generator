import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openRun } from "../server.mjs";
import { encodeSave, decodeSave } from "../src/save.ts";
import { createRun, validChange } from "../src/library.ts";
import { encounters, starters, steps, teamAt, trainers, badges } from "../src/red/journey.ts";
import species from "../data/core/pokemon.json" with { type: "json" };

test("Red has all routes, matched teams and Red-specific encounter choices", () => {
  assert.deepEqual(
    steps.slice().sort(),
    [...Object.keys(encounters), ...Object.keys(trainers)].sort(),
  );
  for (let i = 1; i <= 25; i++) assert.ok(encounters["Route " + i]);
  for (const methods of Object.values(encounters))
    for (const options of Object.values(methods))
      for (const key of Object.keys(options)) assert.ok(species.slice(0, 151).includes(key));
  assert.deepEqual(Object.keys(encounters["Route 1"].Grass), ["Pidgey", "Rattata"]);
  assert.ok(encounters["Route 2"].Grass.Weedle);
  assert.ok(!encounters["Route 2"].Grass.Caterpie);
  assert.deepEqual(
    starters.map((s) => teamAt("Rival · Lab", s)[0].species),
    ["Charmander", "Squirtle", "Bulbasaur"],
  );
  assert.deepEqual(
    starters.map((s) => teamAt("Champion", s).at(-1).species),
    ["Charizard", "Blastoise", "Venusaur"],
  );
  assert.deepEqual(
    Object.keys(badges).map((n) => Math.max(...teamAt(n).map((m) => m.level))),
    [14, 21, 24, 29, 43, 43, 47, 50],
  );
  for (const name of Object.keys(trainers))
    for (const s of starters) assert.ok(teamAt(name, s).length);
});

test("catches, deaths, badges and notes survive retries, restart, export and import", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ng-guide-"));
  const db = join(dir, "guide.sqlite");
  let log = openRun(db);
  t.after(() => {
    log.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const runId = crypto.randomUUID();
  assert.equal(
    log.submit({
      id: runId,
      action: "create",
      title: "Red",
      game: "red",
      copy: { members: [], activity: [], journal: [] },
    }),
    "accepted",
  );
  const run = () => log.runs.get(runId);
  function event(entry) {
    const id = crypto.randomUUID();
    return { id, runId, action: "log", entry: { id, ...entry } };
  }
  const start = event({
    kind: "catch",
    step: "Starter",
    species: "Charmander",
    method: "Starter",
    level: 5,
  });
  assert.equal(log.submit(start), "accepted");
  assert.equal(log.submit(start), "duplicate");
  assert.equal(
    log.submit(
      event({ kind: "catch", step: "Starter", species: "Squirtle", level: 5, method: "Starter" }),
    ),
    "conflict",
  );
  const wild = { kind: "catch", step: "Route 1", method: "Grass", level: 3 };
  assert.equal(log.submit(event({ ...wild, species: "Mewtwo" })), "invalid");
  const catchOne = event({ ...wild, species: "Pidgey" });
  assert.equal(log.submit(catchOne), "accepted");
  assert.equal(log.submit(event({ ...wild, species: "Rattata" })), "conflict");
  assert.equal(log.submit(event({ kind: "win", step: "Brock", deaths: ["nope"] })), "conflict");
  const win = event({ kind: "win", step: "Brock", deaths: [catchOne.id], note: "Critical hit" });
  assert.equal(log.submit(win), "accepted");
  assert.equal(run().members[1].slot, 0);
  assert.equal(run().members[1].box, run().boxes.find((b) => b.name === "Dead").id);
  for (let i = 0; i < 15; i++)
    assert.equal(
      log.submit(event({ kind: "note", step: "Route 1", note: "Note " + i })),
      "accepted",
    );
  const before = run();
  log.close();
  log = openRun(db);
  assert.deepEqual(run(), before);
  assert.equal(log.submit(win), "duplicate");
  const file = encodeSave(run());
  assert.equal(file[4], 4);
  const copy = decodeSave(file);
  const change = { id: crypto.randomUUID(), action: "create", game: "red", title: "Copy", copy };
  assert.ok(validChange(change));
  assert.deepEqual(createRun(change).journal, before.journal);
  copy.journal[2].deaths = ["missing"];
  assert.throws(() => encodeSave(copy));
  assert.equal(validChange(change), false);
});

test("death causes are keyed by catch and survive corrections, restart and schema 5", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ng-causes-"));
  const db = join(dir, "red.sqlite");
  let log = openRun(db);
  t.after(() => {
    log.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const id = crypto.randomUUID();
  const entry = { id, kind: "loss", step: "Brock", deaths: ["pidgey", "pikachu"] };
  const fight = { id, action: "log", runId: "red", entry };
  for (const causes of [
    null,
    [],
    { geodude: "Tackle" },
    { pidgey: " " },
    { pidgey: "a".repeat(121) },
  ])
    assert.equal(log.submit({ ...fight, entry: { ...entry, causes } }), "invalid");
  entry.causes = { pidgey: "Bide", pikachu: "Tackle" };
  assert.equal(log.submit(fight), "accepted");
  const edit = {
    id: crypto.randomUUID(),
    runId: "red",
    member: "pidgey",
    field: "cause",
    value: "Onix used Bide",
    base: id,
  };
  assert.equal(log.submit(edit), "accepted");
  assert.equal(log.submit({ ...edit, id: crypto.randomUUID(), value: "Poison" }), "conflict");
  assert.equal(log.submit(fight), "duplicate");
  const expected = { pidgey: "Onix used Bide", pikachu: "Tackle" };
  log.close();
  log = openRun(db);
  assert.deepEqual(log.state.journal[0].causes, expected);
  const file = encodeSave(log.state);
  assert.equal(file[4], 5);
  const copy = decodeSave(file);
  assert.deepEqual(
    createRun({ id: crypto.randomUUID(), title: "Copy", copy }).journal[0].causes,
    expected,
  );
  copy.journal[0].causes.bulbasaur = "Poison";
  assert.throws(() => encodeSave(copy));
});
