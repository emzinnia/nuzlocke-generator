import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import test from "node:test";
import { createClient, NuzlockeError } from "../api/client.mjs";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { database, postgres } from "./database.mjs";
import { attach } from "../server.mjs";
import { decodeSave } from "../src/save.ts";
import { trackingBase } from "../src/update.ts";
import { actions, streamActions } from "../src/api.ts";
import { odysseyFixture, redFixture, sectorAt } from "./cfru-fixture.mjs";
import { zxLog } from "./randomizer-fixture.mjs";
import { cartridge } from "./gba-fixture.mjs";
import { platinumFixture } from "./platinum-fixture.mjs";
import { goldEggSave, unovaSave } from "./gym-save.mjs";

test("analysis finds a strategy without writes, honors bag limits, and replays and revises the same plan", async t => {
  const { client } = await fixture(t);
  const { run: original } = await client.create({ game: "black", guided: true });
  const { run } = await client.command(original, { action: "add", species: "Blastoise", level: 50, details: { move1: "Surf" } });
  const id = run.members[0].id;
  const input = {
    opponents: [{ species: "Raticate", level: 40, details: { move1: "Quick Attack" } }],
    conditions: { party: { [id]: { hp: 1 } } },
  };
  const options = { tries: 50, maxTurns: 4 };
  const analyze = strategy => client.analysis(run.id, { ...input, strategy });
  assert.equal((await analyze(undefined)).strategy, undefined);
  const empty = (await analyze(options)).strategy;
  assert.equal(empty.options.ai, false);
  assert.ok(empty.bagItems.includes("Hyper Potion"));
  assert.deepEqual(empty.options.bag, {});
  assert.equal(empty.strategies[0].lost, 1);
  const supplied = { ...options, bag: { "Hyper Potion": 1 } };
  const { strategy } = await analyze(supplied);
  const best = strategy.strategies[0];
  assert.equal(best.deathless, 1);
  assert.equal(best.plan.turns[0].party[id].item, "Hyper Potion");
  const after = { leads: best.plan.leads, turns: best.plan.turns.slice(0, 1) };
  const revised = (await analyze({ ...supplied, after })).strategy.strategies[0];
  assert.equal(revised.plan.observed, 1);
  const { fight } = await client.analysis(run.id, { ...input, fight: { ...revised.plan, tries: options.tries } });
  assert.equal(fight.odds.won, revised.won);
  assert.deepEqual(fight.odds.party, revised.faints);
  assert.equal(fight.turns[0].steps[0].name, "Hyper Potion");
  for (const bad of [{ tries: 0 }, { maxTurns: 99 }, { ai: true }, { leads: ["missing"] }, { after },
    { bag: { Potion: 0 } }, { bag: { Revive: 1 } }, { bag: { Potion: "1" } }])
    await assert.rejects(analyze(bad), { status: 422 });
  await assert.rejects(analyze({ unknown: 1 }), { status: 400 });
  await assert.rejects(analyze(null), { status: 400 });
  assert.deepEqual(await client.get(run.id), run);
  await client.command(run, { action: "rules", rules: { enabled: ["items"], notes: "" } });
  assert.deepEqual((await analyze(options)).strategy.bagItems, []);
  await assert.rejects(analyze(supplied), { status: 422 });
});

test("a strategy replay identifies a Volt Switch replacement even when it faints on entry turn", async t => {
  const { client } = await fixture(t);
  const { run: original } = await client.create({ game: "white", guided: true });
  const { run } = await client.command(original, { action: "add", species: "Boldore", level: 27, details: { move1: "Rock Blast" } });
  const step = "Elesa";
  const { strategy } = await client.analysis(run.id, { step, strategy: { ai: false, maxTurns: 2, tries: 10 } });
  const { fight } = await client.analysis(run.id, { step, fight: strategy.strategies[0].plan });
  const [turn] = fight.turns;
  assert.deepEqual(turn.steps[0].pivot, { incoming: 1, completed: true });
  assert.equal(turn.steps[1].target, 1);
  assert.equal(turn.after.opponents[1].hp, 0);
  assert.equal(turn.after.out.opponents[0], 0);
});

test("a strategy for a supported story fight loads game AI even without a manual fight", async t => {
  const { client } = await fixture(t);
  const { run } = await client.create({ game: "emerald", guided: true, starter: "Mudkip" });
  const ask = { step: "Roxanne", strategy: { tries: 10, maxTurns: 1 } };
  const { strategy } = await client.analysis(run.id, ask);
  assert.equal(strategy.options.ai, true);
  assert.equal(strategy.strategies[0].plan.ai, true);
  assert.equal(strategy.options.maxTurns, 1);
  const manual = await client.analysis(run.id, { ...ask, strategy: { ...ask.strategy, ai: false } });
  assert.equal(manual.strategy.options.ai, false);
  assert.deepEqual(await client.get(run.id), run);
});

test("guide dupes distinguish prior deaths from Champs and current losses across runs of the same game", async (t) => {
  const { client } = await fixture(t);
  const rules = { enabled: ["dupes", "dupeChamps"], notes: "" };
  let { run } = await client.create({ game: "red", guided: true, starter: "Squirtle", rules });
  const send = async (input) => { ({ run } = await client.command(run, input)); };
  const route = async () => (await client.guide(run.id)).steps.find((s) => s.step === "Route 1");
  await send({ action: "add", species: "Pidgeot" });
  const lost = run.members.at(-1).id;
  await send({ action: "add", species: "Raticate" });
  await send({ action: "log", entry: { kind: "win", step: "Brock", deaths: [lost] } });
  assert.deepEqual((await route()).dupes, { Pidgey: "Pidgeot", Rattata: "Raticate" });

  await send({ action: "next", game: "red", members: run.members.map((m) => m.id) });
  assert.equal(run.journal.find((e) => e.id === lost).deaths[0], lost);
  assert.equal((await client.guide(run.id)).steps.find((s) => s.step === "Starter").dupes, undefined);
  assert.deepEqual((await route()).dupes, { Rattata: "Raticate" });
  await send({ action: "rules", rules: { enabled: ["dupes"], notes: "" } });
  assert.equal((await route()).dupes, undefined);
  await send({ action: "add", species: "Pidgeotto" });
  assert.deepEqual((await route()).dupes, { Pidgey: "Pidgeotto" });
  await send({ action: "rules", rules: { enabled: [], notes: "" } });
  assert.equal((await route()).dupes, undefined);
});

test("guide and areas agree on local opponents and logging one leaves the encounter and story open", async (t) => {
  const { client } = await fixture(t);
  const { run } = await client.create({ game: "black", guided: true, starter: "Oshawott" });
  const guide = await client.guide(run.id);
  const route = guide.steps.find((s) => s.step === "Route 7");
  const area = async () => (await client.areas(run.id, { gifts: false })).areas.find((a) => a.name === route.step);
  assert.deepEqual((await area()).trainers, route.trainers);
  assert.ok(!("trainers" in guide.steps.find((s) => s.step === "Starter")));
  const mikey = route.trainers.find((t) => t.name === "Youngster Mikey");
  assert.deepEqual(mikey.team, [{ species: "Dwebble", level: 30 }, { species: "Simisage", level: 30 }]);
  const cheren = route.trainers.find((t) => t.name === "Cheren");
  assert.equal(cheren.fight, "Cheren · Twist Mountain");
  const skyla = guide.steps.findIndex((s) => s.step === "Skyla");
  assert.deepEqual(guide.steps.slice(skyla + 1, skyla + 3).map((s) => s.step), [cheren.fight, "Twist Mountain"]);
  const entry = { kind: "win", step: route.step, opponent: mikey.name, deaths: [] };
  const { run: after } = await client.command(run, { action: "log", entry });
  assert.equal(after.journal.at(-1).opponent, mikey.name);
  assert.equal((await area()).state, "open");
  const city = guide.steps.find((s) => s.step === "Striaton City");
  const leader = city.trainers.find((t) => t.fight === "Cilan");
  await client.command(after, { action: "log", entry: { ...entry, step: city.step, opponent: leader.name } });
  const current = await client.guide(run.id);
  assert.equal(current.next, guide.next);
  assert.deepEqual(current.earned, []);
  for (const step of [route.step, city.step, leader.fight])
    assert.equal(current.steps.find((s) => s.step === step).complete, false);
  const { run: custom } = await client.create({ game: "black", customGame: { name: "Hack", gen: 5 } });
  assert.ok((await client.areas(custom.id)).areas.every((a) => !a.trainers));
});

test("guide and areas show what to give without changing trade levels or requiring a roster match", async (t) => {
  const { client } = await fixture(t);
  const { run } = await client.create({ game: "black", guided: true, starter: "Oshawott" });
  const { steps } = await client.guide(run.id);
  const route = steps.find((s) => s.step === "Route 7");
  assert.deepEqual(route.encounters.Trade.Emolga, [30]);
  assert.deepEqual(route.encounters["Rustling Grass"].Emolga, [27]);
  assert.deepEqual(route.trades, { Emolga: { give: ["Boldore"] } });
  assert.ok(!("trades" in steps[0]));
  const area = async (options) => (await client.areas(run.id, options)).areas.find((a) => a.name === "Route 7");
  assert.deepEqual((await area()).trades, route.trades);
  assert.ok(!("trades" in await area({ gifts: false })));
  const entry = { kind: "catch", step: route.step, method: "Trade", species: "Emolga", level: 30 };
  const { run: after } = await client.command(run, { action: "log", entry });
  assert.deepEqual(after.members.map((m) => m.species), ["Oshawott", "Emolga"]);
  assert.equal(after.journal.at(-1).method, "Trade");
  assert.deepEqual((await area()).trades, route.trades);
});

test("order moves only a standalone death, with a revision, retry receipt, export and undo", async (t) => {
  const { client, post, get, restart } = await fixture(t);
  let { run } = await client.create({ game: "black", guided: true, starter: "Oshawott" });
  async function send(input) {
    const result = await client.command(run, input);
    run = result.run;
    return result.id;
  }
  const member = run.members[0].id;
  const before = await send({ action: "log", entry: {
    kind: "catch", step: "Route 1", species: "Patrat", method: "Walk", level: 3,
  } });
  await send({ action: "box", name: "Dead", assign: member });
  const deathId = await send({ action: "set", member, field: "cause", value: "Tackle" });
  const [starter, encounter, death] = run.journal;
  const path = "/runs/" + run.id + "/commands";
  const body = { action: "order", deathId, before, revision: run.revision };
  await post(path, { ...body, member }, 400);
  await post(path, { ...body, boxId: "0" }, 400);
  await post(path, { ...body, action: "remove" }, 400);
  await post(path, { ...body, deathId: crypto.randomUUID() }, 404);
  await post(path, { ...body, before: "not an entry" }, 422);
  for (const invalid of [{ deathId: before }, { before: member }, { before: null },
    { before: deathId }, { before: crypto.randomUUID() }])
    await post(path, { ...body, ...invalid }, 409);
  const key = crypto.randomUUID();
  const result = await post(path, body, 200, key);
  const expected = [starter, death, encounter];
  assert.deepEqual(result.run, { ...run, revision: run.revision + 1, journal: expected });
  await post(path, body, 409);
  run = result.run;
  const { entries, events } = await client.journal(run.id);
  assert.deepEqual(entries, expected);
  assert.deepEqual(events.map(e => e.kind), ["catch", "death", "catch"]);
  assert.equal(events[1].cause, "Tackle");
  assert.deepEqual(decodeSave(await client.exportRun(run.id)).journal, expected);
  const undo = await send({ action: "reverse", ref: result.id });
  assert.deepEqual(run.journal, [starter, encounter, death]);
  await send({ action: "reverse", ref: undo });
  assert.deepEqual(run.journal, expected);
  await restart();
  assert.equal((await post(path, body, 200, key)).id, result.id);
  assert.deepEqual(await get("/runs/" + run.id), run);
});

test("bulk edits and box clears use one revision and retry receipt, persist and undo atomically", async (t) => {
  const { client, post, restart, get } = await fixture(t);
  const { bulkFields } = await client.catalog();
  assert.ok(bulkFields.includes("move1") && bulkFields.includes("HP Stat") && !bulkFields.includes("linkedId"));
  const path = "/runs/red/commands";
  const run = await client.get("red");
  const members = ["pikachu", "geodude"];
  const fill = { action: "bulk", revision: run.revision, members, values: { level: 20, shiny: "1" }, destination: "0" };
  for (const action of ["bulk", "removeMany"]) {
    for (const [selection, status] of [[[], 422], [null, 422], [["pikachu", "pikachu"], 422], [["pikachu", "unknown"], 404]])
      await post(path, { action, revision: run.revision, members: selection }, status);
  }
  for (const [values, status] of [[{ level: "1" }, 422], [{ level: 0 }, 422], [{ shiny: true }, 422],
    [{ name: "" }, 422], [{ gender: "invalid" }, 422], [{ linkedId: "" }, 400], [{ number: "1" }, 400], [{ slot: 3 }, 400]])
    await post(path, { ...fill, values }, status);
  await post(path, { ...fill, rows: [] }, 400);
  await post(path, { ...fill, destination: "unknown" }, 404);
  await post(path, { action: "removeMany", boxId: "0", members, revision: run.revision }, 400);
  await post(path, { action: "removeMany", boxId: "0", revision: run.revision }, 409);
  await post(path, { action: "removeMany", boxId: "party", revision: run.revision }, 404);
  assert.deepEqual(await client.get("red"), run);
  const key = crypto.randomUUID();
  const result = await post(path, fill, 200, key);
  assert.equal(result.run.revision, run.revision + 1);
  assert.equal(result.run.members.filter((m) => m.level === 20 && !m.slot && m.details.shiny).length, 2);
  assert.equal((await post(path, fill, 200, key)).id, result.id);
  await post(path, fill, 409);
  await post(path, { ...fill, revision: result.run.revision }, 409);
  const mixed = await client.command(result.run, { action: "bulk", rows: [
    { id: "pikachu", values: { name: "Spark" }, destination: "party" },
    { id: "geodude", values: { notes: "Cave" } },
  ] });
  assert.equal(mixed.run.members[3].slot, 4);
  const clear = { action: "removeMany", revision: mixed.run.revision, boxId: "0" };
  const receipt = crypto.randomUUID();
  const removed = await post(path, clear, 200, receipt);
  assert.equal(removed.run.members.length, 5);
  assert.deepEqual(removed.run.boxes, run.boxes);
  await restart();
  assert.equal((await post(path, clear, 200, receipt)).id, removed.id);
  await post(path, clear, 409);
  const back = await post(path, { action: "reverse", ref: removed.id, revision: removed.run.revision });
  assert.deepEqual(back.run.members, mixed.run.members);
  const selected = await post(path, { action: "removeMany", members, revision: back.run.revision });
  assert.equal(selected.run.members.length, 4);
  assert.deepEqual((await get("/runs/red")).members, selected.run.members);
});

test("party size is shared, retryable and revision-checked across resize, restore and copy", async (t) => {
  const { client, post, restart, get } = await fixture(t);
  assert.deepEqual((await client.catalog()).partySize, { min: 1, max: 30, default: 6 });
  const path = "/runs/red/commands";
  let run = await client.get("red");
  const body = { action: "partySize", revision: run.revision };
  for (const size of [0, 31, 1.5, "7", null]) {
    await post(path, { ...body, size }, 422);
    await post("/runs", { partySize: size }, 422);
  }
  await post(path, { ...body, size: 2 }, 422);
  await post(path, { ...body, size: 3, boxId: "unknown" }, 404);
  await post(path, { ...body, size: 12, boxId: "0" }, 422);
  await post(path, { ...body, size: 6 }, 409);
  const size = { ...body, size: 9 };
  const key = crypto.randomUUID();
  const result = await post(path, size, 200, key);
  assert.equal((await post(path, size, 200, key)).id, result.id);
  await post(path, size, 409);
  run = result.run;
  for (const species of ["Oddish", "Squirtle", "Mew"]) ({ run } = await client.command(run, { action: "add", species }));
  assert.equal(run.members.at(-1).slot, 9);
  assert.equal((await client.roster("red")).partySize, 9);
  const party = run.members.map((m) => m.id);
  assert.equal((await client.types("red", { party })).members.length, 9);
  assert.equal((await client.analysis("red", { step: "Brock", party })).party.length, 9);
  const data = await client.exportRun("red");
  assert.equal((await client.importRun(data)).run.partySize, 9);
  assert.equal((await client.command(run, { action: "copy" })).run.partySize, 9);
  const shrink = await client.command(run, { action: "partySize", size: 1, boxId: "0" });
  assert.equal(shrink.run.members.filter((m) => m.slot).length, 1);
  const undo = await client.command(shrink.run, { action: "reverse", ref: shrink.id });
  assert.equal(undo.run.partySize, 9);
  assert.deepEqual(undo.run.members, run.members);
  await restart();
  assert.equal((await get("/runs/red")).partySize, 9);
});

test("winning teams preserve battle species, party order, losses and older wins through export", async (t) => {
  const { client, post } = await fixture(t);
  let { run } = await client.create({ game: "black", strict: true, guided: true, starter: "Oshawott" });
  const starter = run.members[0].id;
  const send = async (input) => {
    const result = await client.command(run, input);
    run = result.run;
    return result.id;
  };
  const patrat = await send({ action: "add", species: "Patrat", level: 14 });
  await send({ action: "log", entry: { kind: "win", step: "Cilan", deaths: [patrat] } });
  await send({ action: "evolve", member: starter });
  const team = [{ member: starter, species: "Oshawott" }, { member: patrat, species: "Patrat" }];
  assert.deepEqual((await client.journal(run.id)).events.find(e => e.step === "Cilan").team, team);
  const bytes = await client.exportRun(run.id);
  assert.equal(new DataView(bytes.buffer, bytes.byteOffset).getUint16(4, true), 16);
  assert.deepEqual(decodeSave(bytes).journal.at(-1).team, team);
  await send({ action: "set", member: patrat, field: "hidden", value: "1" });
  assert.deepEqual((await client.journal(run.id)).events.find(e => e.step === "Cilan").team, team.slice(0, 1));
  const win = crypto.randomUUID();
  await send({ action: "update", entries: [{ id: win, kind: "win", step: "Lenora", deaths: [] }] });
  const path = "/runs/" + run.id + "/commands";
  const input = { action: "update", revision: run.revision, teams: [{ win, team }] };
  await post(path, { ...input, teams: [{ win, team: [...team, ...team] }] }, 422);
  await post(path, { ...input, teams: [{ win, team: [{ member: starter, species: "Patrat" }] }] }, 409);
  const key = crypto.randomUUID();
  const result = await post(path, input, 200, key);
  assert.equal((await post(path, input, 200, key)).id, result.id);
  await post(path, input, 409);
  run = result.run;
  assert.deepEqual(run.journal.at(-1).team, team);
  await post(path, { ...input, revision: run.revision }, 409);
  await send({ action: "reverse", ref: result.id });
  assert.equal(run.journal.at(-1).team, undefined);
});

test("skips become catches in place for existing members, with retry and undo", async (t) => {
  const { client, post } = await fixture(t);
  let { run } = await client.create({ game: "black", guided: true, starter: "Oshawott" });
  const send = async (input) => {
    const result = await client.command(run, input);
    run = result.run;
    return result.id;
  };
  const member = await send({ action: "add", species: "Watchog", name: "Adams", level: 20 });
  const skip = await send({ action: "log", entry: { kind: "skip", step: "Route 1", note: "First catch" } });
  await send({ action: "log", entry: { kind: "win", step: "Lenora", deaths: [member] } });
  const before = run;
  const fix = { skip, member, species: "Patrat", method: "Walk", level: 2 };
  const path = "/runs/" + run.id + "/commands";
  const input = { action: "update", revision: run.revision, catches: [fix] };
  for (const bad of [{ level: 99 }, { species: "Lillipup" }, { skip: crypto.randomUUID() }])
    await post(path, { ...input, catches: [{ ...fix, ...bad }] }, 409);
  await post(path, { ...input, catches: [{ ...fix, level: 0 }] }, 422);
  const key = crypto.randomUUID();
  const ok = await post(path, input, 200, key);
  assert.equal((await post(path, input, 200, key)).id, ok.id);
  await post(path, input, 409);
  run = ok.run;
  assert.deepEqual(run.members, before.members);
  assert.equal(run.journal[1].id, member);
  assert.equal(run.journal[1].note, "First catch");
  assert.equal(run.journal[1].kind, "catch");
  assert.deepEqual(run.journal[2], before.journal[2]);
  assert.match((await client.journal(run.id)).markdown, /Caught Patrat.*Adams/);
  const undo = await send({ action: "reverse", ref: ok.id });
  assert.deepEqual(run.journal, before.journal);
  await send({ action: "reverse", ref: undo });
  assert.deepEqual(run.journal, ok.run.journal);
});

