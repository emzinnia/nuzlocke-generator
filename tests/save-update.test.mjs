import { test } from "node:test";
import assert from "node:assert/strict";
import { openGameSave } from "../src/game-save.ts";
import { changedRun, conflicts, createRun, validChange } from "../src/library.ts";
import { inverse, reversed } from "../src/reverse.ts";
import { planUpdate, sameTrainer, updateChange } from "../src/save-update.ts";
import { decodeSave, encodeSave } from "../src/save.ts";
import { gameFile, unovaSave } from "./gym-save.mjs";
import { resultEvents } from "../src/result-events.ts";

const open = (name) => openGameSave(new Uint8Array(gameFile(name)));
const by = (run, name) => run.members.find((m) => m.name === name);
const update = (run, save) => {
  const plan = planUpdate(run, save);
  const change = updateChange(run, plan.parts);
  assert(validChange(change) && !conflicts(run, change));
  return { plan, change, after: changedRun(run, change) };
};

const atGym = async (options) => {
  const save = await openGameSave(unovaSave(options));
  return save.read(Object.fromEntries(save.boxes.map((b) => [b.number, "skip"]))).change;
};

test("a new badge snapshots the save's order with the run's IDs, even when editor slots differ", async () => {
  const run = createRun(await atGym({ badges: 0x3f }));
  const [first, second] = run.members;
  [first.slot, second.slot] = [second.slot, first.slot];
  first.name = "My nickname";
  const { change, after } = update(run, await atGym());
  const team = resultEvents(after).find((e) => e.step === "Brycen").team;
  assert.deepEqual(team.map((m) => m.member), run.members.map((m) => m.id));
  assert.equal(after.members[0].name, "My nickname");
  assert.equal(after.members[0].slot, 2);
  assert.deepEqual(change.entries.map((e) => e.step), ["Brycen"]);
  assert.ok(!change.teams);
  assert.equal(planUpdate(after, await atGym()).parts, undefined);
  assert.deepEqual(reversed(after, inverse(run, after, change)).journal, run.journal);
});

test("a missing Gym team fills in once without touching notes, casualties or side battles", async () => {
  const run = createRun(await atGym({ map: 113 }));
  const win = run.journal.find((e) => e.step === "Brycen");
  const fallen = run.members[0];
  fallen.slot = 0;
  fallen.box = run.boxes.find((b) => b.name === "Dead").id;
  Object.assign(win, { note: "Close call", deaths: [fallen.id], causes: { [fallen.id]: "Frost Breath" } });
  run.journal.push({ id: crypto.randomUUID(), step: "Brycen", kind: "win", opponent: "Black Belt", deaths: [] });
  const save = await atGym();
  const { after, plan, change } = update(run, save);
  assert.equal(plan.parts.teams[0].win, win.id);
  assert.equal(plan.parts.entries, undefined);
  assert.deepEqual(after.journal, run.journal.map((e) => e === win ? { ...e, team: change.teams[0].team } : e));
  assert.equal(after.members[0].box, fallen.box);
  assert.equal(change.teams[0].team[0].member, fallen.id);
  assert.equal(conflicts(after, change), true);
  assert.deepEqual(reversed(after, inverse(run, after, change)).journal, run.journal);
  const other = await atGym();
  other.copy.journal.find((e) => e.step === "Brycen").team.reverse();
  assert.equal(planUpdate(after, other).parts?.teams, undefined);
});

test("a team can reference newly imported Pokémon without duplicating a win for another leader variant", async () => {
  const run = createRun(await atGym({ map: 113 }));
  const win = run.journal.find((e) => e.step === "Cilan");
  const missing = run.members.pop();
  run.journal = run.journal.filter((e) => e.id !== missing.id);
  const { change, after } = update(run, await atGym({ map: 7 }));
  assert.equal(change.added.length, 1);
  assert.equal(change.teams[0].win, win.id);
  assert.equal(change.teams[0].team.at(-1).member, change.added[0].id);
  assert.equal(after.journal.filter((e) => ["Cilan", "Cress", "Chili"].includes(e.step)).length, 1);
  assert.equal(resultEvents(after).find((e) => e.badge === "Trio").team.length, 6);
  assert.equal(conflicts(run, { ...change, added: [], entries: [] }), true);
  assert.deepEqual(reversed(after, inverse(run, after, change)).journal, run.journal);
});

test("the same save again changes nothing, for every game", async () => {
  for (const name of ["red", "gold", "crystal", "ruby", "firered", "heartgold", "black"]) {
    const save = await open(name);
    const run = createRun(save.read().change);
    // Reading it again gives every Pokémon a new ID, so this relies on matching.
    const plan = planUpdate(run, save.read().change);
    assert.deepEqual([plan.changed, plan.added, plan.missing, plan.parts], [[], [], [], undefined], name);
    assert(sameTrainer(run, save.read().change));
  }
});

