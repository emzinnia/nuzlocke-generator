import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { analysis, ready, types } from "../src/api-analysis.ts";
import { hasMinds } from "../src/battle/ai.ts";
import { openGameSave, saveGames } from "../src/game-save.ts";
import { hackOf } from "../src/games.ts";
import { journeyFor, progress } from "../src/journey.ts";
import { createRun } from "../src/library.ts";
import { moveID } from "../src/move-catalog.ts";
import { readLive } from "../src/tracking/frame.ts";
import { readParty } from "../src/tracking/melonds-bridge.mjs";
import { readMelonDS } from "../src/tracking/melonds.ts";
import { readTrackedSave } from "../src/tracking/save.ts";
import { parseSave } from "../vendor/game-saves/index.mjs";
import { gameFile } from "./gym-save.mjs";
import { dsGames, memory } from "./melonds-fixture.mjs";

// Run the checked-in saves in CI. For a private run pass game=path pairs to
// node tests/save-analysis.test.mjs directly. No server, database or ROM.
const fixtures = ["red", "yellow", "gold", "crystal", "ruby", "firered", "heartgold", "black", "black-2"];
const args = process.argv.slice(2);
const cases = args.length ? args.map((arg, i) => {
  const at = arg.indexOf("=");
  const game = arg.slice(0, at);
  const path = arg.slice(at + 1);
  assert.ok(at > 0 && saveGames.includes(game) && !hackOf(game) && path, "Expected retail game=path for input " + (i + 1));
  return { game, read: () => readFileSync(path) };
}) : fixtures.map(game => ({ game, read: () => gameFile(game) }));

const fields = { HP: "maxHp", Atk: "attack", Def: "defense", Spe: "speed", SpA: "specialAttack", SpD: "specialDefense", Spc: "special" };

function checkPlan(fight, ended) {
  // A knockout on the shared turn leaves no actions to play on either branch.
  if (ended) {
    assert.equal(fight.turns.length, 0);
    assert.equal(fight.over, ended);
  } else assert.ok(fight.turns.length);
  if (fight.odds) {
    const { won, lost, unhurt, party, opponents } = fight.odds;
    for (const p of [won, lost, unhurt, ...party, ...opponents]) assert.ok(p >= 0 && p <= 1);
    assert.ok(won + lost <= 1.000001);
  }
  for (const turn of fight.turns) {
    for (const state of [turn.before, turn.after]) {
      for (const m of [...state.party, ...state.opponents]) assert.ok(m.max > 0 && m.hp >= 0 && m.hp <= m.max);
    }
    for (const action of turn.steps) for (const hit of action.strikes ?? []) {
      assert.ok(hit.min <= hit.max && hit.after >= 0 && hit.chance >= 0 && hit.chance <= 1);
    }
  }
  for (const fork of fight.forks ?? []) checkPlan(fork, fight.over);
}

// Replay the save's records in the cartridge layout. There is no live battle
// here. The two readers must agree, even on a checkpoint with eggs or injuries.
async function replay(bytes, save, run, slots, awards) {
  const { read } = await memory(run.game, bytes);
  const { frame, player } = await readMelonDS(run, await readParty(read));
  assert.equal(player, save.trainerId);
  assert.equal(frame.badges.length, awards.filter(a => a.earned).length);
  assert.equal(frame.party.length, slots.length);
  for (const [i, live] of frame.party.entries()) {
    const { member, hp, record } = slots[i];
    assert.equal(live.species, member.species);
    assert.equal(!!live.egg, !!member.details.egg);
    if (live.egg) continue;
    assert.equal(live.level, member.level);
    assert.deepEqual(live.moves.map(moveID), record.moves.filter(Boolean).map(moveID));
    assert.equal(live.hp, hp);
    assert.equal(live.maxHp, Number(member.details["HP Stat"]));
    for (const [field, value] of Object.entries(live.summary)) assert.equal(value, member.details[field], field);
  }
  const preview = readLive(run, { frame });
  assert.equal(preview.hasChanges, false);
  assert.equal(preview.battles.length, 0);
}

async function checkTracking(run, bytes, save, slots) {
  const fainted = slots.filter(s => s.hp === 0 && !s.member.details.egg);
  const review = await readTrackedSave(run, bytes);
  assert.equal(review.hasChanges, false);
  assert.equal(review.candidates.length, fainted.length);
  // Stress the review with every PC selected. Never apply this command.
  const boxes = Object.fromEntries(save.boxes.map(b => [b.number, "Dead"]));
  const all = await readTrackedSave(run, bytes, { boxes });
  const expected = run.members.filter(m => !m.slot && !m.details.egg).length + fainted.length;
  assert.equal(all.candidates.length, expected);
  const eggs = new Set(run.members.filter(m => m.details?.egg).map(m => m.id));
  assert.ok(!all.candidates.some(c => eggs.has(c.member)));
}