test("move offers span all levels, omit known moves and use the current game's evolution data", async (t) => {
  const { client, request } = await fixture(t);
  let { run } = await client.create({ game: "black", strict: true, guided: true, starter: "Oshawott",
    starterProfile: { details: { move1: "Water Gun" } } });
  const member = run.members[0].id;
  ({ run } = await client.command(run, { action: "set", member, field: "level", value: 29 }));
  assert.deepEqual(await client.learnedMoves(run.id, { member, from: 5 }), [
    { level: 11, move: "Water Sport" }, { level: 13, move: "Focus Energy" },
    { level: 17, move: "Razor Shell" }, { level: 19, move: "Fury Cutter" },
    { level: 23, move: "Water Pulse" }, { level: 25, move: "Revenge" }, { level: 29, move: "Aqua Jet" },
  ]);
  assert.deepEqual(await client.learnedMoves(run.id, { member, from: 29 }), []);
  const url = "/runs/" + run.id + "/learned-moves?member=" + member;
  assert.equal((await request(url + "&from=30")).status, 422);
  assert.equal((await request(url + "&from=5&from=6")).status, 400);
  assert.equal((await request(url + "&from=5&bad=1")).status, 400);
  assert.equal((await request(url + "missing&from=5")).status, 404);

  const sword = await client.create({ game: "sword", strict: true, guided: true });
  const added = await client.command(sword.run, { action: "add", species: "Butterfree", level: 12 });
  assert.deepEqual(await client.learnedMoves(added.run.id, {
    member: added.run.members.at(-1).id, from: "evolution",
  }), [
    { level: 0, move: "Gust" }, { level: 12, move: "Poison Powder" },
    { level: 12, move: "Stun Spore" }, { level: 12, move: "Sleep Powder" },
  ]);
});

test("catch moves use the exact game, and a catch with details is one retryable command", async (t) => {
  const { client, post, request } = await fixture(t);
  const starterProfile = { name: "Fern", details: { move1: "Tackle" } };
  const { run } = await client.create({ game: "red", strict: true, starter: "Bulbasaur", starterProfile });
  assert.equal(run.members[0].name, "Fern");
  assert.equal(run.members[0].details.move1, "Tackle");
  const path = "/runs/" + run.id;
  const input = { species: "Pikachu", level: 16 };
  assert.deepEqual(await client.catchMoves(run.id, input), ["ThunderShock", "Growl", "Thunder Wave", "Quick Attack"]);
  const yellow = await client.create({ game: "yellow", guided: true });
  assert.deepEqual(await client.catchMoves(yellow.run.id, input), ["Tail Whip", "Thunder Wave", "Quick Attack", "Double Team"]);
  const sword = await client.create({ game: "sword", guided: true });
  assert.deepEqual(await client.catchMoves(sword.run.id, input), ["Thunder Wave", "Double Team", "Electro Ball", "Feint"]);
  assert.deepEqual(await client.catchMoves(sword.run.id, { species: "Meowth", form: "Galarian", level: 12 }),
    ["Growl", "Hone Claws", "Scratch", "Pay Day"]);
  const za = await client.create({ game: "legends-za", guided: true });
  assert.deepEqual(await client.catchMoves(za.run.id, { species: "Chikorita", level: 5 }), ["Tackle", "Tail Whip"]);
  assert.deepEqual(await client.catchMoves(run.id, { ...input, species: "Unknown" }), []);
  assert.deepEqual(await client.catchMoves(sword.run.id, { ...input, species: "constructor" }), []);
  const hisui = await client.create({ game: "legends-arceus", guided: true });
  assert.equal((await client.catchMoves(hisui.run.id, { species: "Basculin", level: 50 })).length, 4);
  assert.equal((await request(path + "/catch-moves?species=Pikachu&level=0")).status, 422);
  const entry = { kind: "catch", step: "Route 1", method: "Grass", species: "Pidgey", level: 3 };
  const command = { action: "log", revision: run.revision, entry, name: "Breeze", details: { move1: "Gust" } };
  for (const details of [{ move1: "Surf" }, { gender: "Female" }, { form: "Mega" }])
    await post(path + "/commands", { ...command, details }, 422);
  await post(path + "/commands", { ...command, name: "" }, 422);
  await post(path + "/commands", { ...command, entry: { kind: "skip", step: "Route 1" } }, 422);
  const key = crypto.randomUUID();
  const result = await post(path + "/commands", command, 200, key);
  const retry = await post(path + "/commands", command, 200, key);
  assert.equal(retry.id, result.id);
  assert.equal(result.run.members[1].name, "Breeze");
  assert.deepEqual(result.run.members[1].details, command.details);
  assert.equal(result.run.journal.at(-1).id, result.run.members[1].id);
  await post(path + "/commands", command, 409);
});

async function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "nuz-api-"));
  const store = database();
  let http, base;
  const stop = async () => {
    if (http.listening) await new Promise((r) => http.close(r));
  };
  async function start() {
    http = createServer();
    http.on("request", attach(http, join(dir, "db.sqlite"), store));
    http.listen(0, "127.0.0.1");
    await once(http, "listening");
    base = "http://127.0.0.1:" + http.address().port + "/api/v1";
  }
  await start();
  t.after(async () => {
    await stop();
    rmSync(dir, { recursive: true, force: true });
  });
  const request = (path, opts) => fetch(base + path, opts);
  const get = async (path) => (await request(path)).json();
  async function post(path, data, code = 200, key = crypto.randomUUID()) {
    const binary = data instanceof Uint8Array;
    const result = await request(path, {
      method: "POST",
      headers: {
        "Content-Type": binary ? "application/octet-stream" : "application/json",
        "Idempotency-Key": key,
      },
      body: binary ? data : JSON.stringify(data),
    });
    const json = await result.json();
    assert.equal(result.status, code, JSON.stringify(json).slice(0, 220));
    return json;
  }
  return {
    client: createClient(base),
    nextRequest: () => once(http, "request"),
    request,
    get,
    post,
    restart: async () => {
      await stop();
      await start();
    },
  };
}

test("v1 discovery matches shared commands and recognizes every advertised endpoint", async (t) => {
  const { client, request, nextRequest } = await fixture(t);
  const discovery = nextRequest();
  const info = await client.info();
  assert.equal((await discovery)[0].url, "/api/v1", "the hosted root only matches without a trailing slash");
  assert.deepEqual(info.actions, actions);
  assert.deepEqual(info.streamActions, streamActions);
  assert.equal(info.routes.length, Object.keys(client).length + 2); // docs and client.js
  for (const route of info.routes) {
    const [, path] = route.split(" ");
    const response = await request(path.replace(":id", "red"), { method: "PUT" });
    assert.equal(response.status, 405, route);
  }
  assert.equal((await request("/runs/red/unknown")).status, 404);
});

test("game profiles travel over HTTP without private fields and start an independent revisioned run", async (t) => {
  const { client, post } = await fixture(t);
  const { gameProfile: { format, version }, gameDefinitions: { example } } = await client.catalog();
  const route = await client.previewGameProfile(example);
  assert.deepEqual(route.profile.customGame.definition, example);
  const copyRoute = await client.create({ ...route.create, starter: "Mudkip" });
  assert.deepEqual(await client.gameProfile(copyRoute.run.id), route.profile);
  assert.equal((await client.guide(copyRoute.run.id)).next, "Salt Marsh");
  await post("/game-profile", { ...route.profile, game: "red" }, 422);
  const before = await client.list();
  const profile = {
    format, version, game: "emerald", customGame: { name: "Cloudbreak", gen: 6 },
    partySize: 4, baseAreas: false, areas: ["Harbor", "Summit"], checkpoints: [{ name: "Gale" }],
  };
  await post("/game-profile", { ...profile, trainer: { id: "Private" } }, 400);
  await post("/game-profile", { ...profile, version: 999 }, 422);
  const preview = await client.previewGameProfile(profile);
  assert.deepEqual(preview.areas, profile.areas);
  assert.deepEqual(await client.list(), before);
  const created = await client.create(preview.create, "from-profile");
  const retry = await client.create(preview.create, "from-profile");
  assert.equal(created.run.id, retry.run.id);
  const { run } = await client.command(created.run, { action: "trainer", key: "name", value: "Private" });
  const copy = await client.gameProfile(run.id);
  assert.deepEqual(copy, preview.profile);
  assert.doesNotMatch(JSON.stringify(copy), /Private|revision|journal/);
  assert.equal((await client.areas(run.id)).total, 2);
  assert.equal((await client.checkpoints(run.id)).checkpoints[0].earned, false);
});

test("analysis and types skip eggs until they hatch, preserving explicit what-if teams", async t => {
  const { client } = await fixture(t);
  let { run } = await client.create({ game: "pearl", guided: true, starter: "Turtwig" });
  for (const [species, destination] of [["Riolu", "party"], ["Happiny", "0"]])
    ({ run } = await client.command(run, { action: "add", species, destination, details: { egg: "1" } }));
  const [, egg] = run.members;
  const opponents = [{ species: "Geodude", level: 12 }];
  const result = await client.analysis(run.id, { opponents });
  assert.deepEqual(result.party.map(m => m.species), ["Turtwig"]);
  assert.equal(result.matchups.length, 1);
  assert.deepEqual(result.plan.bench, []);
  assert.deepEqual((await client.types(run.id)).members.map(m => m.species), ["Turtwig"]);
  const party = [egg.id];
  assert.equal((await client.analysis(run.id, { opponents, party })).party[0].species, "Riolu");
  assert.equal((await client.types(run.id, { party })).members[0].species, "Riolu");
  assert.deepEqual(await client.get(run.id), run);
  ({ run } = await client.command(run, { action: "set", member: egg.id, field: "egg", value: "" }));
  assert.deepEqual((await client.analysis(run.id, { opponents })).party.map(m => m.species), ["Turtwig", "Riolu"]);
});

test("Lenora’s Herdier can take mixed criticals in trials while a forced critical applies to every hit", async t => {
  const { client } = await fixture(t);
  const { run: original } = await client.create({ game: "white", guided: true });
  const { run } = await client.command(original, { action: "add", species: "Pignite", level: 17,
    details: { "Atk Stat": "36", move1: "Arm Thrust" } });
  const id = run.members[0].id;
  const plan = async result => {
    const turn = { party: { [id]: { move: "Arm Thrust", hits: 3, result } }, opponents: { 0: { move: "Leer" } } };
    const { fight } = await client.analysis(run.id, { step: "Lenora", fight: { turns: [turn], tries: 500 } });
    const { min, max } = fight.turns[0].steps.find(s => s.side === "party").strikes[0];
    return [min, max, fight.odds.opponents[0]];
  };
  const [min, max, chance] = await plan();
  assert.deepEqual([min, max], [18, 24]);
  // Two or three hits must crit to even have a chance of reaching 52 HP.
  assert.ok(chance < 0.03);
  assert.deepEqual(await plan("crit"), [54, 72, 1]);
  assert.deepEqual(await client.get(run.id), run);
});

test("Lenora's Watchog gets one boosted Retaliate after Herdier falls, leaving the matchup unchanged", async t => {
  const { client } = await fixture(t);
  const created = await client.create({ game: "white", guided: true });
  const { run } = await client.command(created.run, { action: "add", species: "Herdier", level: 18,
    details: { "HP Stat": "55", "Def Stat": "29", move1: "Tackle" } });
  const id = run.members[0].id;
  const ret = { party: { [id]: { move: null } }, opponents: { 1: { move: "Retaliate" } } };
  const first = { party: { [id]: { move: "Tackle" } }, opponents: { 0: { move: null } } };
  const data = await client.analysis(run.id, {
    step: "Lenora", conditions: { opponents: { 0: { hp: 1 } } },
    fight: { turns: [first, ret, ret], tries: 200 },
  });
  const range = ({ min, max }) => [min, max];
  assert.deepEqual(range(data.matchups[1].take.find(m => m.name === "Retaliate").damage), [24, 28]);
  const replies = data.fight.turns.slice(1).map(t => t.steps.find(s => s.name === "Retaliate"));
  assert.deepEqual(replies.map(s => range(s.strikes[0])), [[45, 54], [24, 28]]);
  assert.deepEqual(data.fight.turns[1].before.faintedLastTurn, { opponents: true });
  assert.equal(data.fight.turns[2].before.faintedLastTurn, undefined);
  assert.equal(data.fight.odds.tries, 200);
  assert.deepEqual(await client.get(run.id), run);
});

test("Will's party matches all five HeartGold battle records in game order", async t => {
  const { client } = await fixture(t);
  for (const game of ["heartgold", "soulsilver"]) {
    const { run } = await client.create({ game, guided: true, starter: "Chikorita" });
    const { opponents } = await client.analysis(run.id, { step: "Will" });
    assert.deepEqual(opponents.map(m => [m.species, m.nature, ...m.stats.map(s => Number(s.value))]), [
      ["Xatu", "Relaxed", 114, 77, 80, 83, 93, 73],
      ["Jynx", "Impish", 116, 58, 50, 95, 99, 95],
      ["Exeggutor", "Naive", 141, 95, 87, 68, 119, 63],
      ["Slowbro", "Brave", 141, 85, 107, 36, 99, 82],
      ["Xatu", "Quirky", 119, 80, 76, 97, 97, 76],
    ]);
    assert.ok(opponents.every(m => m.ivs.HP === 30 && m.stats.every(s => !s.estimate)));
    assert.deepEqual(opponents[1].moves.map(m => m.name.replaceAll(" ", "")), ["DoubleSlap", "LovelyKiss", "IcePunch", "Psychic"]);
    assert.equal((await client.analysis(run.id, { step: "Will", conditions: {
      opponents: { 0: { details: { nature: "Hardy" } } },
    } })).opponents[0].stats[3].value, "93");
    assert.deepEqual(await client.get(run.id), run);
  }
});

test("Black analysis reports known trainer IVs and natures and applies trials to that one slot", async (t) => {
  const { client } = await fixture(t);
  const { run } = await client.create({ game: "black", guided: true, starter: "Oshawott" });
  const step = "Lenora";
  const base = await client.analysis(run.id, { step });
  const [herdier, watchog] = base.opponents;
  assert.deepEqual(herdier.ivs, { HP: 6, Atk: 6, Def: 6, Spe: 6, SpA: 6, SpD: 6 });
  assert.equal(herdier.nature, "Adamant");
  assert.equal(herdier.assumedIVs, undefined);
  assert.ok(herdier.stats.every((s) => !s.estimate));
  assert.deepEqual(herdier.stats.map((s) => Number(s.value)), [52, 37, 29, 27, 16, 29]);
  assert.equal(watchog.ivs.HP, 12);
  assert.equal(watchog.nature, "Modest");
  const trial = await client.analysis(run.id, { step, conditions: {
    opponents: { 0: { details: { nature: "Modest", "Atk IV": "0" } } },
  } });
  assert.equal(trial.opponents[0].nature, "Modest");
  assert.deepEqual(trial.opponents[0].ivs, { ...herdier.ivs, Atk: 0 });
  assert.deepEqual(trial.opponents[1], watchog);
  assert.notDeepEqual(trial.matchups[0].take, base.matchups[0].take);
  assert.deepEqual((await client.analysis(run.id, { step })).opponents, base.opponents);
  assert.deepEqual(await client.get(run.id), run);
});

test("Black 2 analysis exposes Challenge Mode's original stat level and honors trial changes", async (t) => {
  const { client, post } = await fixture(t);
  const { run } = await client.create({ game: "black-2", guided: true, starter: "Oshawott" });
  const [normal] = (await client.analysis(run.id, { step: "Cheren" })).opponents;
  assert.equal(normal.ivs.HP, 6);
  assert.equal(normal.statLevel, undefined);
  const step = "Cheren · Challenge Mode";
  const base = await client.analysis(run.id, { step });
  const [patrat, pidove] = base.opponents;
  assert.deepEqual([patrat.level, patrat.statLevel, patrat.nature], [12, 11, "Bold"]);
  assert.deepEqual(patrat.ivs, { HP: 30, Atk: 30, Def: 30, Spe: 30, SpA: 30, SpD: 30 });
  assert.equal(patrat.assumedIVs, undefined);
  assert.deepEqual(patrat.stats[0], { value: "34", estimate: false });
  const trial = await client.analysis(run.id, { step, conditions: {
    opponents: { 0: { details: { "HP IV": "0" } }, 2: { level: 15 } },
  } });
  assert.equal(trial.opponents[0].stats[0].value, "30");
  assert.equal(trial.opponents[0].statLevel, 11);
  assert.deepEqual(trial.opponents[1], pidove);
  assert.equal(trial.opponents[2].statLevel, undefined);
  assert.equal(trial.opponents[2].stats[0].value, "43");
  await post("/runs/" + run.id + "/analysis", { step, conditions: { opponents: { 0: { statLevel: 10 } } } }, 400);
  assert.deepEqual((await client.analysis(run.id, { step })).opponents, base.opponents);
  assert.deepEqual(await client.get(run.id), run);
});

test("Black 2 Memory Link can use the previous save's starter without changing Hugh's team", async (t) => {
  const { client, post } = await fixture(t);
  const { run } = await client.create({ game: "black-2", guided: true, starter: "Tepig" });
  const { steps } = await client.guide(run.id);
  assert.equal(steps.filter((s) => s.memoryLink).length, 4);
  const step = "Bianca · Route 1 rematch";
  const preview = steps.find((s) => s.step === step);
  assert.equal(preview.memoryLink, true);
  assert.deepEqual(preview.opponents, preview.variants.Tepig);
  assert.equal((await client.analysis(run.id, { step })).opponents[0].ivs.HP, 24);
  const { opponents } = await client.analysis(run.id, { step, starter: "Snivy" });
  assert.deepEqual(opponents.map((m) => m.species), preview.variants.Snivy.map((m) => m.species));
  assert.equal(opponents[0].ivs.HP, 30);
  await post("/runs/" + run.id + "/analysis", { step, starter: "Mudkip" }, 422);
  const hugh = await client.analysis(run.id, { step: "Hugh · Aspertia City", starter: "Snivy" });
  assert.equal(hugh.opponents[0].species, "Oshawott");
  assert.deepEqual(await client.get(run.id), run);
});

test("analysis uses individual summary stats for hits and planned turns without editing the party", async (t) => {
  const { client, post } = await fixture(t);
  const made = await client.create({ game: "emerald" });
  const { run } = await client.command(made.run, { action: "add", species: "Swampert", level: 46,
    details: { move1: "Strength", move2: "Surf", "HP Stat": "161" } });
  const id = run.members.at(-1).id;
  const opponents = [{ species: "Snorlax", level: 50, details: { move1: "Strength" } }];
  const plain = await client.analysis(run.id, { party: [id], opponents });
  const input = {
    party: [id], opponents,
    conditions: { party: { [id]: { hp: 75, details: { "HP Stat": "180", "Atk Stat": "222", "Def Stat": "185", "Spe Stat": "12" } } } },
    fight: { turns: [{ party: { [id]: { move: "Strength" } }, opponents: { 0: { move: null } } }] },
  };
  const result = await client.analysis(run.id, input);
  const [mine] = result.party;
  const [{ deal, take }] = result.matchups;
  assert.deepEqual(mine.stats[mine.statNames.indexOf("Atk")], { value: "222", estimate: false });
  assert.equal(mine.stats[mine.statNames.indexOf("SpA")].estimate, true);
  assert.ok(deal[0].damage.min > plain.matchups[0].deal[0].damage.max);
  assert.deepEqual(deal[1].damage, plain.matchups[0].deal[1].damage);
  assert.equal(take[0].damage.hp, 180);
  assert.ok(take[0].damage.max < plain.matchups[0].take[0].damage.min);
  const { after, steps } = result.fight.turns[0];
  assert.deepEqual([after.party[0].max, after.party[0].hp], [180, 135]);
  assert.equal(steps.find((s) => s.side === "party").speed, 12);
  input.conditions.party[id].details["HP Stat"] = 180;
  await post("/runs/" + run.id + "/analysis", input, 422);
  assert.deepEqual(plain.party[0].stats[0], { value: "161", estimate: false });
  assert.deepEqual(await client.get(run.id), run);
});

test("analysis uses the run's move effects and respects a battle generation override", async (t) => {
  const { client } = await fixture(t);
  const made = await client.create({ game: "emerald" });
  const { run } = await client.command(made.run, { action: "add", species: "Gloom", level: 22, details: { move1: "Acid" } });
  const id = run.members.at(-1).id;
  const tryMove = async (move, gen) => {
    const { fight } = await client.analysis(run.id, {
      gen, party: [id], opponents: [{ species: "Snorlax", level: 50 }],
      fight: { turns: [{ party: { [id]: { move, result: ["high", "crit", "works"] } }, opponents: { 0: { move: null } } }] },
    });
    const { steps, after } = fight.turns[0];
    const { strikes: [strike], extra } = steps.find((s) => s.side === "party");
    assert.equal(strike.crit, true);
    assert.equal(strike.dealt, strike.max);
    return [extra, after.opponents[0].boosts];
  };
  assert.deepEqual(await tryMove("Acid"), [{ text: "−1 Def to foe", chance: 10 }, { Def: -1 }]);
  assert.deepEqual(await tryMove("Acid", 4), [{ text: "−1 SpD to foe", chance: 10 }, { SpD: -1 }]);
  assert.deepEqual(await tryMove("Psychic", 1), [{ text: "−1 Spc to foe", chance: 33.2 }, { SpA: -1 }]);
  assert.deepEqual(await tryMove("Waterfall", 4), [{ text: "Flinches", chance: 20 }, {}]);
  assert.deepEqual(await tryMove("Waterfall"), [null, {}]);
  assert.deepEqual(await client.get(run.id), run);
});