test("a newer save levels, evolves and moves Pokémon, and keeps what was written here", async () => {
  const save = (await open("ruby")).read({ 3: "Dead" }).change;
  // The run as it was earlier in the game.
  const old = structuredClone(save);
  const { members, boxes } = old.copy;
  const [first, second] = members.filter((m) => m.slot);
  Object.assign(first, { level: 20, species: "Feebas", name: "Renamed" });
  first.details = { ...first.details, notes: "The best", item: "Oran Berry", move1: "Splash" };
  // Two trade places between the party and a box, one hasn't been caught, and one died.
  const benched = members.find((m) => !m.slot && !m.box);
  [second.slot, benched.slot] = [0, second.slot];
  const lost = members.findLast((m) => !m.slot && !m.box && m !== benched && m !== second);
  members.splice(members.indexOf(lost), 1);
  old.copy.journal = old.copy.journal.filter((e) => e.kind !== "win" && e.id !== lost.id);
  const dead = boxes.find((b) => b.name === "Dead").id;
  const fallen = members.findLast((m) => !m.slot && !m.box && m !== benched && m !== second);
  fallen.box = dead;
  members.push({ id: crypto.randomUUID(), species: "Bulbasaur", name: "Only here", level: 5, slot: 0 });
  old.trainer.money = "5";
  old.trainer.notes = "Mine";
  const run = createRun(old);
  const again = (await open("ruby")).read({ 3: "Dead" }).change;
  const { plan, change, after } = update(run, again);

  const grown = by(after, "Renamed");
  assert.deepEqual([grown.species, grown.level, grown.details.notes, grown.id], ["Milotic", 60, "The best", first.id]);
  assert.equal(grown.details.move1, save.copy.members.find((m) => m.id === first.id)?.details.move1 ?? grown.details.move1);
  assert(plan.changed.find((c) => c.id === first.id).changes.includes("evolved into Milotic"));
  assert(after.members.find((m) => m.id === second.id).slot);
  assert.equal(after.members.find((m) => m.id === benched.id).slot, 0);
  assert.equal(after.members.find((m) => m.id === fallen.id).box, dead, "the fallen stay where they were put");
  assert.deepEqual(plan.added, [lost.name]);
  assert.deepEqual(plan.missing, ["Only here"]);
  assert(by(after, "Only here"));
  assert.deepEqual([after.trainer.money, after.trainer.notes], ["37414", "Mine"]);
  assert.equal(after.journal.filter((e) => e.kind === "win").length, 8);
  assert.equal(new Set(after.members.filter((m) => m.slot).map((m) => m.slot)).size, 6);
  assert.equal(decodeSave(encodeSave(after)).members.length, after.members.length);

  // One undo takes all of it back.
  const back = reversed(after, inverse(run, after, change));
  assert.deepEqual({ ...back, activity: [] }, { ...run, activity: [] });
  // Someone else's edit to the same field stops it. One to another field doesn't.
  const edit = (field, value) => changedRun(run, { id: crypto.randomUUID(), runId: run.id, member: first.id, field, value, base: "" });
  assert.equal(conflicts(edit("level", 21), change), true);
  assert.equal(conflicts(edit("notes", "Hi"), change), false);
});

test("runs made by hand match by nickname, meeting place or family, never against other IVs", () => {
  const member = (species, name, details, slot = 0) => ({ id: crypto.randomUUID(), species, name, level: 9, slot, ...(details && { details }) });
  const make = (members) => ({ action: "create", id: crypto.randomUUID(), title: "Mine", game: "emerald", copy: { members, activity: [], journal: [] } });
  const iv = (n) => Object.fromEntries(["HP", "Atk", "Def", "SpA", "SpD", "Spe"].map((s) => [s + " IV", String(n)]));
  const run = createRun(make([member("Zigzagoon", "Zig"), member("Zigzagoon", "Zag"), member("Ralts", "Ralts", { met: "Route 102", metLevel: "4" }), member("Taillow", "Taillow"), member("Wurmple", "Wurmple", iv(3))]));
  const save = make([
    member("Linoone", "Zag", iv(9)),
    member("Kirlia", "Kirlia", { met: "Route 102", metLevel: "4" }),
    member("Ralts", "Ralts", { met: "Route 102", metLevel: "5" }),
    member("Swellow", "Swellow"),
    member("Wurmple", "Wurmple", iv(8)),
  ]);
  const { plan, after } = update(run, save);
  assert.equal(by(after, "Zag").species, "Linoone");
  assert.equal(by(after, "Zig").species, "Zigzagoon");
  assert.equal(after.members.find((m) => m.id === run.members[2].id).species, "Kirlia");
  assert.equal(after.members.find((m) => m.id === run.members[3].id).name, "Swellow");
  assert.deepEqual(plan.added.toSorted(), ["Ralts", "Wurmple"]);
  assert.deepEqual(plan.missing.toSorted(), ["Wurmple", "Zig"]);
});