for (const [i, { game, read }] of cases.entries()) test("save analysis " + (i + 1) + " · " + game, async t => {
  const bytes = read();
  const save = await openGameSave(bytes, { game });
  const { change, signals } = save.observe();
  const run = createRun(change);
  const before = structuredClone(run);
  const records = (await parseSave(bytes, undefined, game + ".sav")).pokemon.filter(p => p.status === "Team");
  const slots = run.members.filter(m => m.slot).sort((a, b) => a.slot - b.slot).map(member => ({
    member, hp: signals.find(s => s.id === member.id)?.hp, record: records[member.slot - 1],
  }));
  assert.equal(slots.length, records.length);
  const party = slots.filter(s => !s.member.details.egg);
  assert.ok(party.length, "Choose a playable save with at least one hatched party member.");
  const journey = journeyFor(run);
  const { awards } = progress(journey, run.journal ?? []);
  const next = awards.find(a => !a.earned)?.step;
  const step = Object.hasOwn(journey.fights, next) ? next : Object.keys(journey.fights).at(-1);
  const ai = hasMinds(game);
  await ready(run, { fight: { ai } });
  const input = { step, fight: { turns: [{}, {}, {}], tries: 25 } };
  const result = analysis(run, input);
  const { opponents, matchups, fight } = result;
  assert.ok(opponents.length);
  assert.equal(matchups.length, party.length * opponents.length);
  assert.equal(result.party.length, party.length);
  assert.deepEqual(types(run).members.map(m => m.species), party.map(s => s.record.species));
  for (const [index, mon] of result.party.entries()) {
    const { record, hp } = party[index];
    const stats = record.extraData.stats ?? record.extraData;
    assert.equal(mon.species, record.species);
    assert.equal(mon.level, Number(record.level));
    assert.equal(hp, stats.currentHp);
    assert.equal(fight.turns[0].before.party[index].max, stats.maxHp);
    for (const [j, stat] of mon.stats.entries()) {
      assert.ok(!stat.estimate);
      assert.equal(Number(stat.value), stats[fields[mon.statNames[j]]], mon.statNames[j]);
    }
    assert.deepEqual(mon.moves.map(m => moveID(m.name)), record.moves.filter(Boolean).map(moveID));
  }
  for (const cell of matchups) for (const { damage } of [...cell.deal, ...cell.take]) {
    if (damage) assert.ok(damage.min >= 0 && damage.min <= damage.max && Number.isFinite(damage.max) && damage.hp > 0);
  }
  checkPlan(fight);
  assert.equal(fight.odds.tries, 25);
  assert.ok(isDeepStrictEqual(fight, analysis(run, input).fight), "Trial results changed when repeated");
  const [lead, bench] = party.map(s => s.member);
  const action = bench ? { switch: bench.id } : { move: null };
  const forks = [{ turns: [{}, {}] }, { turns: [{ party: { [lead.id]: action } }, {}] }];
  const branches = analysis(run, { step, fight: { turns: [{}], tries: 25, forks } });
  assert.equal(branches.fight.forks.length, 2);
  checkPlan(branches.fight);
  for (const luck of ["best", "worst"]) checkPlan(analysis(run, { step, fight: { luck, turns: [{}, {}] } }).fight);
  if (ai) checkPlan(analysis(run, { step, fight: { ai, turns: [{}, {}], tries: 25 } }).fight);
  if (game === "black-2" || game === "white-2") {
    const { opponents: [patrat] } = analysis(run, { step: "Cheren · Challenge Mode" });
    assert.deepEqual([patrat.level, patrat.statLevel, Number(patrat.stats[0].value)], [12, 11, 34]);
  }
  const double = result.rules.gen >= 3 && bench && opponents.length > 1;
  if (double) {
    const doubles = analysis(run, { step, conditions: { field: { double: true } }, turn: {}, fight: { turns: [{}, {}] } });
    assert.equal(doubles.turn.party.length, 2);
    assert.equal(doubles.turn.opponents.length, 2);
    checkPlan(doubles.fight);
  }
  const boxed = run.members.filter(m => !m.slot && !m.details.egg).slice(0, 6)
    .map(({ species, level, details }) => ({ species, level, details }));
  if (boxed.length) assert.equal(analysis(run, { opponents: boxed }).matchups.length, party.length * boxed.length);
  assert.equal(analysis(run, { opponents: [{ species: "Pikachu", level: lead.level }] }).matchups.length, party.length);
  await checkTracking(run, bytes, save, slots);
  if (party.every(s => s.hp > 0)) {
    const hp = party.map(s => [s.member.id, { hp: (s.hp * 100) / Number(s.member.details["HP Stat"]) }]);
    const plan = analysis(run, { step, conditions: { party: Object.fromEntries(hp) }, fight: { turns: [{}] } });
    assert.deepEqual(plan.fight.turns[0].before.party.map(m => m.hp), party.map(s => s.hp));
  }
  if (dsGames.includes(game)) await replay(bytes, save, run, slots, awards);
  assert.ok(isDeepStrictEqual(run, before), "Analysis changed the imported run");
  t.diagnostic([
    step, party.length + " battlers", matchups.length + " matchups", ai && "Game AI", double && "doubles",
    branches.fight.over && "ended before split", dsGames.includes(game) && "DS record replay",
  ].filter(Boolean).join(" · "));
});