test("analysis accepts one Tri Attack status alongside a critical roll and rejects incompatible statuses", async (t) => {
  const { client, post } = await fixture(t);
  const { run: start } = await client.create({ game: "crystal" });
  const { run } = await client.command(start, { action: "add", species: "Porygon", level: 20, details: { move1: "Tri Attack" } });
  const id = run.members.at(-1).id;
  const plan = (result, act = { move: "Tri Attack" }, gen = 2) => ({
    gen, party: [id], opponents: [{ species: "Rapidash", level: 50 }],
    fight: { turns: [{ party: { [id]: { ...act, result } }, opponents: { 0: { move: null } } }] },
  });
  const { fight } = await client.analysis(run.id, plan(["high", "crit", "brn"]));
  const [{ steps, after }] = fight.turns;
  const { strikes: [hit], extra } = steps.find((s) => s.side === "party");
  assert.deepEqual(extra.choices, ["par", "frz", "brn"].map((result) => ({ result, chance: 6.7 })));
  assert.deepEqual([hit.crit, hit.dealt, after.opponents[0].status], [true, hit.max, "brn"]);
  const called = await client.analysis(run.id, plan("frz", { move: "Metronome", calls: "Tri Attack" }));
  assert.equal(called.fight.turns[0].after.opponents[0].status, "frz");
  const sunny = await client.analysis(run.id, { ...plan("frz"), conditions: { field: { weather: "Sun" } } });
  const [turn] = sunny.fight.turns;
  assert.deepEqual(turn.steps.find((s) => s.side === "party").extra.choices.map((c) => c.result), ["par", "brn"]);
  assert.equal(turn.after.opponents[0].status, undefined);
  for (const bad of [
    plan(["par", "frz"]), plan(["works", "brn"]), plan(["frz", "miss"]), plan("par", undefined, 1),
    plan("brn", { move: "Tackle" }), plan("par", { move: null }), plan("par", { move: "Metronome", calls: "Ice Beam" }),
  ]) await post("/runs/" + run.id + "/analysis", bad, 422);
  assert.deepEqual(await client.get(run.id), run);
});

test("analysis describes and plays Growth with the generation and weather it was given", async (t) => {
  const { client } = await fixture(t);
  const { run: made } = await client.create({ game: "black" });
  const { run } = await client.command(made, { action: "add", species: "Venusaur", level: 32, details: { move1: "Growth" } });
  const id = run.members.at(-1).id;
  for (const [gen, weather, expected] of [[4, "Sun", { SpA: 1 }], [5, "Sun", { Atk: 2, SpA: 2 }], [5, "Rain", { Atk: 1, SpA: 1 }]]) {
    const { party, fight } = await client.analysis(run.id, {
      gen, party: [id], opponents: [{ species: "Snorlax", level: 50 }], conditions: { field: { weather } },
      fight: { turns: [{ party: { [id]: { move: "Growth" } }, opponents: { 0: { move: null } } }] },
    });
    assert.deepEqual(party[0].moves[0].stages.self, expected);
    assert.deepEqual(fight.turns[0].after.party[0].boosts, expected);
  }
});

test("analysis accepts compatible move results and rejects contradictory combinations", async (t) => {
  const { client, post } = await fixture(t);
  const made = await client.create({ game: "platinum" });
  const { run } = await client.command(made.run, { action: "add", species: "Garchomp", level: 52, details: { move1: "Crunch" } });
  const id = run.members.at(-1).id;
  const plan = (result, action = { move: "Crunch" }) => ({
    party: [id], opponents: [{ species: "Spiritomb", level: 58 }],
    fight: { luck: "worst", turns: [{ party: { [id]: { ...action, result } }, opponents: { 0: { move: null } } }], tries: 10 },
  });
  const { fight } = await client.analysis(run.id, plan(["high", "crit", "works"]));
  const [{ steps, after }] = fight.turns;
  const { strikes: [hit] } = steps.find((s) => s.side === "party");
  assert.deepEqual([hit.crit, hit.dealt, after.opponents[0].boosts.Def], [true, hit.max, -1]);
  assert.equal(fight.odds.tries, 10);
  const single = await client.analysis(run.id, plan("crit"));
  assert.equal(single.fight.turns[0].after.opponents[0].hp, hit.before - hit.min);
  for (const invalid of [[], [null], ["crit", "bogus"], ["high", "low"], ["average", "high"], ["crit", "crit"],
    ["works", "works"], ["miss", "crit"], ["high", "stopped"], ["stopped", "miss"], ["miss", "works"], ["low", "crit", "works", "high"]])
    await post("/runs/" + run.id + "/analysis", plan(invalid), 422);
  for (const action of [{ item: "Potion" }, { move: null }, { switch: id }])
    await post("/runs/" + run.id + "/analysis", plan(["crit", "works"], action), 422);
  assert.deepEqual(await client.get(run.id), run);
});

test("analysis reports eligible forced switches and accepts an incoming member ID or opponent place", async (t) => {
  const { client, post } = await fixture(t);
  let { run } = await client.create({ game: "black", guided: true });
  for (const species of ["Simisear", "Krookodile", "Swoobat"])
    ({ run } = await client.command(run, { action: "add", species, level: 45 }));
  const [first, bench, sent] = run.members.map((m) => m.id);
  const opponents = ["Druddigon", "Fraxure", "Haxorus"].map((species) => ({ species, level: 40, details: { move1: "Dragon Tail" } }));
  const path = "/runs/" + run.id + "/analysis";
  const plan = (to) => ({
    opponents,
    fight: { turns: [{ party: { [first]: { switch: sent } }, opponents: { 0: { move: "Dragon Tail", to } } }, {}], tries: 10 },
  });
  const { fight } = await client.analysis(run.id, plan());
  assert.deepEqual(fight.turns[0].steps[1].forcedSwitch, { side: "party", eligible: [0, 1], incoming: 0, mode: "random" });
  const chosen = await post(path, plan(bench));
  assert.deepEqual(chosen.fight.turns[0].steps[1].forcedSwitch, { side: "party", eligible: [0, 1], incoming: 1, mode: "chosen" });
  assert.deepEqual(chosen.fight.turns[1].before.out.party, [1]);
  const reverse = await post(path, { opponents, fight: { turns: [{ party: { [first]: { move: "Roar", to: 2 } }, opponents: { 0: { move: null } } }] } });
  const push = reverse.fight.turns[0].steps.find((s) => s.side === "party");
  assert.deepEqual(push.forcedSwitch, { side: "opponents", eligible: [1, 2], incoming: 2, mode: "chosen" });
  await post(path, plan("unknown"), 422);
  assert.deepEqual(await client.get(run.id), run);
});

test("per-move critical previews are local to matchups and do not fix the outcome of fights or strategy trials", async t => {
  const { client } = await fixture(t);
  const made = await client.create({ game: "black", guided: true });
  const { run } = await client.command(made.run, { action: "add", species: "Herdier", level: 25,
    details: { move1: "Tackle", move2: "Rock Blast", move3: "Growl", move4: "Seismic Toss" } });
  const id = run.members[0].id;
  const move = "Volt Switch";
  const input = {
    opponents: [{ species: "Emolga", level: 25, details: { move1: "Quick Attack", move2: move } }],
    fight: { turns: [{ party: { [id]: { move: "Tackle" } }, opponents: { 0: { move } } }], tries: 20 },
    strategy: { tries: 20, maxTurns: 2 },
  };
  const analyze = conditions => client.analysis(run.id, { ...input, conditions });
  const before = await analyze({});
  const party = { [id]: { crits: ["Tackle", "rockblast"], hits: { "Rock Blast": 4 } } };
  const opponents = { 0: { crits: ["volt-switch"] } };
  const checked = await analyze({ party, opponents });
  const { deal, take } = checked.matchups[0];
  assert.deepEqual(take[0], before.matchups[0].take[0]);
  assert.ok(take[1].damage.max > before.matchups[0].take[1].damage.max);
  assert.ok(deal[0].damage.max > before.matchups[0].deal[0].damage.max);
  assert.equal(deal[1].damage.hits, 4);
  assert.deepEqual(checked.party[0].moves.map(m => !!m.crit), [true, true, false, false]);
  assert.deepEqual(checked.opponents[0].moves.map(m => !!m.crit), [false, true]);
  assert.deepEqual(checked.fight, before.fight);
  const sameHits = await analyze({ party: { [id]: { hits: party[id].hits } } });
  assert.deepEqual(checked.strategy, sameHits.strategy);
  const double = await client.analysis(run.id, { opponents: input.opponents, conditions: { field: { double: true }, opponents },
    turn: { party: [{ member: id, move: null }], opponents: [{ opponent: 0, move }] } });
  assert.equal(double.turn.party[0].max, take[1].damage.max);
  for (const crits of [null, true, move, [null], [""], ["Tackle", "tackle"], ["Growl"], ["Seismic Toss"], ["Thunder"]])
    await assert.rejects(analyze({ party: { [id]: { crits } } }), { status: 422 });
  await assert.rejects(analyze({ opponents: { 0: { crits: ["Tackle"] } } }), { status: 422 });
  assert.deepEqual(await client.get(run.id), run);
});

test("analysis accepts per-move counts on either side and a separate count for a planned turn", async (t) => {
  const { client, post } = await fixture(t);
  const made = await client.create({ game: "scarlet" });
  const { run } = await client.command(made.run, { action: "add", species: "Cloyster", level: 40 });
  const member = run.members.at(-1).id;
  const path = "/runs/" + run.id + "/analysis";
  const move = "Rock Blast";
  const opponents = [{ species: "Snorlax", level: 50, details: { move1: move } }];
  const party = (hits, details) => ({ [member]: { moves: [move, "Surf", "Double Kick"], hits, details } });
  const conditions = {
    party: party({ [move]: 5 }),
    opponents: { 0: { hits: { rockblast: 2 } } },
    field: { double: true },
  };
  const fight = (act) => ({ turns: [{ party: { [member]: act }, opponents: { 0: { move: null } } }] });
  const data = await client.analysis(run.id, {
    opponents, conditions, fight: fight({ move, hits: 2 }),
    turn: { party: [{ member, move }], opponents: [{ opponent: 0, move: null }] },
  });
  const [rock, surf, kick] = data.party[0].moves;
  assert.deepEqual(rock.hits, { min: 2, max: 5, usual: 3, count: 5 });
  assert.equal(surf.hits, undefined);
  assert.equal(kick.hits.min, kick.hits.max);
  const { deal, take } = data.matchups[0];
  assert.equal(deal[0].damage.hits, 5);
  assert.equal(take[0].damage.hits, 2);
  assert.equal(data.turn.opponents[0].max, deal[0].damage.max);
  const step = data.fight.turns[0].steps.find((s) => s.side === "party");
  assert.equal(step.hits, 2);
  assert.equal(step.strikes[0].max * 5, deal[0].damage.max * 2);
  const varying = { ...fight({ move, hits: "roll" }), tries: 100 };
  const result = await client.analysis(run.id, { opponents, conditions, fight: varying });
  const rolled = result.fight.turns[0].steps.find(s => s.side === "party");
  assert.equal(rolled.hits, 5);
  assert.ok(rolled.notes.some(n => n.text.includes("2–5 hits")));
  assert.equal(result.fight.odds.tries, 100);
  for (const hits of [2, [], null, { [move]: "roll" }, { [move]: "2" }, { [move]: 1 }, { [move]: 6 }, { [move]: 2.5 },
    { [move]: 2, rockblast: 4 }, { Surf: 1 }, { "Double Kick": 2 }, { "Bullet Seed": 5 }])
    await post(path, { opponents, conditions: { party: party(hits) } }, 422);
  for (const details of [{ ability: "Skill Link" }, { item: "Loaded Dice" }])
    await post(path, { opponents, conditions: { party: party({ [move]: 3 }, details) } }, 422);
  for (const act of [{ hits: 3 }, { move, hits: null }, { move, hits: 1 }, { move: "Surf", hits: 2 },
    { move: "Triple Axel", hits: "roll" }, { move: "Double Kick", hits: "roll" }, { move, hits: "random" }, { hits: "roll" },
    { move: "Double Kick", hits: 2 }, { move: "Metronome", calls: move, hits: 6 }, { move: "Surf", calls: move, hits: 2 }])
    await post(path, { opponents, conditions, fight: fight(act) }, 422);
  assert.deepEqual(await client.get(run.id), run);
});

test("v1 commands cover the advertised API, guide, journal, analysis and portable files", async (t) => {
  const { request, get, post } = await fixture(t);
  const root = await get("");
  assert.match(await (await request("/docs")).text(), /Idempotency-Key/);
  const used = new Set();
  const catalog = await get("/catalog");
  assert.ok(catalog.trainerFields.image && catalog.details.gender && !catalog.details.number);
  assert.deepEqual(catalog.presets.map((theme) => theme.design), ["Classic", "Generations", "League", "Journey"]);
  assert.match(catalog.typeColors.Fire, /^#[0-9a-f]{6}$/);
  const { run: created } = await post("/runs", { title: "Route test", starter: "Squirtle" }, 201);
  const path = "/runs/" + created.id;
  let run = created;
  const send = async (action, input = {}) => {
    used.add(action);
    const result = await post(
      path + "/commands",
      { revision: run.revision, action, ...input },
      ["copy", "next"].includes(action) ? 201 : 200,
    );
    if (!["copy", "next"].includes(action)) run = result.run;
    return result;
  };
  const member = run.members[0].id;
  assert.equal((await get(path + "/guide")).next, "Rival · Lab");
  assert.ok((await get(path + "/roster")).moves.length > 50);
  await send("log", {
    entry: { kind: "catch", step: "Route 1", method: "Grass", species: "Pidgey", level: 3 },
  });
  await send("rename", { title: "New name" });
  await send("track", { base: trackingBase(run), trainer: [{ key: "time", value: "1:54" }] });
  await send("event", { event: { kind: "note", note: "Listening for the next encounter" } });
  assert.equal((await get(path + "/run-report")).events[0].detail, "Listening for the next encounter");
  await send("trainer", { key: "id", value: "00129" });
  await send("package", { name: "Hardcore Nuzlocke" });
  await send("rules", { rules: { ...run.rules, notes: "No trades" } });
  await send("style", { style: { accent: "#ff6a00" } });
  await send("set", { member, field: "level", value: 16 });
  await send("evolve", { member });
  assert.equal(run.members[0].species, "Wartortle");
  await send("moves", { member, moves: ["Bubble", "Tackle"] });
  const { id: boxId } = await send("box", { name: "Reserve" });
  await send("box", { name: "Champs", boxId, style: { background: "sky", inheritFrom: "Champs" } });
  const { id: other } = await send("add", { species: "Eevee", destination: boxId });
  await send("set", { member: other, field: "slot", value: "party" });
  const { id: twin } = await send("duplicate", { member: other });
  await send("order", { member: twin, before: member });
  assert.deepEqual([run.members.find((m) => m.id === twin).slot, run.members[0].slot], [1, 2]);
  await send("remove", { member: twin });
  await post(path + "/commands", { revision: run.revision, action: "remove", member: twin }, 404);
  const { id: spare } = await send("box", { name: "Spare" });
  await send("order", { boxId: spare, before: boxId });
  await send("remove", { boxId: spare });
  assert.deepEqual(run.boxes.map((b) => b.name), ["Box 1", "Champs"]);
  await send("update", { trainer: [{ key: "money", value: "500" }] });
  assert.equal(run.trainer.money, "500");
  const scan = await post(path + "/analysis", { step: "Brock" });
  assert.equal(scan.matchups.length, 6);
  assert.ok(scan.matchups[0].deal[0].damage.max > 0);
  const { fight } = await post(path + "/analysis", { step: "Brock", fight: { turns: [{}, {}], tries: 10 } });
  assert.deepEqual([fight.turns.length, fight.odds.tries], [2, 10]);
  const { fight: split } = await post(path + "/analysis", { step: "Brock", fight: { turns: [{}], forks: [{ turns: [{}] }, { turns: [{ opponents: { 0: { move: null } } }] }], tries: 10 } });
  assert.deepEqual(split.forks.map((f) => [f.turns[0].turn, f.turns.length, f.odds.tries]), [[2, 1, 10], [2, 1, 10]]);
  assert.deepEqual(split.forks[0].turns[0], fight.turns[1]);
  await post(path + "/analysis", { step: "Brock", fight: { turns: [{}], forks: [{ turns: [] }] } }, 422);
  await post(path + "/analysis", { step: "Brock", fight: { turns: [{ party: { nobody: {} } }] } }, 422);
  await send("log", {
    entry: { kind: "win", step: "Brock", deaths: [other], causes: { [other]: "Bide" } },
  });
  assert.deepEqual((await get(path + "/guide")).earned, ["Boulder"]);
  const battleEvents = (await get(path + "/journal")).events.filter((e) => e.step === "Brock");
  assert.deepEqual(battleEvents.map((e) => e.kind), ["win", "death"]);
  assert.ok(battleEvents[0].battleId);
  assert.equal(battleEvents[1].battleId, battleEvents[0].battleId);
  assert.equal(run.members.find((m) => m.id === other).slot, 0);
  await send("set", { member: other, field: "cause", value: "Critical hit" });
  await send("game", { game: "firered", customGame: { name: "Radical Red", gen: 9 } });
  const later = await post(path + "/analysis", {
    gen: 9,
    opponents: [{ species: "Pikachu", level: 20 }],
  });
  assert.equal(later.rules.gen, 9);
  assert.equal((await get(path + "/roster")).gen, 9);
  await send("partySize", { size: 9 });
  const extra = await send("add", { species: "Mew" });
  await send("bulk", { members: [extra.id, member], values: { gift: "1" } });
  await send("removeMany", { members: [extra.id] });
  const copied = await send("copy", { title: "Attempt 2" });
  assert.equal(copied.run.partySize, 9);
  assert.equal(copied.run.trainer.id, "00129");
  assert.equal(copied.run.members[0].versions.level, "");
  const bytes = new Uint8Array(await (await request(path + "/export")).arrayBuffer());
  assert.equal(decodeSave(bytes).journal.at(-1).causes[other], "Critical hit");
  const imported = await post("/import", bytes, 201);
  assert.deepEqual(imported.run.members, copied.run.members);
  await send("next", { game: "black" });
  await send("delete");
  const restore = await send("restore");
  const undo = await send("reverse", { ref: restore.id });
  assert.equal(run.deleted, true);
  await send("reverse", { ref: undo.id });
  assert.equal(run.deleted, false);
  assert.deepEqual(await get(path), run);
  assert.equal((await get("/runs")).length, 5);
  assert.deepEqual([...used].sort(), Object.keys(root.actions).sort());
});

test("spreadsheet reads sort inside each location without changing the run", async (t) => {
  const { client, request } = await fixture(t);
  assert.ok((await client.info()).routes.includes("GET /runs/:id/spreadsheet"));
  assert.deepEqual((await client.catalog()).spreadsheet, {
    fields: ["name", "species", "level"], directions: ["asc", "desc"],
  });
  let run = await client.get("red");
  for (const member of ["pidgey", "rattata", "geodude"])
    ({ run } = await client.command(run, { action: "set", member, field: "slot", value: 0 }));
  ({ run } = await client.command(run, { action: "box", name: "Reserves" }));
  const file = await client.exportRun("red");
  const sheet = await client.spreadsheet("red", { by: "level", direction: "desc" });
  assert.equal(sheet.revision, run.revision);
  assert.deepEqual(sheet.sort, { by: "level", direction: "desc" });
  assert.deepEqual(sheet.groups.map((group) => group.name), ["Party", "Box 1", "Reserves"]);
  assert.deepEqual(sheet.groups.map((g) => g.members.map((m) => m.level)), [[10, 8, 6], [9, 5, 3], []]);
  assert.deepEqual(sheet.groups[0].members[0], {
    id: "butterfree", name: "Mabel", species: "Butterfree", level: 10,
  });
  const names = await client.spreadsheet("red", { by: "name" });
  assert.equal(names.sort.direction, "asc");
  assert.deepEqual(names.groups[1].members.map((m) => m.name), ["Biscuit", "Pip", "Rocky"]);
  const original = await client.spreadsheet("red");
  assert.equal(original.sort, null);
  assert.deepEqual(original.groups[1].members.map((m) => m.name), ["Pip", "Biscuit", "Rocky"]);
  for (const [query, status] of [
    ["by=unknown", 422], ["by=level&direction=up", 422], ["direction=desc", 422],
    ["by=level&by=name", 400], ["other=1", 400],
  ]) {
    const res = await request("/runs/red/spreadsheet?" + query);
    assert.equal(res.status, status);
    assert.ok((await res.json()).error);
  }
  assert.equal((await request("/runs/missing/spreadsheet")).status, 404);
  assert.equal((await request("/runs/red/spreadsheet", { method: "POST" })).status, 405);
  assert.deepEqual(await client.get("red"), run);
  assert.deepEqual(await client.exportRun("red"), file);
});

test("HTTP writes are atomic, reject stale revisions and deduplicate across restart", async (t) => {
  const { get, post, restart } = await fixture(t);
  const path = "/runs/red/commands";
  const add = { action: "add", species: "Mew", revision: 0 };
  const result = await post(path, add, 200, "key");
  await post(path, add, 409);
  await post(path, { ...add, species: "Ditto" }, 409, "key");
  await restart();
  const retry = await post(path, add, 200, "key");
  assert.equal(retry.status, "duplicate");
  assert.equal(retry.id, result.id);
  assert.equal(retry.run.members.length, 7);
  assert.equal((await get("/runs/red/history")).length, 1);
  await post(path, { action: "reverse", ref: retry.id, revision: retry.revision });
  assert.equal((await get("/runs/red")).members.length, 6);
  assert.equal((await get("/runs/red/history?after=1"))[0].ref, result.id);
});

test("API retries and undo span a checkpoint without rewinding newer fields", async (t) => {
  const { get, post, restart } = await fixture(t);
  const path = "/runs/red/commands";
  const rename = { action: "set", revision: 0, member: "pidgey", field: "name", value: "Sky" };
  const first = await post(path, rename, 200, "original");
  for (let revision = 1; revision <= 128; revision++)
    await post(path, { action: "set", revision, member: "pidgey", field: "level", value: revision % 2 + 4 });
  await restart();
  const retry = await post(path, rename, 200, "original");
  assert.equal(retry.status, "duplicate");
  assert.equal(retry.id, first.id);
  assert.equal(retry.revision, 1);
  assert.equal(retry.run.revision, 129);
  await post(path, { ...rename, revision: 128 }, 409);
  await post(path, { ...rename, value: "Other" }, 409, "original");
  const undo = await post(path, { action: "reverse", revision: 129, ref: first.id });
  assert.equal(undo.run.members[0].name, "Pip");
  assert.equal(undo.run.members[0].level, 4);
  assert.equal((await get("/runs/red/history?after=129"))[0].ref, first.id);
  await restart();
  assert.deepEqual(await get("/runs/red"), undo.run);
});

test("HTTP rejects foreign origins, invalid targets, bad bodies and client-supplied patches", async (t) => {
  const { get, post, request } = await fixture(t);
  const path = "/runs/red/commands";
  assert.equal(
    (await request("/runs", { headers: { Origin: "https://example.org" } })).status,
    403,
  );
  assert.equal((await request("/runs", { method: "POST", body: "{}" })).status, 415);
  assert.equal(
    (
      await request("/runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{",
      })
    ).status,
    400,
  );
  await post("/import", new Uint8Array(2), 422);
  await post("/runs", { game: "bogus" }, 422);
  await post("/runs", { customGame: { name: "Hack", gen: 70 } }, 422);
  await post(path, { action: "delete" }, 428);
  await post(path, { revision: 0, action: "reverse", ref: crypto.randomUUID(), patch: {} }, 400);
  await post(
    path,
    { revision: 0, action: "set", member: "pidgey", field: "number", value: "44" },
    422,
  );
  await post(
    path,
    { revision: 0, action: "set", member: "pidgey", field: "level", value: -1 },
    422,
  );
  await post(path, { revision: 0, action: "set", member: "pidgey", field: "slot", value: 2 }, 409);
  await post(path, { revision: 0, action: "add", species: "Mew", destination: "missing" }, 404);
  await post(
    path,
    {
      revision: 0,
      action: "log",
      entry: { kind: "catch", step: "Route 1", species: "Ditto", level: 3, method: "Grass" },
    },
    422,
  );
  assert.equal((await get("/runs/red")).revision, 0);
});