test("save previews distinguish move changes from sorting and historical spellings", async () => {
  const save = (await open("ruby")).read().change;
  const [order, spelling, swap, several, removed] = save.copy.members;
  const set = (m, moves) => Object.assign(m.details, { move1: moves[0], move2: moves[1], move3: moves[2], move4: moves[3] });
  set(order, ["Recover", "Rain Dance", "Surf", "Ice Beam"]);
  set(spelling, ["Double Slap", "Feint Attack", "High Jump Kick", "Sand Attack"]);
  set(swap, ["Retaliate", "Payback", "Chip Away", "Swagger"]);
  set(several, ["Gust", "Roost", "Air Cutter", "Taunt"]);
  set(removed, ["Tackle", "Growl", "Cut", "Surf"]);
  const run = createRun(save);
  set(run.members[0], ["Surf", "Recover", "Ice Beam", "Rain Dance"]);
  set(run.members[1], ["DoubleSlap", "Faint Attack", "Hi Jump Kick", "Sand-Attack"]);
  set(run.members[2], ["Payback", "Chip Away", "Brick Break", "Swagger"]);
  set(run.members[3], ["Gust", "Growl", "Leer", "Quick Attack"]);
  run.members[4].details.extraMoves = "Fly";
  const { plan, after } = update(run, save);
  const diff = (member) => plan.changed.find((c) => c.id === member.id);
  for (const member of [order, spelling]) {
    assert.deepEqual(diff(member).changes, ["details"]);
    assert.deepEqual(diff(member).moves, { learned: [], forgotten: [] });
  }
  assert.deepEqual(diff(swap).moves, { learned: ["Retaliate"], forgotten: ["Brick Break"] });
  assert.deepEqual(diff(several).moves, { learned: ["Roost", "Air Cutter", "Taunt"], forgotten: ["Growl", "Leer", "Quick Attack"] });
  assert.deepEqual(diff(removed).moves, { learned: [], forgotten: ["Fly"] });
  assert.equal(after.members[0].details.move1, "Recover");
  assert.equal(after.members[1].details.move2, "Feint Attack");
  assert.equal(planUpdate(after, save).parts, undefined);
});

test("strict runs leave out what their game doesn't allow", async () => {
  const save = (await open("ruby")).read().change;
  const run = { ...createRun(save), strict: true };
  run.members = run.members.map((m, i) => (i ? m : { ...m, level: 5 }));
  const newer = structuredClone(save);
  newer.copy.members[0].details.move1 = "Moonblast";
  const { plan, after } = update(run, newer);
  assert.ok(!plan.changed.some((c) => c.moves?.learned.includes("Moonblast")));
  assert.equal(after.members[0].level, 60);
  assert.notEqual(after.members[0].details.move1, "Moonblast");
  const row = plan.excluded.find(row => row.member === run.members[0].id);
  assert.equal(row.fields.move1, "Moonblast");
  assert.ok(!JSON.stringify(plan.parts).includes("Moonblast"));
});

test("malformed updates are refused", async () => {
  const run = createRun((await open("yellow")).read().change);
  const { id } = run.members[0];
  const good = { action: "update", id: crypto.randomUUID(), runId: run.id, members: [{ id, values: { level: 9 }, base: "" }] };
  assert.equal(validChange(good), true);
  for (const bad of [
    { members: [] }, { members: [null] }, { members: "x" },
    { members: [{ id, values: {}, base: "" }] },
    { members: [{ id, values: { level: 0 }, base: "" }] },
    { members: [{ id, values: { nope: "1" }, base: "" }] },
    { members: [{ id, values: { linkedTo: "x" }, base: "" }] },
    { members: [{ id, values: { level: 9, name: "A" }, base: "" }] },
    { members: [good.members[0], good.members[0]] },
    { added: [{ id: "x", species: "Pidgey", name: "P", level: 1, slot: 0 }], members: undefined },
    { trainer: [{ key: "nope", value: "1", base: "" }] },
    { entries: [{ id: crypto.randomUUID(), step: "Nowhere", kind: "death", deaths: [id] }] },
  ]) assert.equal(!!validChange({ ...good, ...bad }), false, JSON.stringify(bad));
  const clash = { ...good, members: [{ id, values: { slot: run.members[1].slot }, base: "" }] };
  assert.equal(conflicts(run, clash), true);
  const nowhere = { ...good, members: [{ id, values: { slot: crypto.randomUUID() }, base: "" }] };
  assert.equal(conflicts(run, nowhere), true);
});