test("the standalone client passes revisions, exposes retry keys and round-trips files", async (t) => {
  const { client, request } = await fixture(t);
  const source = await request("/client.js");
  assert.match(source.headers.get("content-type"), /javascript/);
  assert.equal((await client.info()).version, 1);
  const { run } = await client.create({ title: "First run", starter: "Charmander" });
  const command = { action: "set", member: run.members[0].id, field: "name", value: "Torch" };
  const update = await client.command(run, command, "same-input");
  assert.equal((await client.command(run, command, "same-input")).id, update.id);
  await assert.rejects(
    client.command(run, command),
    (e) => e instanceof NuzlockeError && e.status === 409,
  );
  assert.equal((await client.history(run.id, run.revision))[0].id, update.id);
  assert.equal((await client.get(run.id)).members[0].name, "Torch");
  assert.equal((await client.guide(run.id)).starter, "Charmander");
  assert.equal((await client.analysis(run.id, { step: "Brock" })).opponents.length, 2);
  const copy = await client.importRun(await client.exportRun(run.id));
  assert.equal(copy.run.members[0].name, "Torch");
  assert.equal((await client.list()).length, 3);
});

// OBS sources exist only on a local SQLite server.
test("OBS permissions, versions, stable holds, link reset and trash", { skip: !!postgres }, async (t) => {
  const { get, post, client, restart } = await fixture(t);
  const path = "/runs/red/stream";
  const config = (await client.catalog()).stream.defaults;
  config.theme.art = "Sprites";
  assert.equal((await client.stream("red")).version, 0);
  const input = { action: "live", config, version: 0, revision: 0 };
  await post(
    path,
    { ...input, config: { ...config, theme: { ...config.theme, css: "@import" } } },
    400,
  );
  await post(path, { ...input, config: { ...config, layout: "other" } }, 422);
  await post(path, { ...input, config: { ...config, delay: 121 } }, 422);
  await post(path, { ...input, config: { ...config, alerts: "yes" } }, 422);
  await post(path, { ...input, revision: 2 }, 409);
  const first = await client.controlStream("red", input, "broadcast");
  assert.equal(first.mode, "live");
  assert.equal((await post(path, input, 200, "broadcast")).status, "duplicate");
  await post(path, input, 409);
  await post(path, { ...input, version: 1 }, 409, "broadcast");
  const { origin } = new URL(first.url);
  assert.equal((await fetch(origin + "/api/v1/runs")).status, 404);
  assert.equal((await fetch(origin + "/sync")).status, 404);
  const released = (await client.stream("red", true)).image;
  assert.doesNotMatch(released, /Pip|Biscuit|Lv\. |revision|id="/);
  config.names = true;
  const update = await post(path, { ...input, version: 1 });
  assert.equal(first.url, update.url);
  const { image } = await client.stream("red", true);
  assert.match(image, /Pip/);
  await post(path, { action: "hold", version: 2 });
  const { run } = await client.command(await client.get("red"), {
    action: "set",
    member: "pidgey",
    field: "hidden",
    value: "1",
  });
  await restart();
  assert.equal((await get(path)).url, first.url);
  assert.equal((await get(path + "?preview=1")).image, image);
  await post(path, { action: "resume", version: 3, revision: run.revision });
  const visible = (await get(path + "?preview=1")).image;
  assert.doesNotMatch(visible, /Pip/);
  assert.equal(visible.match(/<img /g).length, 5);
  const link = await post(path, { action: "rotate", version: 4 });
  assert.notEqual(link.url, first.url);
  assert.equal(link.mode, "hidden");
  await post(path, { action: "resume", version: 5, revision: run.revision });
  const trash = await post("/runs/red/commands", { action: "delete", revision: run.revision });
  await post("/runs/red/commands", { action: "restore", revision: trash.run.revision });
  assert.equal((await get(path + "?preview=1")).image, null);
  assert.equal((await get(path)).mode, "hidden");
});

test("a delayed source cannot be read or held early, including after a restart", { skip: !!postgres }, async (t) => {
  const { client, restart, get, post } = await fixture(t);
  const path = "/runs/red/stream";
  const config = { ...(await client.catalog()).stream.defaults, delay: 120, badges: true, cap: true, deaths: true };
  const control = (action, version, extra = {}) => post(path, { action, version, ...extra });
  await control("live", 0, { revision: 0, config });
  const read = async () => (await get(path + "?preview=1")).image;
  assert.equal(await read(), null);
  await control("hold", 1);
  await restart();
  assert.equal(await read(), null);
  await control("test", 2, { config });
  assert.match(await read(), /3\/8/);
  await control("live", 3, { revision: 0, config: { ...config, delay: 0 } });
  assert.match(await read(), /Deaths/);
  await control("hide", 4);
  assert.equal(await read(), null);
});

test("Red strict mode shares its schema, rejects incompatible edits and survives restart and export", async (t) => {
  const { get, post, request, restart } = await fixture(t);
  const { strictGames, games } = await get("/catalog");
  assert.deepEqual(strictGames, Object.keys(games));
  const hack = { game: "red", customGame: { name: "Radical Red", gen: 9 } };
  await post("/runs", { ...hack, strict: true }, 422);
  let { run } = await post("/runs", { game: "red", strict: true, starter: "Bulbasaur" }, 201);
  const path = "/runs/" + run.id;
  const member = run.members[0].id;
  const { schema, species, moves } = await get(path + "/roster");
  assert.equal(species.length, 151);
  assert.equal(species[150].name, "Mew");
  assert.equal(schema.fields.includes("ability"), false);
  assert.deepEqual(schema.evolutions.Eevee.sort(), ["Flareon", "Jolteon", "Vaporeon"]);
  assert.deepEqual(schema.evolutions.Golbat, []);
  assert.ok(schema.learnsets.Raichu.includes("ThunderShock"));
  assert.ok(schema.learnsets.Butterfree.includes("String Shot"));
  assert.ok(schema.learnsets.Bulbasaur.includes("Cut"));
  assert.equal(
    moves.some((m) => m.value === "Moonblast"),
    false,
  );
  for (const { name } of species) {
    assert.ok(schema.learnsets[name].length, name);
    for (const move of schema.learnsets[name])
      assert.ok(
        moves.some((m) => m.value === move && m.hint),
        name + " " + move,
      );
  }
  const send = async (command, code = 200) => {
    const result = await post(path + "/commands", { revision: run.revision, ...command }, code);
    if (code === 200) run = result.run;
    return result;
  };
  const set = (field, value, code) => send({ action: "set", member, field, value }, code);
  for (const [field, value] of [
    ["ability", "Overgrow"],
    ["item", "Berry"],
    ["gender", "Male"],
    ["shiny", "1"],
    ["SpD Stat", "8"],
    ["Atk IV", "16"],
    ["HP IV", "4"],
    ["Spe EV", "65536"],
    ["species", "Chikorita"],
    ["level", 101],
    ["move1", "Surf"],
    ["ball", "Dive Ball"],
    ["method", "Egg"],
    ["met", "Route 101"],
    ["metLevel", "101"],
  ])
    await set(field, value, 422);
  await send({ action: "add", species: "My custom Pokémon" }, 422);
  await send({ action: "game", ...hack, strict: true }, 422);
  for (const moves of [
    ["Tackle", "Cut", "Growl", "Vine Whip", "Toxic"],
    ["Tackle", "tackle"],
    ["Surf"],
    ["Moonblast"],
  ])
    await send({ action: "moves", member, moves }, 422);
  await send({ action: "moves", member, moves: ["Tackle", "Cut", "PoisonPowder", "Vine Whip"] });
  await set("species", "Magikarp", 422);
  await send({ action: "evolve", member });
  assert.equal(run.members[0].species, "Ivysaur");
  await set("Spe EV", "65535");
  await set("SpA IV", "15");
  await set("level", 100);
  await restart();
  assert.equal((await get(path)).strict, true);
  const copy = await send({ action: "copy" }, 201);
  assert.equal(copy.run.strict, true);
  const bytes = new Uint8Array(await (await request(path + "/export")).arrayBuffer());
  assert.equal(bytes[4], 12);
  const imported = await post("/import", bytes, 201);
  assert.equal(imported.run.strict, true);
  assert.equal(imported.run.members[0].details["SpA IV"], "15");
  const change = { revision: run.revision, action: "game", ...hack };
  const result = await post(path + "/commands", change, 200, "switch-game");
  assert.equal(result.run.strict, undefined);
  await post(path + "/commands", change, 409);
  assert.equal((await post(path + "/commands", change, 200, "switch-game")).status, "duplicate");
  run = result.run;
  assert.equal((await get(path + "/roster")).schema, undefined);
  const undo = await send({ action: "reverse", ref: result.id });
  assert.equal(run.strict, true);
  await send({ action: "reverse", ref: undo.id });
  assert.equal(run.strict, undefined);
  await set("ability", "Overgrow");
  await send({ action: "game", game: "red", strict: true });
  await set("ability", "Chlorophyll", 422);
  await send({ action: "game", game: "red", strict: false });
  assert.equal(run.members[0].details.ability, "Overgrow");
});

test("strict mode follows each game's own Pokémon, moves and fields over HTTP", async (t) => {
  const { get, post, request, restart } = await fixture(t);
  let { run } = await post("/runs", { game: "sword", strict: true, guided: true, starter: "Grookey" }, 201);
  const path = "/runs/" + run.id;
  const send = async (command, code = 200) => {
    const result = await post(path + "/commands", { revision: run.revision, ...command }, code);
    if (code === 200) run = result.run;
    return result;
  };
  const { schema, species, moves } = await get(path + "/roster");
  assert.equal(schema.game, "sword");
  assert.equal(species.find((s) => s.name === "Grookey").number, 810);
  assert.ok(!species.some((s) => s.name === "Weedle"));
  assert.ok(moves.some((m) => m.value === "Drum Beating") && !moves.some((m) => m.value === "Pursuit"));
  await send({ action: "add", species: "Weedle" }, 422);
  await send({ action: "add", species: "Meowth" });
  const member = run.members[1].id;
  const set = (field, value, code) => send({ action: "set", member, field, value }, code);
  // Icy Wind is Kantonian Meowth's, Metal Claw is Galarian Meowth's.
  await send({ action: "moves", member, moves: ["Metal Claw"] }, 422);
  await send({ action: "moves", member, moves: ["Icy Wind"] });
  await set("form", "Galarian", 422);
  await send({ action: "moves", member, moves: [] });
  await set("form", "Hisuian", 422);
  await set("form", "Galarian");
  await send({ action: "moves", member, moves: ["Metal Claw"] });
  await set("ability", "Technician", 422);
  await set("ability", "Tough Claws");
  await set("item", "Safety Goggles");
  await set("item", "Venusaurite", 422);
  await set("ball", "Beast Ball");
  await set("Atk IV", "32", 422);
  await set("Atk EV", "253", 422);
  await set("Atk EV", "252");
  await set("Spe EV", "252");
  await set("HP EV", "7", 422);
  await set("HP EV", "6");
  await set("teraType", "Fire", 422);
  await restart();
  const bytes = new Uint8Array(await (await request(path + "/export")).arrayBuffer());
  assert.equal(bytes[4], 14);
  const imported = await post("/import", bytes, 201);
  assert.equal(imported.run.strict, true);
  assert.equal(imported.run.game, "sword");
  await send({ action: "game", game: "violet", strict: true });
  await set("teraType", "Fire");
});

test("style commands patch the run's shared style, validate each setting and undo", async (t) => {
  const { get, post, restart } = await fixture(t);
  const path = "/runs/red/commands";
  assert.equal((await get("/runs/red")).style, undefined);
  const color = await post(path, { action: "style", revision: 0, style: { accent: "#ff6a00" } });
  const layout = await post(path, {
    action: "style",
    revision: color.revision,
    style: { layout: "Rows", art: "Illustrations" },
  });
  // Different settings from separate commands both survive.
  assert.equal(layout.run.style.accent, "#ff6a00");
  assert.equal(layout.run.style.layout, "Rows");
  assert.equal(layout.run.style.design, "Classic");
  const r = layout.revision;
  for (const style of [{}, { accent: "red" }, { gap: 65 }, { unknown: 1 }, { fields: ["nope"] }, []])
    await post(path, { action: "style", revision: r, style }, 422);
  await restart();
  assert.equal((await get("/runs/red")).style.layout, "Rows");
  const undone = await post(path, { action: "reverse", ref: layout.id, revision: r });
  assert.equal(undone.run.style.layout, "Grid");
  assert.equal(undone.run.style.accent, "#ff6a00");
});

test("timeline appearance patches are discoverable, validated, and independent of the team and journal", async (t) => {
  const { client, get, post, restart } = await fixture(t);
  const { timeline, presets } = await client.catalog();
  assert.deepEqual(timeline.layouts, ["Trail", "List", "Cards"]);
  assert.deepEqual(timeline.densities, ["Compact", "Roomy"]);
  assert.deepEqual(timeline.widths, [1080, 1440, 1920]);
  assert.equal(timeline.defaults.timelineDensity, "Compact");
  assert.equal(timeline.defaults.timelineBase, timeline.palettes.Night.timelineBase);
  assert.equal(timeline.defaults.timelineLayout, presets[0].timelineLayout);
  const path = "/runs/red/commands";
  const team = await post(path, { action: "style", style: { css: ".name{color:navy}" }, revision: 0 });
  const before = await client.journal("red");
  const style = {
    ...timeline.palettes.Paper, timelineDensity: "Roomy", timelineLayout: "Cards",
    timelineWidth: 1920, timelineHeader: "Simple", timelineFont: "Book", timelineNotes: false,
    timelineCss: ".event{padding:6px}",
  };
  const patch = { action: "style", revision: team.revision, style };
  const updated = await post(path, patch, 200, "timeline");
  assert.deepEqual(updated.run.style, { ...team.run.style, ...style });
  await post(path, patch, 409);
  await restart();
  assert.equal((await post(path, patch, 200, "timeline")).status, "duplicate");
  const revision = updated.revision;
  for (const bad of [
    { timelineLayout: "Rows" }, { timelineFont: "constructor" }, { timelineDensity: 1 },
    { timelineWidth: "1080" }, { timelineWidth: 0 }, { timelineHeader: "custom" },
    { timelineBase: "#000;}" }, { timelineAccent: "red" }, { timelineLoss: null },
    { timelineCss: "a".repeat(timeline.maxCss + 1) },
    ...Object.keys(timeline.parts).map((key) => ({ [key]: "false" })),
  ]) await post(path, { action: "style", style: bad, revision }, 422);
  const undone = await post(path, { action: "reverse", ref: updated.id, revision });
  assert.deepEqual(undone.run.style, team.run.style);
  assert.deepEqual(await get("/runs/red/journal"), before);
});

test("guided runs work over HTTP for games beyond Red", async (t) => {
  const { client, post } = await fixture(t);
  const { gameStarters, starters } = await client.catalog();
  assert.deepEqual(gameStarters.emerald, ["Treecko", "Torchic", "Mudkip"]);
  assert.deepEqual(starters.red, gameStarters.red);
  const { run } = await client.create({ game: "yellow", guided: true, starter: "Pikachu" });
  assert.equal(run.members.length, 1);
  let guide = await client.guide(run.id);
  assert.equal(guide.nextBoss, "Brock");
  const rival = guide.steps.find((s) => s.step === "Blue · Indigo Plateau");
  assert.deepEqual(Object.keys(rival.variants).sort(), ["Flareon", "Jolteon", "Vaporeon"]);
  const foe = await client.analysis(run.id, { step: rival.step, starter: "Jolteon" });
  assert.ok(foe.opponents.some((m) => m.species === "Jolteon"));
  await post("/runs/" + run.id + "/analysis", { step: rival.step, starter: "Mew" }, 422);
  const caught = await client.command(run, {
    action: "log",
    entry: { kind: "catch", step: "Route 1", method: "Grass", species: "Pidgey", level: 2 },
  });
  await post("/runs/" + run.id + "/commands", {
    revision: caught.run.revision,
    action: "log",
    entry: { kind: "win", step: "Falkner", deaths: [] },
  }, 409);
  await client.command(caught.run, { action: "log", entry: { kind: "win", step: "Brock", deaths: [] } });
  guide = await client.guide(run.id);
  assert.deepEqual([guide.earned, guide.nextBoss], [["Boulder"], "Misty"]);
  assert.equal(guide.chapters[0].title, "Brock");
  const misty = guide.steps.find((s) => s.step === "Misty");
  assert(guide.forks[misty.fork].paths[misty.path].includes("Misty"));
  assert.equal(guide.steps.find((s) => s.step === "Route 22").optional, true);
  const { markdown, entries, events } = await client.journal(run.id);
  assert.deepEqual(events.map((e) => e.kind), ["catch", "catch", "win"]);
  assert.equal(events[1].species, "Pidgey");
  assert.equal(events[2].badge, "Boulder");
  assert.match(markdown, /^# .+\n\nYellow · 1 badge/);
  assert(entries.length > 1);
  await post("/runs", { customGame: { name: "Hack", gen: 3 }, guided: true }, 422);
});

test("the next game of a Generationlocke takes the living team along as Champs", async (t) => {
  const { client, post } = await fixture(t);
  let { run } = await client.create({
    title: "Johto", game: "heartgold", guided: true, starter: "Cyndaquil", trainer: { name: "Lyra", id: "00129", money: "500" },
  });
  const send = async (input) => {
    const result = await client.command(run, input);
    run = result.run;
    return result.id;
  };
  const starter = run.members[0].id;
  await send({ action: "package", name: "Generationlocke" });
  const kept = await send({ action: "log", entry: { kind: "catch", step: "Route 29", method: "Walk", species: "Pidgey", level: 2 } });
  const boxed = await send({ action: "add", species: "Mareep", destination: "0", details: { origin: "Emerald", notes: "Old friend" } });
  const fallen = await send({ action: "add", species: "Geodude" });
  await send({ action: "log", entry: { kind: "win", step: "Falkner", deaths: [fallen] } });
  await send({ action: "game", game: "heartgold", strict: true });
  const before = structuredClone(run);
  const { run: black } = await client.command(run, { action: "next", game: "black", starter: "Snivy" });
  assert.deepEqual(await client.get(run.id), before);
  assert.deepEqual([black.title, black.game, black.strict], ["Pokémon Black", "black", true]);
  assert.deepEqual(black.rules, before.rules);
  assert.deepEqual(black.trainer, { name: "Lyra" });
  const hall = black.boxes.find((b) => b.name === "Champs");
  assert.equal(hall.style.inheritFrom, "Champs");
  assert.deepEqual(black.members.map((m) => [m.species, m.slot, m.box]), [
    ["Snivy", 1, undefined], ["Cyndaquil", 0, hall.id], ["Pidgey", 0, hall.id],
  ]);
  assert.deepEqual(black.members.find((m) => m.id === kept).details, {
    origin: "HeartGold", met: "Route 29", metLevel: "2", method: "Walk",
  });
  assert.equal(black.members.find((m) => m.id === starter).details.met, "New Bark Town");
  assert.equal((await client.guide(black.id)).nextBoss, "Chili");
  assert.ok((await client.areas(black.id)).areas.filter((a) => a.name !== "Starter").every((a) => a.state === "open"));

  // A third game brings the first game's Champs too, and a list picks exactly who goes.
  const { run: third } = await client.command(black, { action: "next", game: "x", strict: false });
  assert.deepEqual(third.members.map((m) => [m.species, m.details.origin]), [
    ["Cyndaquil", "HeartGold"], ["Pidgey", "HeartGold"], ["Snivy", "Black"],
  ]);
  assert.equal(third.strict, undefined);
  const { run: hack } = await client.command(run, {
    action: "next", game: "firered", customGame: { name: "Hack", gen: 9 }, title: "Leg 2", members: [boxed],
  });
  assert.deepEqual(hack.members.map((m) => m.details), [{ origin: "Emerald", notes: "Old friend" }]);
  assert.deepEqual([hack.title, hack.strict], ["Leg 2", undefined]);
  // The fallen come only when asked, and from then on by default.
  const cause = "Rock Throw";
  await send({ action: "set", member: fallen, field: "cause", value: cause });
  const { run: memorial } = await client.command(run, { action: "next", game: "black", starter: "Snivy", members: [starter, fallen] });
  const lost = memorial.members.find((m) => m.id === fallen);
  assert.equal(memorial.boxes.find((b) => b.id === lost.box).name, "Dead");
  assert.deepEqual(lost.details, { origin: "HeartGold", extra: "Died at: Falkner, HeartGold" });
  assert.deepEqual(memorial.journal.find((e) => e.kind === "death"), { id: fallen, step: "Dead", kind: "death", deaths: [fallen], causes: { [fallen]: cause } });
  assert.equal((await client.guide(memorial.id)).nextBoss, "Chili");
  assert.equal((await client.runReport(run.id)).deaths, 1);
  assert.deepEqual((await client.runReport(memorial.id)).memorial, []);
  const { run: later } = await client.command(memorial, { action: "next", game: "x", strict: false });
  assert.deepEqual(later.members.map((m) => m.species), ["Cyndaquil", "Snivy", "Geodude"]);
  assert.deepEqual(later.members.at(-1).details, lost.details);
  assert.equal(later.journal[0].causes[fallen], cause);
  assert.equal((await client.runReport(later.id)).deaths, 0);
  const path = "/runs/" + run.id + "/commands";
  const { revision } = run;
  for (const input of [{}, { game: "black", members: ["nobody"] }, { game: "black", members: [boxed, boxed] }, { game: "black", members: "all" }, { game: "nope" }])
    await post(path, { revision, action: "next", ...input }, 422);
  await post(path, { revision, action: "next", game: "black", guided: true }, 400);
});

test("ROM hacks run over HTTP like any other game", async (t) => {
  const { client } = await fixture(t);
  const { games } = await client.catalog();
  assert.equal(games["radical-red"].hack.version, "4.1");
  assert.equal(games["radical-red"].hack.mode, "Normal");
  assert.equal(games["radical-red-hardcore"].hack.mode, "Hardcore");
  assert.equal(games["radical-red"].hack.support.encounters, "partial");
  for (const strict of [false, true]) {
    const { run } = await client.create({ game: "radical-red", strict });
    const roster = await client.roster(run.id);
    assert.deepEqual(roster.species.find((s) => s.name === "Chillet"), { name: "Chillet", types: ["Ice", "Dragon"] });
    assert.equal(roster.species.find((s) => s.name === "Azurill").number, 298);
  }
  const { run } = await client.create({ game: "radical-red-hardcore", starter: "Sprigatito", strict: true });
  const guide = await client.guide(run.id);
  assert.deepEqual([guide.nextBoss, guide.cap], ["Brock", 16]);
  const { rules, plan, opponents } = await client.analysis(run.id, { step: "Brock" });
  assert.equal(rules.engine, "radical-red");
  assert.equal(opponents.length, 6);
  assert.equal(plan.opponents.length, 6);
});

test("Odyssey serves versioned modes, the starter pair, local forms, encounter rates and stratum fights", async (t) => {
  const { client } = await fixture(t);
  const { games } = await client.catalog();
  for (const game of ["odyssey", "odyssey-hard", "odyssey-picnic"]) {
    const { hack } = games[game];
    assert.equal(hack.version, "4.1.1");
    assert.equal(hack.starterPair, true);
    assert.equal(hack.typeColors.Aether, "#328d94");
    assert.equal(hack.reference, "https://dexdb.io/odyssey/");
    const { run } = await client.create({ game, starter: "Plusle", strict: true });
    assert.deepEqual(run.members.map(m => m.species), ["Plusle", "Minun"]);
    const route = await client.guide(run.id);
    assert.equal(route.cap, game === "odyssey-picnic" ? null : 18);
    const area = "Fibernia Woods";
    assert.equal(route.steps.find(s => s.step === area).rates.Headbutt.Hoothoot, 20);
    const { maps, areas } = await client.areas(run.id);
    assert.equal(maps.length, 3);
    assert.equal(areas.find(a => a.name === area).map, "talrega");
    const { double, opponents, approximation } = await client.analysis(run.id, { step: "Karin" });
    assert.equal(double, true);
    assert.equal(opponents.length, game === "odyssey-hard" ? 5 : 4);
    assert.ok(approximation);
    const { species } = await client.roster(run.id);
    assert.equal(species.find(s => s.name === "Yggdreon").number, 298);
    assert.deepEqual(species.find(s => s.name === "Minun").forms[0].types, ["Electric", "Aether"]);
    const chart = await client.typeChart({ game });
    assert.equal(chart.factors[chart.types.indexOf("Poison")][chart.types.indexOf("Aether")], 2);
    const { run: caught, id } = await client.command(run, { action: "log",
      entry: { kind: "catch", step: area, species: "Hoothoot", method: "Headbutt", level: 5 } });
    assert.equal(caught.members.at(-1).species, "Hoothoot");
    assert.equal((await client.command(caught, { action: "reverse", ref: id })).run.members.length, 2);
  }
  await assert.rejects(client.create({ game: "odyssey", guided: true, starter: "Eevee" }), e => e.status === 422);
});

test("Renegade Platinum guide rates, slot stats, damage and type chart agree over HTTP", async (t) => {
  const { client } = await fixture(t);
  const game = "renegade-platinum";
  const { run } = await client.create({ game, starter: "Turtwig", strict: true });
  const guide = await client.guide(run.id);
  assert.deepEqual([guide.nextBoss, guide.cap], ["Roark", 16]);
  const route = guide.steps.find((s) => s.step === "Route 201");
  assert.equal(route.rates.Night.Hoothoot, 10);
  assert.deepEqual((await client.areas(run.id)).areas.find((a) => a.name === route.step).rates, route.rates);
  const chart = await client.typeChart({ game });
  assert.equal(chart.gen, 4);
  assert.equal(chart.factors[chart.types.indexOf("Dragon")][chart.types.indexOf("Fairy")], 0);
  assert.ok(!(await client.typeChart({ gen: 4 })).types.includes("Fairy"));
  await assert.rejects(client.typeChart({ game: "unknown" }), /Unknown game/);
  const { species } = await client.roster(run.id);
  assert.equal(species.find((s) => s.name === "Charizard").baseStats.spa, 110);
  assert.deepEqual(species.find((s) => s.name === "Haunter").evolutions, [{ species: "Gengar", method: "Level 36" }]);
  const { approximation, opponents } = await client.analysis(run.id, { step: "Roark" });
  assert.match(approximation, /Gen IV/);
  assert.equal(opponents.length, 6);
});

test("a v1 backup converts over HTTP and imports run by run", async (t) => {
  const { client, request } = await fixture(t);
  const state = { game: { name: "FireRed" }, pokemon: [{ species: "Pidgey", status: "Team", level: 4 }], nuzlockes: { currentId: "", saves: [{ id: "x", data: "{" }] } };
  const before = (await client.list()).length;
  const { runs, skipped } = await client.readV1(JSON.stringify(state));
  assert.deepEqual([runs.length, skipped.length, runs[0].game, runs[0].party], [1, 1, "FireRed", 1]);
  assert.deepEqual(await client.previewRun(runs[0].file), runs[0].preview);
  assert.equal(runs[0].preview.party[0].species, "Pidgey");
  await assert.rejects(client.previewRun(new Uint8Array(4)), (e) => e.status === 422);
  assert.equal((await client.list()).length, before);
  const { run } = await client.importRun(runs[0].file);
  assert.equal(run.members[0].species, "Pidgey");
  await assert.rejects(client.readV1("{}"), (e) => e instanceof NuzlockeError && e.status === 422);
  await assert.rejects(client.readV1("not json"), (e) => e.status === 422);
});

test("Odyssey reviews all three modes over HTTP without overwriting starters or progress", async t => {
  const { client } = await fixture(t);
  const bytes = odysseyFixture();
  const { games } = await client.catalog();
  await assert.rejects(client.readGameSave(bytes), e => e.status === 422 && /Choose/.test(e.message));
  for (const game of ["odyssey", "odyssey-hard", "odyssey-picnic"]) {
    assert.equal(games[game].hack.support.save, "partial");
    assert.equal(games[game].hack.saveInfo.boxes, 14);
    assert.equal(games[game].hack.liveInfo, undefined);
    const found = await client.readGameSave(bytes, { game });
    assert.deepEqual([found.game, found.party, found.boxed, found.preview.badgesRead], [game, 3, 3, false]);
    assert.deepEqual(found.boxes.map(box => box.number), [2, 4, 14]);
    const { run } = await client.importRun(found.file);
    assert.deepEqual(run.journal.slice(0, 2).map(e => e.species), ["Plusle", "Minun"]);
    assert.equal(run.journal[1].method, "Gift");
    const { species } = await client.roster(run.id);
    assert.deepEqual(species.find(m => m.name === "Probopass").abilities, ["Sturdy", "Levitate"]);
    assert.equal(run.members.at(-1).details.ability, "Levitate");
    assert.equal((await client.readSaveUpdate(run.id, bytes)).command, undefined);
    assert.equal((await client.readTrackedSave(run.id, bytes)).hasChanges, false);
    const next = odysseyFixture({ level: 9, hp: 0, reverse: true });
    const review = await client.readTrackedSave(run.id, next);
    assert.deepEqual(review.candidates.map(c => c.reason), ["Saved at 0 HP"]);
    assert.equal(review.candidates[0].confirmed, false);
    const update = await client.readSaveUpdate(run.id, next);
    assert.deepEqual(update.warnings, review.warnings);
    assert.equal((await client.get(run.id)).members[2].level, 8);
    const result = await client.command(run, update.command, "next-" + game);
    assert.equal(result.run.members.find(m => m.species === "Yggdreon").level, 9);
    assert.deepEqual(result.run.journal, run.journal);
    assert.equal((await client.command(run, update.command, "next-" + game)).id, result.id);
    await assert.rejects(client.command(run, update.command), e => e.status === 409);
    assert.equal((await client.readSaveUpdate(run.id, next)).command, undefined);
    const other = game === "odyssey" ? "odyssey-hard" : "odyssey";
    await assert.rejects(client.readSaveUpdate(run.id, bytes, { game: other }), e => e.status === 422);
    await assert.rejects(client.readTrackedSave(run.id, odysseyFixture({ id: 275 })), e => e.status === 422);
  }
});

test("Radical Red 4.1 previews over HTTP, preserves its mode and guards updates and tracking", async t => {
  const { client } = await fixture(t);
  const bytes = redFixture();
  await assert.rejects(client.readGameSave(bytes, { fileName: "Radical Red.sav" }), e => e.status === 422 && /Choose/.test(e.message));
  const catalog = await client.catalog();
  for (const game of ["radical-red", "radical-red-hardcore"]) {
    assert.equal(catalog.games[game].hack.support.save, "partial");
    const found = await client.readGameSave(bytes, { game });
    assert.deepEqual([found.game, found.party, found.boxed], [game, 2, 5]);
    assert.equal(found.boxes.at(-1).number, 25);
    assert.equal(found.preview.badgesRead, false);
    assert.deepEqual(found.preview.checkpoints, []);
    assert.equal(catalog.games[game].hack.saveInfo.boxes, 25);
    assert.deepEqual(catalog.games[game].hack.liveInfo, {
      emulator: "mGBA", testedVersion: "0.10.5", adapter: "radical-red-4.1", language: "English", verified: "synthetic",
      tracking: "review", party: true, boxes: false, badges: false,
    });
    const { run: strict } = await client.create({ game, strict: true, guided: true });
    const changed = await client.readLive(strict.id, { frame: {
      party: [{ key: "c", name: "FROST", species: "Chillet", level: 12, moves: ["Thunderbolt", "Smite"] }],
    } });
    assert.deepEqual(changed.excluded, [{ name: "FROST", member: changed.command.added[0].id, fields: { move2: "Smite" } }]);
    assert.equal(changed.boxesRead, false);
    assert.match(changed.warnings.join(" "), /Strict mode/);
    assert.deepEqual(changed.command.added[0].details, { move1: "Thunderbolt" });
    const filtered = await client.readSaveUpdate(strict.id, bytes);
    assert.equal(filtered.excluded.find(row => row.name === "FROST").fields.move4, "Smite");
    assert.deepEqual((await client.get(strict.id)).members, strict.members);
    assert.match(found.notes.join(" "), /20–22/);
    const { run } = await client.importRun(found.file);
    assert.equal(run.game, game);
    assert.equal(run.members[0].species, "Chillet");
    assert.equal(run.members.at(-1).details.form, "Alolan");
    assert.equal((await client.readSaveUpdate(run.id, bytes)).command, undefined);
    const repeat = await client.readTrackedSave(run.id, bytes);
    assert.equal(repeat.hasChanges, false);
    const next = redFixture({ level: 13, hp: 0 });
    const update = await client.readSaveUpdate(run.id, next);
    const observation = await client.readTrackedSave(run.id, next);
    assert.deepEqual(update.warnings, observation.warnings);
    assert.equal(observation.candidates[0].reason, "Saved at 0 HP");
    assert.equal(observation.candidates[0].confirmed, false);
    assert.equal((await client.get(run.id)).members[0].level, 12);
    const result = await client.command(run, update.command, "level-" + game);
    assert.equal(result.run.members[0].level, 13);
    assert.equal((await client.command(run, update.command, "level-" + game)).id, result.id);
    await assert.rejects(client.command(run, update.command), e => e.status === 409);
    assert.equal((await client.readSaveUpdate(run.id, next)).command, undefined);
    const bad = redFixture();
    bad[sectorAt(13)] ^= 1;
    const backup = await client.readGameSave(bad, { game });
    assert.equal(backup.boxed, 4);
    await assert.rejects(client.readTrackedSave(run.id, bad), e => e.status === 422);
    await assert.rejects(client.readSaveUpdate(run.id, bad), e => e.status === 422);
    await assert.rejects(client.readTrackedSave(run.id, redFixture({ trainer: 42 })), e => e.status === 409);
    const other = game === "radical-red" ? "radical-red-hardcore" : "radical-red";
    await assert.rejects(client.readSaveUpdate(run.id, bytes, { game: other }), e => e.status === 422);
  }
});

test("Renegade Platinum imports, save comparisons and tracking agree on the selected edition", async (t) => {
  const { client } = await fixture(t);
  const bytes = platinumFixture();
  const stock = await client.readGameSave(bytes, { fileName: "Renegade Platinum.sav" });
  assert.equal(stock.game, "platinum");
  assert.match(stock.notes[0], /Choose the edition/);
  for (const game of ["renegade-platinum", "renegade-platinum-classic"]) {
    const found = await client.readGameSave(bytes, { game });
    assert.deepEqual([found.game, found.party, found.boxed], [game, 4, 2]);
    const { run } = await client.importRun(found.file);
    assert.equal(run.game, game);
    assert.equal((await client.readSaveUpdate(run.id, bytes)).command, undefined);
    assert.equal((await client.readTrackedSave(run.id, bytes)).hasChanges, false);
    const gym = platinumFixture(47);
    const update = await client.readSaveUpdate(run.id, gym);
    const tracked = await client.readTrackedSave(run.id, gym);
    assert.equal(update.command.teams[0].team.length, 4);
    assert.deepEqual(tracked.command.teams, update.command.teams);
    await assert.rejects(client.readSaveUpdate(run.id, gym, { game: "platinum" }), (e) => e.status === 422);
    await assert.rejects(client.readGameSave(unovaSave(), { game }), (e) => e.status === 422);
    await assert.rejects(client.readTrackedSave(run.id, unovaSave()), (e) => e.status === 422);
  }
});

test("a save from the games converts over HTTP and imports", async (t) => {
  const { client } = await fixture(t);
  const bytes = gunzipSync(readFileSync(new URL("./game-saves/ruby.sav.gz", import.meta.url)));
  const found = await client.readGameSave(bytes, { game: "sapphire", boxes: { 1: "Dead" } });
  assert.deepEqual([found.game, found.party, found.boxed, found.trainer.name, found.boxes.length], ["sapphire", 6, 27, "Noky", 2]);
  assert.deepEqual(await client.previewRun(found.file), found.preview);
  assert.equal(found.preview.checkpoints.filter((c) => c.earned).length, 8);
  assert.deepEqual(found.preview.party.map((m) => m.name), ["Arald", "GeorgeR", "LilBertha", "Valt", "Fenra", "LoraLongT"]);
  const skipped = await client.readGameSave(bytes, { game: "sapphire", boxes: { 1: "skip" } });
  assert.equal(skipped.preview.boxed, 3);
  assert.deepEqual(skipped.boxes, found.boxes);
  for (const box of found.boxes) {
    assert.equal(box.members.length, box.count);
    assert.deepEqual(box.names, box.members.slice(0, 3).map((m) => m.species));
  }
  const { run } = await client.importRun(found.file);
  assert.equal(run.members.filter((m) => m.box === run.boxes.find((b) => b.name === "Dead").id).length, found.boxes[0].count);
  const asList = ({ species, name, level }) => [species, name, level];
  assert.deepEqual(found.boxes[0].members.map(asList), run.members.filter((m) => m.box === run.boxes.find((b) => b.name === "Dead").id).map(asList));
  const { entries, events } = await client.journal(run.id);
  assert.equal(entries.filter((e) => e.note === "Badge from your game save").length, 8);
  assert.equal(events.filter((e) => e.badge).length, 8);
  assert.ok(events.every((e) => e.note !== "Badge from your game save"));
  assert.equal((await client.readGameSave(bytes, { fileName: "ruby.sav" })).game, "ruby");
  const yellow = gunzipSync(readFileSync(new URL("./game-saves/yellow.sav.gz", import.meta.url)));
  const gameBoy = await client.importRun((await client.readGameSave(yellow)).file);
  const pikachu = gameBoy.run.members[0].details;
  assert.deepEqual([pikachu["HP IV"], pikachu["HP EV"], pikachu["HP Stat"]], ["0", "475", "24"]);
  for (const bad of [{ game: "nope" }, { game: "red" }, { boxes: { 0: "Dead" } }, { boxes: { 1: "Attic" } }, { boxes: [null] }, { other: 1 }])
    await assert.rejects(client.readGameSave(bytes, bad), (e) => e instanceof NuzlockeError && e.status >= 400 && e.status < 500, JSON.stringify(bad));
  await assert.rejects(client.readGameSave(new Uint8Array(9)), (e) => e.status === 422);
});

test("game saves attach the Gym party to a new or existing win through the same API", async (t) => {
  const { client } = await fixture(t);
  const options = { boxes: Object.fromEntries(Array.from({ length: 24 }, (_, i) => [i + 1, "skip"])) };
  const inside = unovaSave();
  const preview = await client.readGameSave(inside, options);
  assert.ok(preview.notes.some((note) => note.includes("Brycen")));
  const fresh = await client.importRun(preview.file);
  const wins = async (id) => (await client.journal(id)).events.filter((e) => e.team);
  assert.deepEqual((await wins(fresh.run.id)).map((e) => e.step), ["Brycen"]);
  for (const existing of [false, true]) {
    const before = unovaSave(existing ? { map: 113 } : { badges: 0x3f });
    const { run } = await client.importRun((await client.readGameSave(before, options)).file);
    const { command } = await client.readSaveUpdate(run.id, inside, options);
    const [{ team }] = existing ? command.teams : command.entries;
    assert.deepEqual(team.map((m) => m.member), run.members.map((m) => m.id));
    const invalid = structuredClone(command);
    (invalid.teams ?? invalid.entries)[0].team[0].member = crypto.randomUUID();
    await assert.rejects(client.command(run, invalid), (e) => e.status === 409);
    const key = crypto.randomUUID();
    const updated = await client.command(run, command, key);
    assert.equal((await client.command(run, command, key)).id, updated.id);
    await assert.rejects(client.command(run, command), (e) => e.status === 409);
    const [event] = await wins(run.id);
    assert.equal(event.step, "Brycen");
    assert.deepEqual(event.team, team);
    assert.deepEqual(decodeSave(await client.exportRun(run.id)).journal.find((e) => e.step === "Brycen").team, team);
    assert.equal((await client.readSaveUpdate(run.id, inside, options)).command, undefined);
    const undo = await client.command(updated.run, { action: "reverse", ref: updated.id });
    assert.deepEqual(undo.run.journal, run.journal);
    const tracked = await client.readTrackedSave(run.id, inside, options);
    assert.deepEqual(tracked.battles, existing ? [] : ["Brycen"]);
    const applied = await client.command(undo.run, tracked.command);
    assert.deepEqual((await wins(run.id))[0].team, team);
    assert.equal((await client.readTrackedSave(run.id, inside, options)).hasChanges, false);
    await assert.rejects(client.command(applied.run, tracked.command), (e) => e.status === 409);
  }
});

test("a newer save updates a run over HTTP as one command", async (t) => {
  const { client } = await fixture(t);
  const bytes = gunzipSync(readFileSync(new URL("./game-saves/ruby.sav.gz", import.meta.url)));
  let { run } = await client.importRun((await client.readGameSave(bytes)).file);
  assert.equal((await client.readSaveUpdate(run.id, bytes)).command, undefined);
  const [first, second] = run.members;
  ({ run } = await client.command(run, { action: "set", member: first.id, field: "level", value: 9 }));
  ({ run } = await client.command(run, { action: "remove", member: second.id }));
  const { changed, added, missing, command } = await client.readSaveUpdate(run.id, bytes);
  assert.deepEqual([changed[0].changes, added, missing], [["Lv. 9 → 60"], [second.name], []]);
  ({ run } = await client.command(run, command));
  ({ run } = await client.command(run, { action: "set", member: first.id, field: "move1", value: "Splash" }));
  const moves = await client.readSaveUpdate(run.id, bytes);
  assert.deepEqual(moves.changed[0].moves, { learned: ["Recover"], forgotten: ["Splash"] });
  ({ run } = await client.command(run, moves.command));
  assert.equal(run.members.find((m) => m.id === first.id).level, 60);
  assert.equal(run.members.filter((m) => m.slot).length, 6);
  assert.equal(run.members.find((m) => m.name === second.name).slot, second.slot);
  // A plain batch works too, and anything unknown is refused.
  ({ run } = await client.command(run, { action: "update", members: [{ id: first.id, values: { level: 61, notes: "Hi" } }] }));
  assert.deepEqual([run.members[0].level, run.members[0].details.notes], [61, "Hi"]);
  for (const bad of [{}, { members: [{ id: crypto.randomUUID(), values: { level: 2 } }] }, { members: [{ id: first.id }] }, { members: 3 }, { members: [{ id: first.id, values: { level: 2 }, base: "" }] }, { trainer: [{ key: "x", value: "1" }] }])
    await assert.rejects(client.command(run, { action: "update", ...bad }), (e) => e.status >= 400 && e.status < 500, JSON.stringify(bad));
  const other = await client.create({ title: "Other", game: "red" });
  await assert.rejects(client.readSaveUpdate(other.run.id, bytes), (e) => e.status === 422);
});

test("checkpoints correct badges and add goals over HTTP", async (t) => {
  const { client } = await fixture(t);
  let { run } = await client.create({ title: "Goals", game: "firered" });
  assert.equal((await client.checkpoints(run.id)).checkpoints.length, 8);
  ({ run } = await client.command(run, { action: "trainer", key: "checkpoints", value: "[x] Boulder Badge\nNo items | legend-ribbon" }));
  const { checkpoints } = await client.checkpoints(run.id);
  assert.deepEqual(checkpoints[0], { name: "Boulder Badge", step: "Brock", badge: "Boulder", earned: true, custom: false, corrected: true });
  assert.deepEqual(checkpoints[8], { name: "No items", earned: false, icon: "legend-ribbon", custom: true, corrected: false });
  // Naming every badge puts the run's own among them.
  const lines = checkpoints.slice(0, 8).map((c) => "[-] " + c.name);
  ({ run } = await client.command(run, { action: "trainer", key: "checkpoints", value: ["[x] Boulder Badge", "[ ] No items", ...lines.slice(1)].join("\n") }));
  const moved = (await client.checkpoints(run.id)).checkpoints;
  assert.deepEqual([moved[1].name, moved[0].corrected, moved[2].corrected, moved.length], ["No items", true, false, 9]);
  const guide = await client.guide(run.id);
  assert.deepEqual([guide.earned, guide.nextBoss], [["Boulder"], "Brock"]);
});

test("a run's own types and moves are read and set over HTTP", async (t) => {
  const { client } = await fixture(t);
  let { run } = await client.create({ title: "Types", game: "firered" });
  ({ run } = await client.command(run, { action: "trainer", key: "types", value: "Cosmic #8b6fd1" }));
  ({ run } = await client.command(run, { action: "trainer", key: "moveTypes", value: "Star Fall | Cosmic" }));
  assert.deepEqual(await client.customTypes(run.id), { revision: run.revision, types: [{ name: "Cosmic", color: "#8b6fd1" }], moves: [{ name: "Star Fall", type: "Cosmic" }] });
});

test("checkpoint images are set over HTTP, and anything else is refused", async (t) => {
  const { client } = await fixture(t);
  let { run } = await client.create({ title: "Art", game: "red" });
  const png = "data:image/png;base64," + readFileSync(new URL("../src/img/checkpoints/boulder-badge.png", import.meta.url), "base64");
  ({ run } = await client.command(run, { action: "trainer", key: "pictures", value: "gary | " + png }));
  ({ run } = await client.command(run, { action: "trainer", key: "checkpoints", value: "[ ] Beat Gary | own/gary" }));
  assert.equal((await client.checkpoints(run.id)).checkpoints.at(-1).icon, "own/gary");
  assert.equal(run.trainer.pictures, "gary | " + png);
  await assert.rejects(client.command(run, { action: "trainer", key: "pictures", value: "gary | https://example.com/a.png" }), (e) => e.status === 422);
});

test("the type chart is read for any generation over HTTP", async (t) => {
  const { client } = await fixture(t);
  const { gen, types, factors } = await client.typeChart({ gen: 1 });
  const hit = (a, b) => factors[types.indexOf(a)][types.indexOf(b)];
  assert.deepEqual([gen, types.length, hit("Ghost", "Psychic"), hit("Water", "Fire"), hit("Normal", "Rock")], [1, 15, 0, 2, 0.5]);
  const later = await client.typeChart();
  assert.deepEqual([later.gen, later.types.length, later.types.includes("Fairy")], [9, 18, true]);
  assert.equal((await client.typeChart({ gen: 3 })).types.length, 17);
  await assert.rejects(client.typeChart({ gen: 12 }), (e) => e.status === 422);
});

test("randomize previews a valid create request without writing or rerolling on a retry", async (t) => {
  const { client, post } = await fixture(t);
  const before = await client.list();
  const { randomizer } = await client.catalog();
  assert.deepEqual(randomizer.core, ["first", "faint"]);
  assert.ok(randomizer.defaults.games.includes("red"));
  assert.ok(!randomizer.defaults.games.includes("radical-red"));
  assert.ok(randomizer.unavailable.shiny.includes("red"));
  const { setup: result, roll } = await client.randomize();
  assert.ok(randomizer.defaults.games.includes(result.game));
  assert.equal(result.rules.enabled.length + result.rules.notes.split("\n").filter(Boolean).length, 5);
  const otherGame = await client.randomize({ previous: roll, reroll: "game" });
  assert.notEqual(otherGame.setup.game, result.game);
  assert.deepEqual(otherGame.setup.rules, result.rules);
  const otherRules = await client.randomize({ previous: roll, reroll: "rules" });
  assert.equal(otherRules.setup.game, result.game);
  assert.notDeepEqual(otherRules.setup.rules, result.rules);
  const { setup: preview } = await client.randomize({
    games: ["red", "emerald"], count: 3, always: ["shiny", "caps", "uniqueTypes"], never: ["items"],
  });
  assert.deepEqual(preview, {
    game: "emerald", guided: true,
    rules: { enabled: ["first", "faint", "shiny", "caps"], notes: randomizer.extras.uniqueTypes },
  });
  await post("/randomize", { game: "red" }, 400);
  for (const bad of [
    { games: [] }, { games: ["yellow", "yellow"] }, { games: ["unknown"] }, { games: "red" },
    { games: ["red"], always: ["shiny"] }, { count: -1 }, { count: 1.5 }, { count: "3" },
    { count: 25 }, { count: 24, never: ["dupes"] }, { count: 0, always: ["dupes"] },
    { always: ["dupes"], never: ["dupes"] }, { never: ["caps", "caps"] }, { always: null },
    { never: ["faint"] }, { always: ["dupeChamps"] }, { always: ["toString"] },
    { reroll: "game" }, { reroll: "trainer" }, { previous: { game: "red", extras: ["shiny", "caps", "set"] } },
    { previous: roll, count: 1 }, { previous: roll, never: [roll.extras[0]] },
  ]) await post("/randomize", bad, 422);
  assert.deepEqual(await client.list(), before);
  const key = crypto.randomUUID();
  const { run } = await client.create(preview, key);
  assert.deepEqual(run.rules, preview.rules);
  assert.equal(run.members.length, 0);
  assert.equal((await client.create(preview, key)).status, "duplicate");
  assert.equal((await client.list()).length, before.length + 1);
  assert.deepEqual(decodeSave(await client.exportRun(run.id)).rules, preview.rules);
  const edit = { action: "rules", rules: { ...preview.rules, notes: "" } };
  await client.command(run, edit);
  await assert.rejects(client.command(run, edit), (error) => error.status === 409);
});

test("randomize accepts inclusive ranges, validates previous counts and keeps fixed-count clients working", async (t) => {
  const { client, post } = await fixture(t);
  const { randomizer } = await client.catalog();
  assert.deepEqual(randomizer.range, { min: 2, max: 5 });
  assert.equal(randomizer.defaults.count, 3);
  assert.ok(randomizer.groups["Boss fights"].includes("callTheShot"));
  const options = { games: ["emerald"], min: 1, max: 4, always: ["oneBall"], never: ["set"] };
  const { roll, setup } = await client.randomize(options);
  assert.ok(roll.extras.length >= 1 && roll.extras.length <= 4);
  assert.ok(!roll.extras.includes("set"));
  assert.ok(setup.rules.notes.includes(randomizer.extras.oneBall));
  const next = await client.randomize({ ...options, previous: roll, reroll: "rules" });
  assert.notDeepEqual(next.roll.extras, roll.extras);
  const exact = { games: ["emerald"], always: ["shopping", "oneBall"] };
  assert.deepEqual(await client.randomize({ ...exact, count: 2 }), await client.randomize({ ...exact, min: 2, max: 2 }));
  for (const bad of [
    { min: 1 }, { max: 2 }, { min: 3, max: 2 }, { min: -1, max: 1 }, { min: 0, max: 25 },
    { min: "1", max: 2 }, { min: null, max: 2 }, { min: 1, max: 2.5 }, { count: 3, min: 1, max: 4 },
    { ...options, min: 0 }, { ...options, max: 24 }, { min: 0, max: 0, previous: roll },
    { min: 5, max: 6, previous: roll }, { games: ["red"], min: 23, max: 24 },
  ]) await post("/randomize", bad, 422);
});

test("rules can be reworded and reset over HTTP", async (t) => {
  const { client } = await fixture(t);
  let { run } = await client.create({ title: "Rules" });
  const { classicRules } = await client.catalog();
  ({ run } = await client.command(run, { action: "rules", rules: { ...classicRules, notes: "No gifts", wording: { faint: "Released on fainting" } } }));
  assert.equal((await client.get(run.id)).rules.wording.faint, "Released on fainting");
  await assert.rejects(client.command(run, { action: "rules", rules: { ...classicRules, wording: { nope: "x" } } }));
  ({ run } = await client.command(run, { action: "rules", rules: classicRules }));
  assert.deepEqual(run.rules, classicRules);
});

test("a run goes to v1's format and back over HTTP", async (t) => {
  const { client } = await fixture(t);
  let { run } = await client.create({ title: "Back", game: "crystal", trainer: { name: "Kris" } });
  ({ run } = await client.command(run, { action: "add", species: "Totodile", level: 9, name: "Snap" }));
  const { text, notes } = await client.writeV1(run.id);
  assert(Array.isArray(notes) && notes.length);
  const { runs, skipped } = await client.readV1(text);
  assert.deepEqual([skipped, runs.length, runs[0].game], [[], 1, "Crystal"]);
  const back = (await client.importRun(runs[0].file)).run;
  assert.deepEqual([back.title, back.game, back.trainer.name, back.members[0].name], ["Back", "crystal", "Kris", "Snap"]);
});

test("Showdown teams read and write over HTTP", async (t) => {
  const { client } = await fixture(t);
  let { run } = await client.create({ title: "Paste", game: "emerald" });
  const { pokemon, skipped } = await client.readTeam(run.id, "Mud (Marshtomp) @ Oran Berry\nLevel: 18\n- Mud Shot\n\nNobody");
  assert.equal(skipped.length, 1);
  const [{ notes, ...set }] = pokemon;
  ({ run } = await client.command(run, { action: "add", ...set }));
  assert.equal(run.members.at(-1).details.item, "Oran Berry");
  assert.match(await client.writeTeam(run.id), /Mud \(Marshtomp\) @ Oran Berry\nLevel: 18\n- Mud Shot/);
  await assert.rejects(client.readTeam(run.id, 4), (e) => e.status === 422);
});

test("search and CSV read over HTTP", async (t) => {
  const { client } = await fixture(t);
  const { run } = await client.create({ title: "Find", game: "emerald" });
  await client.command(run, { action: "add", species: "Mudkip", level: 5 });
  const found = await client.search(run.id, "type:water level<10");
  assert.equal(found.total, run.members.length + 1);
  assert.equal(found.members.length, 1);
  assert.equal((await client.search(run.id, "")).members.length, found.total);
  await assert.rejects(client.search(run.id, "typ:water"), (e) => e.status === 422 && /Try type/.test(e.message));
  assert.match(await client.csv(run.id), /\r\n[^,]+,Mudkip,Mudkip,5,Water/);
});

test("team types read over HTTP without changing the run", async (t) => {
  const { client } = await fixture(t);
  const before = await client.get("red");
  const { rows, members } = await client.types("red");
  assert.equal(rows.length, 15);
  assert.equal(members.length, before.members.filter((m) => m.slot).length);
  const [one] = before.members;
  assert.deepEqual((await client.types("red", { party: [one.id], abilities: false })).members.map((m) => m.id), [one.id]);
  await assert.rejects(client.types("red", { party: ["nope"] }), (e) => e.status === 404);
  assert.equal((await client.get("red")).revision, before.revision);
});

test("run stats read over HTTP and follow the level cap", async (t) => {
  const { client } = await fixture(t);
  let run = await client.get("red");
  ({ run } = await client.command(run, { action: "trainer", key: "levelCap", value: "8" }));
  ({ run } = await client.command(run, { action: "trainer", key: "stats", value: "Wipes: 2" }));
  const stats = await client.stats("red");
  assert.equal(stats.cap, 8);
  assert(stats.over.every((m) => m.level > 8) && stats.over.length > 0);
  assert.deepEqual(stats.custom, [{ label: "Wipes", value: "2" }]);
  for (const value of ["0", "256", "ten", "1.5"])
    await assert.rejects(client.command(run, { action: "trainer", key: "levelCap", value }), (e) => e.status === 422, value);
});

test("encounter areas read over HTTP", async (t) => {
  const { client } = await fixture(t);
  const { areas, total, caught, missed, open } = await client.areas("red");
  assert.equal(total, caught + missed + open);
  assert.equal(areas[0].name, "Route 1");
  const { maps } = await client.areas("red");
  assert.deepEqual(maps.map((m) => m.id), ["kanto"]);
  assert.equal(areas[0].map, "kanto");
  assert(maps[0].places.some((p) => p.name === "Route 1" && p.line));
  assert((await client.areas("red", { gifts: false })).total < total);
  await assert.rejects(client.areas("red", { gifts: "maybe" }), (e) => e.status === 422);
});

test("the shared image accepts a bounded photo and retries the same preset once", async (t) => {
  const { get, post } = await fixture(t);
  const path = "/runs/red/commands";
  const league = (await get("/catalog")).presets.find((p) => p.design === "League");
  const png = readFileSync(new URL("../src/img/checkpoints/boulder-badge.png", import.meta.url));
  const photo = "data:image/png;base64," + png.toString("base64");
  const input = { action: "style", revision: 0, style: { ...league, photo } };
  const key = crypto.randomUUID();
  const saved = await post(path, input, 200, key);
  assert.deepEqual(saved.run.style, input.style);
  assert.equal((await post(path, input, 200, key)).revision, saved.revision);
  await post(path, input, 409);
  const large = Buffer.from(png);
  large.writeUInt32BE(641, 16);
  for (const bad of [42, "https://example.org/photo.png", "data:image/png;base64," + large.toString("base64")])
    await post(path, { ...input, revision: saved.revision, style: { photo: bad } }, 422);
  const removed = await post(path, { ...input, revision: saved.revision, style: { photo: "" } });
  assert.equal(removed.run.style.photo, "");
});

for (const css of [
  ".sprite{content:var(--bw-sprite,normal);transform:scale(var(--bw-scale,1))}",
  ".sprite{content:var(--emerald-sprite,normal)}",
]) test("sprite themes sync without embedding artwork in the run: " + css, async (t) => {
  const { get, post } = await fixture(t);
  const style = { art: "Sprites", css };
  const saved = await post("/runs/red/commands", { action: "style", revision: 0, style });
  assert.equal(saved.run.style.css, style.css);
  const current = await get("/runs/red");
  assert.equal(current.style.css, style.css);
});

test("large shared CSS survives a restart, stays out of portable saves and rejects overflow", async (t) => {
  const { request, post, get, restart } = await fixture(t);
  const path = "/runs/red";
  const portable = async () => new Uint8Array(await (await request(path + "/export")).arrayBuffer());
  const before = await portable();
  const css = "/*" + "x".repeat(255_996) + "*/";
  const input = { revision: 0, action: "style", style: { css } };
  const saved = await post(path + "/commands", input);
  await restart();
  await post(path + "/commands", { ...input, revision: saved.revision, style: { css: css + " " } }, 422);
  assert.equal((await get(path)).style.css, css);
  assert.deepEqual(await portable(), before);
});

test("a skipped encounter stays open until a catch or miss completes it", async (t) => {
  const { client, post } = await fixture(t);
  const { run } = await client.create({ game: "black", guided: true, starter: "Oshawott" });
  const step = "Nacrene City";
  const path = "/runs/" + run.id + "/commands";
  const skip = { action: "log", entry: { kind: "skip", step }, revision: run.revision };
  await post(path, { ...skip, entry: { kind: "skip", step: "Starter" } }, 422);
  const key = crypto.randomUUID();
  const result = await post(path, skip, 200, key);
  assert.equal((await post(path, skip, 200, key)).id, result.id);
  await post(path, skip, 409);
  const guide = await client.guide(run.id);
  assert.equal(guide.next, "N · Nacrene City");
  assert.equal(guide.steps.find((s) => s.step === step).skipped, true);
  const area = async () => (await client.areas(run.id)).areas.find((a) => a.name === step).state;
  assert.equal(await area(), "open");
  const missed = await client.command(result.run, { action: "log", entry: { kind: "miss", step } });
  assert.equal(await area(), "missed");
  assert.equal((await client.guide(run.id)).steps.find((s) => s.step === step).skipped, false);
  await post(path, { ...skip, revision: missed.run.revision }, 409);
});

test("Black and White have independent Pinwheel map markers and guide steps", async (t) => {
  const { client, post } = await fixture(t);
  const outside = "Pinwheel Forest (Outside)", inside = "Pinwheel Forest (Inside)";
  for (const game of ["black", "white"]) {
    const { run } = await client.create({ game, guided: true, starter: "Oshawott" });
    const path = "/runs/" + run.id + "/commands";
    const log = (step, species) => ({ action: "log", entry: { kind: "catch", step, species, method: "Walk", level: 14 } });
    await post(path, { ...log(inside, "Tympole"), revision: run.revision }, 422);
    const first = await client.command(run, log(outside, "Tympole"));
    assert.equal((await client.guide(run.id)).next, "Lenora");
    const second = await client.command(first.run, log(inside, "Sewaddle"));
    const result = await client.areas(run.id);
    assert.deepEqual(result.areas.filter(a => a.name.startsWith("Pinwheel")).map(a => [a.name, a.state, a.map]),
      [[outside, "caught", "unova"], [inside, "caught", "unova"]]);
    assert.deepEqual((await client.guide(run.id)).steps.filter(s => s.step.startsWith("Pinwheel") && s.complete).map(s => s.step), [outside, inside]);
    await post(path, { ...log(outside, "Timburr"), revision: second.run.revision }, 409);
  }
});

test("journal events filter routine battles and skips without changing entries or the copied log", async (t) => {
  const { client } = await fixture(t);
  let { run } = await client.create({ game: "black", guided: true, starter: "Oshawott" });
  for (const entry of [
    { kind: "skip", step: "Route 1" },
    { kind: "win", step: "Cheren · Route 3", deaths: [] },
    { kind: "win", step: "Lenora", deaths: [] },
  ]) ({ run } = await client.command(run, { action: "log", entry }));
  const { entries, events, markdown } = await client.journal(run.id);
  assert.equal(entries.length, 4);
  assert.match(markdown, /Skipped/);
  assert.match(markdown, /Cheren/);
  assert.deepEqual(events.map((e) => e.step), ["Starter", "Lenora"]);
});

test("strict catches store the roster's fixed gender once, with the original catch", async (t) => {
  const { client } = await fixture(t);
  const { run } = await client.create({ game: "black", guided: true, starter: "Oshawott", strict: true });
  const { schema } = await client.roster(run.id);
  assert.equal(schema.fixedGenders.Vullaby, "Female");
  assert.equal(schema.fixedGenders.Rufflet, "Male");
  assert.equal(schema.fixedGenders.Magnemite, "Genderless");
  assert.ok(!Object.hasOwn(schema.fixedGenders, "Oshawott"));
  const input = {
    action: "log", details: { nature: "Jolly" },
    entry: { kind: "catch", step: "Route 10", method: "Dark Grass", species: "Vullaby", level: 39 },
  };
  const key = crypto.randomUUID();
  const caught = await client.command(run, input, key);
  assert.deepEqual(caught.run.members.at(-1).details, { nature: "Jolly", gender: "Female" });
  assert.equal((await client.command(run, input, key)).id, caught.id);
  await assert.rejects(client.command(run, { action: "add", species: "Rufflet" }), { status: 409 });
  const { run: undone } = await client.command(caught.run, { action: "reverse", ref: caught.id });
  assert.deepEqual(undone.members, run.members);
  assert.deepEqual(undone.journal, run.journal);
  let current = undone;
  for (const [species, value] of [["Rufflet", "Male"], ["Magnemite", "Genderless"], ["Pikachu", undefined]]) {
    ({ run: current } = await client.command(current, { action: "add", species }));
    assert.equal(current.members.at(-1).details?.gender, value);
  }
  for (const [game, strict] of [["red", true], ["black", false]]) {
    const { run: other } = await client.create({ game, guided: true, strict });
    const { run: added } = await client.command(other, { action: "add", species: "Magnemite" });
    assert.equal(added.members[0].details?.gender, undefined);
  }
});

test("strict species corrections and evolutions set a fixed gender and undo together", async (t) => {
  const { client } = await fixture(t);
  let { run } = await client.create({ game: "black", guided: true, strict: true });
  ({ run } = await client.command(run, { action: "add", species: "Rufflet" }));
  const corrected = await client.command(run, { action: "set", member: run.members[0].id, field: "species", value: "Vullaby" });
  assert.equal(corrected.run.members[0].species, "Vullaby");
  assert.equal(corrected.run.members[0].details.gender, "Female");
  const undone = await client.command(corrected.run, { action: "reverse", ref: corrected.id });
  assert.deepEqual(undone.run.members, run.members);
  ({ run } = await client.command(undone.run, { action: "add", species: "Kirlia", details: { ability: "Synchronize" } }));
  const evolved = await client.command(run, { action: "evolve", member: run.members[1].id, species: "Gallade" });
  assert.equal(evolved.run.members[1].species, "Gallade");
  assert.equal(evolved.run.members[1].details.gender, "Male");
  const original = await client.command(evolved.run, { action: "reverse", ref: evolved.id });
  assert.deepEqual(original.run.members, run.members);
  const bulk = await client.command(original.run, { action: "bulk", rows: [
    { id: run.members[0].id, values: { species: "Magnemite" } },
    { id: run.members[1].id, values: { gender: "Female" } },
  ] });
  assert.deepEqual(bulk.run.members.map(m => m.details.gender), ["Genderless", "Female"]);
  const restored = await client.command(bulk.run, { action: "reverse", ref: bulk.id });
  assert.deepEqual(restored.run.members, run.members);
});

test("strict starter genders respect a custom game's Pokédex and supplied values", async (t) => {
  const { client } = await fixture(t);
  const { gameDefinitions: { dexExample } } = await client.catalog();
  dexExample.dex.species.push({ name: "Magnemite", number: 6 });
  dexExample.starters.push({ species: "Magnemite", level: 5 });
  const { choice } = await client.previewGameDefinition(dexExample);
  const input = { ...choice, strict: true, starter: "Magnemite" };
  const { run } = await client.create(input);
  assert.equal(run.members[0].details.gender, "Genderless");
  assert.deepEqual((await client.roster(run.id)).schema.fixedGenders, { Magnemite: "Genderless" });
  const { run: custom } = await client.create({ ...input, starterProfile: { details: { gender: "Female" } } });
  assert.equal(custom.members[0].details.gender, "Female");
});

test("catch abilities use the run's game, form and gender without guessing between options", async (t) => {
  const { client, request } = await fixture(t);
  const { run } = await client.create({ game: "black", strict: true, guided: true, starter: "Oshawott" });
  const path = "/runs/" + run.id + "/catch-abilities?";
  assert.deepEqual(await client.catchAbilities(run.id, { species: "Yamask" }), { choices: ["Mummy"], ability: "Mummy" });
  assert.deepEqual(await client.catchAbilities(run.id, { species: "Sandile" }),
    { choices: ["Intimidate", "Moxie", "Anger Point"], ability: "" });
  const sword = await client.create({ game: "sword" });
  assert.deepEqual(await client.catchAbilities(sword.run.id, { species: "Yamask", form: "Galarian" }),
    { choices: ["Wandering Spirit"], ability: "Wandering Spirit" });
  assert.deepEqual((await client.catchAbilities(sword.run.id, { species: "Indeedee", gender: "Female" })).choices,
    ["Own Tempo", "Synchronize", "Psychic Surge"]);
  const red = await client.create({ game: "red" });
  assert.deepEqual(await client.catchAbilities(red.run.id, { species: "Pidgey" }), { choices: [], ability: "" });
  assert.equal((await request(path + "species=Yamask&gender=Bad")).status, 422);
  assert.equal((await request(path + "species=Yamask&species=Sandile")).status, 400);
});

test("tracking previews are read-only and a confirmed death is one revision, retry and undo over HTTP", async (t) => {
  const { client } = await fixture(t);
  const bytes = gunzipSync(readFileSync(new URL("./game-saves/yellow.sav.gz", import.meta.url)));
  const { run } = await client.importRun((await client.readGameSave(bytes)).file);
  const review = await client.readTrackedSave(run.id, bytes, { boxes: { 12: "Dead" } });
  assert.equal(review.candidates.length, 1);
  const member = review.candidates[0].member;
  assert.equal((await client.get(run.id)).revision, run.revision);
  await assert.rejects(client.readTrackedSave(run.id, bytes, { boxes: { 33: "Dead" } }), (e) => e.status === 422);
  const input = { ...review.command, deaths: [{ member, cause: "Rock Slide" }] };
  for (const bad of [{ deaths: "all" }, { deaths: [{ member, cause: "\n" }] }, { deaths: [{ member, step: "Brock" }] }, { base: "old" }])
    await assert.rejects(client.command(run, { ...input, ...bad }), (e) => e.status === 409 || e.status === 422);
  const key = crypto.randomUUID();
  const committed = await client.command(run, input, key);
  assert.equal((await client.command(run, input, key)).id, committed.id);
  assert.equal(committed.run.journal.at(-1).causes[member], "Rock Slide");
  await assert.rejects(client.command(run, input), (e) => e.status === 409);
  await assert.rejects(client.command(committed.run, input), (e) => e.status === 409);
  const { run: undone } = await client.command(committed.run, { action: "reverse", ref: committed.id });
  assert.deepEqual(undone.members, run.members);
  assert.deepEqual(undone.journal, run.journal);
});

test("save and live match choices revise a preview before a guarded loss, retry and undo", async (t) => {
  const { client, post } = await fixture(t);
  const bytes = gunzipSync(readFileSync(new URL("./game-saves/yellow.sav.gz", import.meta.url)));
  const { run } = await client.importRun((await client.readGameSave(bytes)).file);
  const boxes = { 12: "Dead" };
  const first = await client.readTrackedSave(run.id, bytes, { boxes });
  const hit = first.identities.find((m) => m.box === 12);
  const changed = await client.readTrackedSave(run.id, bytes, { boxes, matches: { [hit.row]: "new" } });
  assert.notEqual(first.candidates[0].member, changed.candidates[0].member);
  assert.equal(changed.command.added[0].id, changed.candidates[0].member);
  assert.deepEqual(await client.get(run.id), run);
  await assert.rejects(client.readTrackedSave(run.id, bytes, { matches: { 9999: "new" } }), { status: 422 });
  const { run: r } = await client.create({ game: "black", guided: true, starter: "Oshawott", starterProfile: { name: "Poppy" } });
  const id = r.members[0].id;
  const frame = { party: [{ key: "water", species: "Dewott", name: "River", level: 18, hp: 0, maxHp: 53 }] };
  const draft = await client.readLive(r.id, { frame });
  assert.equal(draft.identities[0].check, true);
  assert.deepEqual(draft.matchOptions.Dewott, [id]);
  const plan = await client.readLive(r.id, { frame, matches: { 1: id } });
  assert.equal(plan.candidates[0].member, id);
  assert.deepEqual(plan.bindings, { water: id });
  assert.deepEqual(plan.added, []);
  await post("/runs/" + r.id + "/live", { frame, matches: { 1: hit.member } }, 422);
  const edit = { ...plan.command, deaths: [{ member: id, cause: "Retaliate" }] };
  const saved = await client.command(r, edit, "correct-match");
  assert.deepEqual(saved.run.members.map((m) => [m.name, m.species]), [["Poppy", "Dewott"]]);
  assert.equal(saved.run.journal.at(-1).causes[id], "Retaliate");
  assert.equal((await client.command(r, edit, "correct-match")).id, saved.id);
  await assert.rejects(client.command(saved.run, draft.command), { status: 409 });
  const restored = await client.command(saved.run, { action: "reverse", ref: saved.id });
  assert.deepEqual(restored.run.members, r.members);
  assert.deepEqual(restored.run.journal, r.journal);
});

test("team screen text and reviewed rows preview one reversible, retryable change without storing HP", async (t) => {
  const { client, post } = await fixture(t);
  const { run } = await client.create({ game: "violet", guided: true, starter: "Sprigatito" });
  const path = "/runs/" + run.id + "/team-screen";
  const text = "Sprigatito Lv. 14 40/40\nLechonk Lv. 13 0/38";
  const { base, rows } = await client.readTeamScreen(run.id, { text });
  assert.equal(rows[0].member, run.members[0].id);
  assert.equal(rows[1].possibleLoss, true);
  const picked = [{ member: rows[0].member, level: 14 }, { species: "Lechonk", level: 13 }];
  const held = await client.readTeamScreen(run.id, { base, rows: picked });
  assert.deepEqual(held.command.deaths, []);
  const confirmed = { base, rows: [picked[0], { ...picked[1], loss: true, cause: "Low Kick" }] };
  const plan = await client.readTeamScreen(run.id, confirmed);
  assert.deepEqual(await client.get(run.id), run);
  assert.doesNotMatch(JSON.stringify(plan.command), /0\/38|possibleLoss|maxHp|40\/40/);
  await post(path, { ...confirmed, text }, 400);
  await post(path, { ...confirmed, rows: [picked[0], picked[0]] }, 422);
  await post(path, { ...confirmed, base: "stale" }, 409);
  const saved = await client.command(run, plan.command, "team-screen");
  assert.equal((await client.command(run, plan.command, "team-screen")).id, saved.id);
  assert.equal(saved.run.journal.at(-1).causes[plan.items[1].member], "Low Kick");
  assert.equal((await client.runReport(run.id)).deaths, 1);
  await assert.rejects(client.command(run, plan.command), { status: 409 });
  await assert.rejects(client.command(saved.run, plan.command), { status: 409 });
  await post(path, confirmed, 409);
  const { run: restored } = await client.command(saved.run, { action: "reverse", ref: saved.id });
  assert.deepEqual(restored.members, run.members);
  assert.deepEqual(restored.journal, run.journal);
});

test("tracking a Gold egg rejects losses at zero HP, then admits the same member into Analysis on hatching", async t => {
  const { client } = await fixture(t);
  const bytes = goldEggSave();
  const { file } = await client.readGameSave(bytes, { game: "gold" });
  const { run } = await client.importRun(file);
  const egg = run.members.find(m => m.slot === 5);
  const preview = await client.readTrackedSave(run.id, bytes);
  assert.equal(preview.party[4].hp, undefined);
  assert.deepEqual(preview.candidates, []);
  await assert.rejects(client.command(run, { ...preview.command, deaths: [{ member: egg.id }] }), { status: 422 });
  assert.equal((await client.analysis(run.id, { step: "Falkner" })).party.length, 5);
  const hatch = await client.readTrackedSave(run.id, goldEggSave({ hatched: true, hp: 17, nickname: "FIN" }));
  const changed = await client.command(run, hatch.command);
  assert.equal(changed.run.members.find(m => m.id === egg.id).details.egg, undefined);
  assert.equal((await client.analysis(run.id, { step: "Falkner" })).party.length, 6);
  const faint = await client.readTrackedSave(run.id, goldEggSave({ hatched: true, nickname: "FIN" }));
  assert.deepEqual(faint.candidates.map(c => c.member), [egg.id]);
});

test("a tracked HP percentage starts the turn at the exact HP, including below one percent", async t => {
  const { client } = await fixture(t);
  const { run } = await client.create({ game: "white", guided: true });
  const frame = { party: [
    { key: "lead", species: "Pignite", level: 17, hp: 59, maxHp: 61, summary: { "HP Stat": "61" } },
    { key: "hurt", species: "Samurott", level: 90, hp: 1, maxHp: 305, summary: { "HP Stat": "305" } },
  ] };
  const read = await client.readLive(run.id, { frame });
  const { run: saved } = await client.command(run, read.command);
  const party = Object.fromEntries(read.party.map(p => [p.member, { hp: p.hp * 100 / p.maxHp }]));
  const input = { step: "Lenora", fight: { turns: [{}] } };
  const start = forecast => forecast.fight.turns[0].before.party.map(m => m.hp);
  assert.deepEqual(start(await client.analysis(run.id, { ...input, conditions: { party } })), [59, 1]);
  assert.deepEqual(start(await client.analysis(run.id, input)), [61, 305]);
  party[read.party[0].member].hp = 0;
  await assert.rejects(client.analysis(run.id, { ...input, conditions: { party } }), { status: 422 });
  assert.deepEqual(await client.get(run.id), saved);
});

test("DS frames preserve Analysis stats and egg slots without claiming a transferred catch", async t => {
  const { client } = await fixture(t);
  const { run } = await client.create({ game: "pearl", guided: true });
  const summary = { nature: "Relaxed", ability: "Swift Swim", gender: "Male", ball: "Great Ball", origin: "Platinum",
    friendship: "123", "HP IV": "31", "Atk EV": "255", "HP Stat": "92", "Spe Stat": "51" };
  const mon = { key: "private-pid", species: "Floatzel", level: 30, area: "Valley Windworks", metLevel: 11,
    hp: 52, maxHp: 92, summary, moves: ["Water Gun"], egg: false };
  const egg = { key: "unhatched", species: "Rhyhorn", level: 1, egg: true, area: "Mystery Zone" };
  const frame = { game: "pearl", time: "17:39:34", party: [mon, egg] };
  const first = await client.readLive(run.id, { frame });
  assert.equal(first.command.entries, undefined);
  const saved = await client.command(run, first.command, "ds-summary");
  assert.equal((await client.command(run, first.command, "ds-summary")).id, saved.id);
  const [lead, shell] = saved.run.members;
  for (const [k, v] of Object.entries(summary)) assert.equal(lead.details[k], v);
  assert.equal(shell.slot, 2);
  assert.equal(shell.details.egg, "1");
  assert.doesNotMatch(JSON.stringify(saved.run), /private-pid|unhatched|maxHp|17:39:34/);
  const forecast = await client.analysis(run.id, { step: "Roark" });
  assert.equal(forecast.party.length, 1);
  assert.deepEqual(forecast.party[0].stats[3], { value: "51", estimate: false });
  const later = async (party, time = "17:39:36") => client.readLive(run.id, {
    previous: frame, bindings: first.bindings, frame: { ...frame, party, time },
  });
  assert.equal((await later(frame.party)).hasChanges, false);
  const fainted = [{ ...mon, hp: 0 }, egg];
  const wipe = await later(fainted);
  assert.equal(wipe.candidates.length, 1);
  assert.equal(wipe.candidates[0].confirmed, true);
  assert.ok(wipe.warnings.some(line => line.includes("wipe")));
  const reset = await later(fainted, "17:39:32");
  assert.equal(reset.candidates[0].confirmed, false);
  assert.ok(reset.warnings.some(line => line.includes("rewind")));
  for (const invalid of [{ "HP Stat": "90" }, { "HP IV": "32" }, { "Def EV": "-1" }, { "Spe Stat": "0" },
    { friendship: "256" }, { notes: "no" }, { linkedTo: "other" }, { move1: "Pound" }, { "Atk EV": 20 }])
    await assert.rejects(later([{ ...mon, summary: invalid }, egg]), { status: 422 });
  await assert.rejects(later([mon, { ...egg, dead: true }]), { status: 422 });
  const hatched = await later([mon, { ...egg, egg: false, area: "Route 201", metLevel: 1, hp: 12, maxHp: 12 }]);
  const edit = await client.command(saved.run, hatched.command);
  assert.equal(edit.run.members.length, 2);
  assert.equal(edit.run.members[1].details.egg, undefined);
  assert.equal(edit.run.members[1].details.met, "Route 201");
  await assert.rejects(client.command(saved.run, hatched.command), { status: 409 });
  const undone = await client.command(edit.run, { action: "reverse", ref: edit.id });
  assert.deepEqual(undone.run.members, saved.run.members);
});

test("live frames plan roster, encounter and HP changes, with a retryable loss and no private source data", async (t) => {
  const { client } = await fixture(t);
  const { run } = await client.create({ game: "black", starter: "Oshawott", guided: true });
  const frame = { party: [
    { key: "starter-key", species: "Oshawott", level: 12, hp: 30, maxHp: 30 },
    { key: "route-key", name: "Pip", species: "Pidove", level: 10, hp: 25, maxHp: 25, area: "Route 3", metLevel: 10 },
  ] };
  const first = await client.readLive(run.id, { frame });
  assert.equal(first.candidates.length, 0);
  assert.equal(first.command.entries[0].step, "Route 3");
  const saved = await client.command(run, first.command);
  assert(!JSON.stringify(saved.run).includes("starter-key"));
  const later = structuredClone(frame);
  later.party[1].hp = 0;
  const preview = await client.readLive(run.id, { frame: later, previous: frame, bindings: first.bindings });
  const member = preview.candidates[0].member;
  assert.equal(member, first.bindings["route-key"]);
  assert.equal(preview.candidates[0].confirmed, true);
  assert.equal((await client.get(run.id)).revision, saved.run.revision);
  const edit = { ...preview.command, deaths: [{ member }] };
  const key = crypto.randomUUID();
  const death = await client.command(saved.run, edit, key);
  assert.equal((await client.command(saved.run, edit, key)).id, death.id);
  assert.deepEqual(death.run.journal.at(-1).deaths, [member]);
  await assert.rejects(client.command(saved.run, edit), (e) => e.status === 409);
  await assert.rejects(client.readLive(run.id, { frame, bindings: { invalid: "unknown" } }), (e) => e.status === 422);
  await assert.rejects(client.readLive(run.id, { frame: { ...frame, party: [] } }), (e) => e.status === 422);
});

test("tracking a wipe preserves the battle party, retries once and undoes deaths and the result together", async (t) => {
  const { client, post } = await fixture(t);
  const { run } = await client.create({ game: "black", guided: true, starter: "Oshawott" });
  const party = [{ key: "a", species: "Oshawott", level: 16, hp: 40, maxHp: 40 },
    { key: "b", species: "Pidove", level: 15, hp: 32, maxHp: 32 }];
  const p = await client.readLive(run.id, { frame: { party, wipe: true } });
  assert.equal(p.candidates.length, 2);
  const path = "/runs/" + run.id + "/commands";
  const battle = { result: "wipe", step: "Lenora", note: "Last stand" };
  const input = { ...p.command, battle, revision: run.revision, deaths: [{ member: p.party[1].member, cause: "Retaliate" }] };
  for (const bad of [{ step: "Unknown" }, { result: "win", wipe: true }, { opponent: "" }, { result: "maybe" }, { team: 1 }])
    await post(path, { ...input, battle: { ...battle, ...bad } }, "wipe" in bad ? 400 : 422);
  const key = crypto.randomUUID();
  const first = await post(path, input, 200, key);
  assert.equal((await post(path, input, 200, key)).id, first.id);
  await post(path, input, 409);
  await post(path, { ...input, revision: first.run.revision }, 409);
  const e = first.run.journal.at(-1);
  assert.equal(e.kind, "loss");
  assert.equal(e.wipe, true);
  assert.equal(e.causes[p.party[1].member], "Retaliate");
  assert.deepEqual(e.team.map((m) => m.member), p.party.map((m) => m.member));
  assert.equal((await client.journal(run.id)).events.find((e) => e.step === "Lenora").wipe, true);
  const bytes = await client.exportRun(run.id);
  assert.equal(new DataView(bytes.buffer, bytes.byteOffset).getUint16(4, true), 18);
  assert.deepEqual(decodeSave(bytes).journal.at(-1), e);
  const { run: restored } = await client.command(first.run, { action: "reverse", ref: first.id });
  assert.deepEqual(restored.members, run.members);
  assert.deepEqual(restored.journal, run.journal);
});

test("manual events guard stale requests and retry or undo a custom loss and team as one edit", async (t) => {
  const { client } = await fixture(t);
  const create = { game: "emerald", customGame: { name: "Test", gen: 3 }, trainer: { areas: "Shore\nQuarry" } };
  const { run } = await client.create(create);
  const action = "event";
  const catchIt = { action, event: { kind: "catch", step: "Shore", species: "Wingull", level: 8 } };
  const caught = await client.command(run, catchIt);
  const id = caught.run.members[0].id;
  await assert.rejects(client.command(run, catchIt), { status: 409 });
  await assert.rejects(client.command(caught.run, catchIt), { status: 409 });
  await assert.rejects(client.command(caught.run, { action, event: { kind: "death", deaths: [] } }), { status: 422 });
  const battle = { action, event: { kind: "battle", step: "Quarry", opponent: "Avi", result: "wipe", deaths: [{ member: id, cause: "Rock Tomb" }] } };
  const lost = await client.command(caught.run, battle, "manual-wipe");
  assert.equal((await client.command(caught.run, battle, "manual-wipe")).status, "duplicate");
  const report = await client.runReport(run.id);
  assert.equal(report.events[0].kind, "wipe");
  assert.equal(report.fights.battles[0].team[0].member, id);
  assert.equal(report.memorial[0].cause, "Rock Tomb");
  const undone = await client.command(lost.run, { action: "reverse", ref: lost.id });
  assert.equal(undone.run.members[0].slot, 1);
  assert.equal((await client.runReport(run.id)).events.length, 1);
});

test("an attempt comparison is private, read only and returns a clean retry template", async (t) => {
  const { client, post } = await fixture(t);
  const create = { game: "emerald", guided: true, starter: "Mudkip" };
  const { run } = await client.create({ ...create, title: "First", trainer: { levelCap: "30", notes: "Private" } });
  const { run: next } = await client.create({ ...create, title: "Again" });
  const { run: lost } = await client.command(next, { action: "event", event: {
    kind: "battle", result: "wipe", step: "Brawly", deaths: [{ member: next.members[0].id, cause: "Arm Thrust" }],
  } });
  const before = await client.list();
  const result = await client.compareAttempts(run.id, [lost.id]);
  assert.equal(result.totals.deaths, 1);
  assert.equal(result.opponents[0].name, "Brawly");
  assert.equal(result.attempts[1].wipes, 1);
  assert.equal(result.totals.attempts, 2);
  assert.deepEqual(await client.list(), before);
  assert.deepEqual(await client.get(run.id), run);
  assert.doesNotMatch(JSON.stringify(result), /Private/);
  await post("/runs/" + run.id + "/attempts", { others: [lost.id, lost.id] }, 422);
  await post("/runs/" + run.id + "/attempts", { others: [crypto.randomUUID()] }, 404);
  const options = { ...result.retry.create, title: "Fresh", starter: "Treecko" };
  const fresh = await client.create(options, "new-attempt");
  assert.equal((await client.create(options, "new-attempt")).run.id, fresh.run.id);
  assert.equal(fresh.run.trainer?.levelCap, undefined);
  assert.equal((await client.runReport(fresh.run.id)).deaths, 0);
  await client.command(lost, { action: "delete" });
  assert.deepEqual((await client.compareAttempts(run.id)).choices.map((a) => a.id), [fresh.run.id]);
  await assert.rejects(client.compareAttempts(run.id, [lost.id]), { status: 404 });
});

test("run report is a read-only account of battles, wipes and encounters", async (t) => {
  const { client } = await fixture(t);
  const { run } = await client.create({ game: "black", guided: true, starter: "Oshawott" });
  const preview = await client.readLive(run.id, { frame: {
    party: [{ key: "a", species: "Oshawott", level: 14, hp: 0, maxHp: 40 }], missed: ["Route 2"], wipe: true,
  } });
  const { run: after } = await client.command(run, { ...preview.command,
    battle: { result: "wipe", step: "Cilan" }, deaths: [{ member: preview.party[0].member, cause: "Cut" }] });
  const report = await client.runReport(run.id);
  assert.equal(report.fights.battles[0].result, "wipe");
  assert.deepEqual([report.encounters.missed, report.encounters.percent], [1, 0]);
  assert.equal(report.memorial[0].cause, "Cut");
  assert.equal(report.fights.opponents[0].deaths, 1);
  assert.equal(report.next.boss, "Cilan");
  assert.equal((await client.get(run.id)).revision, after.revision);
  await assert.rejects(client.runReport(crypto.randomUUID()), (e) => e.status === 404);
});

test("game definitions preview, pin, export and switch with ordinary revision, retry and undo semantics", async (t) => {
  const f = await fixture(t);
  let { client } = f;
  const { gameDefinitions } = await client.catalog();
  const { example } = gameDefinitions;
  assert.equal(gameDefinitions.maxBytes, 1048576);
  await assert.rejects(client.gameDefinition("red"), e => e.status === 404);
  await assert.rejects(client.previewGameDefinition({ ...example, remote: "invalid" }), e => e.status === 422);
  const { choice, summary } = await client.previewGameDefinition(example);
  assert.deepEqual(summary.starters, ["Treecko", "Mudkip"]);
  assert.equal(summary.trainers, 1);
  const options = { ...choice, starter: "Mudkip" };
  const key = crypto.randomUUID();
  const { run } = await client.create(options, key);
  assert.equal((await client.create(options, key)).run.id, run.id);
  assert.deepEqual(await client.gameDefinition(run.id), example);
  assert.equal((await client.guide(run.id)).cap, 14);
  assert.equal((await client.areas(run.id)).areas[0].map, "custom-0");
  assert.equal((await client.analysis(run.id, { step: "Marin" })).double, true);
  const entry = { kind: "catch", step: "Salt Marsh", method: "Grass", species: "Lotad", level: 3 };
  const caught = await client.command(run, { action: "log", entry });
  const updated = structuredClone(example);
  updated.steps[2].cap = 17;
  updated.version = "1.1";
  const update = { action: "game", ...(await client.previewGameDefinition(updated)).choice };
  await assert.rejects(client.command(run, update), e => e.status === 409);
  await assert.rejects(client.command(caught.run, { ...update, game: "red" }), e => e.status === 422);
  const receipt = crypto.randomUUID();
  const changed = await client.command(caught.run, update, receipt);
  assert.equal((await client.command(caught.run, update, receipt)).id, changed.id);
  assert.equal((await client.guide(run.id)).cap, 17);
  const copied = await client.command(changed.run, { action: "copy", title: "Frozen copy" });
  const file = await client.exportRun(run.id);
  await f.restart();
  client = createClient((await f.request("")).url);
  assert.deepEqual(await client.gameDefinition(run.id), updated);
  const undone = await client.command(changed.run, { action: "reverse", ref: changed.id });
  assert.equal(undone.run.members.length, 2);
  assert.deepEqual(await client.gameDefinition(run.id), example);
  assert.equal((await client.guide(copied.run.id)).cap, 17);
  const restored = await client.importRun(file);
  assert.deepEqual(await client.gameDefinition(restored.run.id), updated);
  assert.equal((await client.guide(restored.run.id)).next, "Quartz Pier");
});

test("a game file Pokédex exposes its own roster, strict catch choices and type chart over HTTP", async (t) => {
  const { client, post } = await fixture(t);
  const { gameDefinitions: { dexExample, schemas } } = await client.catalog();
  assert.deepEqual(schemas, [1, 2]);
  await post("/game-definitions/preview", { ...dexExample, dex: { mode: "only" } }, 422);
  const { choice, summary } = await client.previewGameDefinition(dexExample);
  assert.deepEqual(summary.dex, { mode: "only", species: 5, forms: 1, moves: 1, types: 1 });
  const { run } = await client.create({ ...choice, strict: true, starter: "Glimfin" });
  const roster = await client.roster(run.id);
  assert.equal(roster.species[0].number, 1);
  assert.equal(roster.species[4].forms[0].name, "Reef");
  assert.equal(roster.species[0].baseStats.spa, 65);
  assert.deepEqual(await client.catchMoves(run.id, { species: "Glimfin", level: 5 }), ["Tackle", "Prism Burst"]);
  assert.equal((await client.catchAbilities(run.id, { species: "Glimfin" })).ability, "Torrent");
  const chart = await client.runTypeChart(run.id);
  assert.equal(chart.factors[chart.types.indexOf("Prism")][chart.types.indexOf("Rock")], 2);
  assert.ok(!(await client.typeChart({ game: "platinum" })).types.includes("Prism"));
  assert.equal((await client.analysis(run.id, { step: "Mira" })).matchups[0].deal[1].damage.min, 8);
  await assert.rejects(client.runTypeChart(crypto.randomUUID()), e => e.status === 404);
  await assert.rejects(client.command(run, { action: "add", species: "Bulbasaur" }), e => e.status === 422);
  const { run: grown } = await client.command(run, { action: "evolve", member: run.members[0].id });
  assert.equal(grown.members[0].species, "Lumaray");
  assert.deepEqual((await client.gameProfile(run.id)).customGame.definition, dexExample);
});

test("game builder template produces the same route and pinned data over HTTP", async t => {
  const { client, post } = await fixture(t);
  const { gameDefinitions: { draft } } = await client.catalog();
  assert.equal(draft.name, "");
  await post("/game-definitions/preview", draft, 422);
  Object.assign(draft, { id: "coral-bay", name: "Coral Bay" });
  draft.starters.push({ species: "Mudkip", level: 5 });
  draft.steps.push(
    { area: "Harbor", encounters: [{ species: "Zigzagoon", method: "Grass", levels: [2, 3, 4, 5], rate: 100 }] },
    { trainer: "Marin", area: "Harbor", team: [{ species: "Wingull", level: 10 }], badge: "Tide" }
  );
  draft.maps = [{ name: "The inlet", width: 12, height: 8, places: [{ area: "Harbor", x: 1, y: 2 }] }];
  const { choice, summary } = await client.previewGameDefinition(draft);
  assert.deepEqual(summary.badges, ["Tide"]);
  const { run } = await client.create({ ...choice, starter: "Mudkip" });
  assert.deepEqual(await client.gameDefinition(run.id), draft);
  assert.equal((await client.guide(run.id)).cap, 10);
  assert.equal((await client.catalog()).gameDefinitions.draft.name, "");
});

test("the offline layout module reads only selected bytes and the live API accepts reviewed form data", async t => {
  const { client, request } = await fixture(t);
  const path = "/layout-reader.js";
  const source = await client.layoutReader();
  assert.equal(source, readFileSync(new URL("../src/rom/layout.mjs", import.meta.url), "utf8"));
  assert.match((await request(path)).headers.get("content-type"), /javascript/);
  assert.ok(!(await request(path, { method: "POST", body: "no uploads" })).ok);
  const mod = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
  const { partyLayouts } = await client.catalog();
  assert.deepEqual(partyLayouts, { ...mod.layoutFormat, example: mod.exampleLayout(), memoryExample: mod.exampleMemoryLayout() });
  const { run } = await client.create({ game: "emerald", customGame: { name: "Coast", gen: 4 } });
  const input = mod.exampleLayout();
  input.species[1] = { name: "Eevee", form: "Reef" };
  const { frame } = mod.decodeLayout(mod.exampleSample(), input);
  const profile = { ...partyLayouts.memoryExample, species: input.species };
  const packet = { source: "ewram", address: 0x02000100, code: "TEST", data: Buffer.from(mod.exampleSample()).toString("hex") };
  assert.deepEqual(mod.decodeWindow(packet, profile).frame, frame);
  assert.throws(() => mod.decodeWindow({ ...packet, address: 2 }, profile), e => e.status === 422);
  const found = await client.readLive(run.id, { frame });
  assert.equal(found.boxesRead, undefined);
  assert.equal((await client.get(run.id)).members.length, 0);
  const result = await client.command(run, found.command, "layout-party");
  assert.equal(result.run.members.find(m => m.species === "Eevee").details.form, "Reef");
  assert.equal(result.run.members.length, 3);
  assert.equal((await client.command(run, found.command, "layout-party")).id, result.id);
  await assert.rejects(client.command(run, found.command), e => e.status === 409);
  const repeat = await client.readLive(run.id, { frame, bindings: found.bindings });
  assert.equal(repeat.hasChanges, false);
  frame.party[0].form = { name: "Reef" };
  await assert.rejects(client.readLive(run.id, { frame }), e => e.status === 422);
});

test("the HTTP client supplies the offline GBA reader and only receives reviewed game data", async t => {
  const { client, request } = await fixture(t);
  const { gameDefinitions: { romReader } } = await client.catalog();
  assert.equal(romReader.minBytes, 16 * 1024 * 1024);
  assert.equal(romReader.maxBytes, 32 * 1024 * 1024);
  const res = await request("/rom-reader.js");
  assert.match(res.headers.get("content-type"), /javascript/);
  const source = await client.romReader();
  assert.equal(source, await res.text());
  assert.equal(source, readFileSync(new URL("../src/rom/reader.mjs", import.meta.url), "utf8"));
  const r = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
  assert.deepEqual(r.layouts, romReader.layouts);
  assert.deepEqual(r.gameBuilds, romReader.gameBuilds);
  assert.equal(r.maxBuildBytes, romReader.maxBuildBytes);
  assert.deepEqual(r.gamesForFingerprint(r.gameBuilds[0].fingerprint), ["radical-red", "radical-red-hardcore"]);
  assert.deepEqual((await r.matchGameBuild(Buffer.from([1, 2, 3]))).games, []);
  const before = await client.list();
  const { definition, warnings, fingerprint } = await r.readGameRom(cartridge(), romReader.dictionary);
  assert.deepEqual(warnings, []);
  const { choice, summary } = await client.previewGameDefinition(definition);
  assert.equal(summary.dex.species, 386);
  assert.deepEqual(await client.list(), before);
  assert.ok(!(await request("/rom-reader.js", { method: "POST", body: "no uploads" })).ok);
  const { run } = await client.create({ ...choice, strict: true });
  assert.ok(!JSON.stringify(run).includes(fingerprint));
  assert.deepEqual(await client.gameDefinition(run.id), definition);
  assert.deepEqual((await client.roster(run.id)).species[0].types, ["Water", "Ice"]);
  assert.deepEqual(await client.catchMoves(run.id, { species: "Mudkip", level: 5 }), ["Tackle", "Ice Beam"]);
});

test("ROM hack support is read-only and tied to the selected mode or game file", async t => {
  const { client } = await fixture(t);
  assert.equal(await client.romHack("red"), null);
  const { games, gameDefinitions } = await client.catalog();
  for (const [game, { hack }] of Object.entries(games)) {
    if (!hack) continue;
    const { run } = await client.create({ game, guided: true, title: "Private attempt", trainer: { id: "98765" } });
    const info = await client.romHack(run.id);
    assert.deepEqual([info.game, info.name, info.id, info.mode, info.version, info.source],
      [game, games[game].name, hack.id, hack.mode, hack.version, "built-in"]);
    assert.equal(info.manual, true);
    assert.equal(info.saveStates, false);
    assert.deepEqual(info.exports, { run: true, profile: true, definition: false, gameSave: false });
    assert.deepEqual(info.support, hack.support);
    assert.deepEqual(info.liveInfo, hack.liveInfo);
    assert.deepEqual(info.saveInfo, hack.saveInfo);
    const save = info.saveInfo;
    assert.equal(save.verified, "synthetic");
    assert.deepEqual([save.bytes, save.trailer, save.formats], game.startsWith("renegade-")
      ? [524288, "footer", [".sav", ".dsv"]] : [131072, "clock", [".sav", ".srm"]]);
    assert.doesNotMatch(JSON.stringify(info), /Private attempt|98765/);
    assert.equal((await client.get(run.id)).revision, run.revision);
  }
  const simple = await client.create({ game: "emerald", customGame: { name: "Offline", gen: 3 } });
  assert.equal(await client.romHack(simple.run.id), null);
  for (const file of [gameDefinitions.example, gameDefinitions.dexExample]) {
    const { choice } = await client.previewGameDefinition(file);
    const { run } = await client.create(choice);
    const info = await client.romHack(run.id);
    assert.deepEqual([info.name, info.version, info.source, info.exports.definition],
      [file.name, file.version, "game-file", true]);
    assert.deepEqual([info.support.save, info.support.strict, info.saveInfo, info.liveInfo],
      ["no", file.dex ? "partial" : "no", undefined, undefined]);
    assert.ok(!("steps" in info));
  }
  await assert.rejects(client.romHack(crypto.randomUUID()), e => e.status === 404);
});

test("the client reads a ZX log locally and submits only the approved game definition", async t => {
  const { client, request } = await fixture(t);
  const { gameDefinitions: { randomizer, romReader } } = await client.catalog();
  assert.deepEqual(randomizer.games, ["ruby", "sapphire", "emerald", "firered", "leafgreen"]);
  const source = await client.randomizerReader();
  const path = "/randomizer-reader.js";
  assert.equal(source, readFileSync(new URL("../src/rom/randomizer.mjs", import.meta.url), "utf8"));
  assert.match((await request(path)).headers.get("content-type"), /javascript/);
  assert.equal((await request(path, { method: "POST", body: "no uploads" })).status, 405);
  const local = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
  assert.deepEqual(local.randomizerFormat, randomizer);
  const before = await client.list();
  assert.equal(local.scanRandomizerLog(zxLog).trainers[1].id, 2);
  const { definition } = local.readRandomizerLog(zxLog, romReader.dictionary, { trainers: [2] });
  const { choice, summary } = await client.previewGameDefinition(definition);
  assert.equal(summary.trainers, 1);
  assert.equal(summary.areas, 2);
  assert.deepEqual(await client.list(), before);
  const { run } = await client.create({ ...choice, starter: "Mudkip", strict: true });
  assert.doesNotMatch(JSON.stringify(run), /987654321|PrivateTestOptions|PRIVATE-DIAGNOSTIC|Youngster/);
  assert.deepEqual(await client.gameDefinition(run.id), definition);
  assert.deepEqual(await client.catchMoves(run.id, { species: "Mudkip", level: 5 }), ["BubbleBeam", "Powder Snow"]);
  assert.equal((await client.guide(run.id)).next, "Route 101");
  const restored = await client.importRun(await client.exportRun(run.id));
  assert.deepEqual(await client.gameDefinition(restored.run.id), definition);
  assert.equal((await client.romHack(restored.run.id)).source, "game-file");
  assert.equal((await client.romHack(restored.run.id)).support.save, "no");
});
