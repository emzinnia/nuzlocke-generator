import { test } from "node:test";
import assert from "node:assert/strict";
import { command, newRun } from "../src/api.ts";
import { createRun, changedRun } from "../src/library.ts";
import { decodeSave, encodeSave } from "../src/save.ts";
import { linkOptions, streamEvents } from "../src/tracking/connection.ts";
import { gameTracker } from "../src/tracking/controller.ts";
import { readLive } from "../src/tracking/frame.ts";
import { pokelink, souldew } from "../src/tracking/sources.ts";

const run = () => createRun(newRun({ game: "black", starter: "Oshawott", guided: true }));
const starter = { key: "a", species: "Oshawott", level: 15, hp: 41, maxHp: 41 };
const pip = { key: "b", species: "Pidove", name: "Pip", level: 14, hp: 34, maxHp: 34, area: "Route 3", metLevel: 10 };
const frame = { game: "black", party: [starter, pip], location: "Nacrene City" };
const live = (options = {}) => {
  const view = { run: run() };
  const changes = new EventTarget();
  const { api } = gameTracker(() => view, {
    change(edit) { view.run = changedRun(view.run, edit); changes.dispatchEvent(new Event("change")); return true; },
  }, changes, false);
  api.configure(options);
  api.startLive({ source: "custom" });
  return { t: api, view };
};

test("frames bind identity through party swaps, status changes and evolution, including missed encounters and a chosen battle", () => {
  const { t, view } = live();
  const start = t.push({ ...frame, badges: 1 }).pending;
  assert.deepEqual(start.battles, ["Cilan"]);
  t.apply(start.id);
  const member = view.run.members.find((m) => m.name === "Pip");
  assert.equal(view.run.journal.find((e) => e.step === "Route 3").id, member.id);
  const next = { ...frame, party: [{ ...pip, hp: 0, dead: true, cause: "Watchog" }, { ...starter, level: 17, species: "Dewott" }], missed: ["Route 2"], badges: 2 };
  const { pending } = t.push(next);
  assert.deepEqual(pending.battles, ["Lenora"]);
  assert.equal(pending.candidates[0].member, member.id);
  assert.equal(pending.candidates[0].cause, "Watchog");
  t.apply(pending.id, [{ member: member.id, cause: "Watchog", step: "Lenora" }]);
  assert(view.run.journal.some((e) => e.kind === "miss" && e.step === "Route 2"));
  const won = view.run.journal.at(-1);
  assert.deepEqual(won.deaths, [member.id]);
  assert.equal(won.team, undefined);
  assert.equal(decodeSave(encodeSave(view.run)).journal.at(-1).causes[member.id], "Watchog");
  assert.equal(view.run.members[0].species, "Dewott");
  assert.equal(t.push(next).pending, undefined);
  t.push({ ...next, party: [next.party[1], pip] });
  assert.equal(view.run.members.find((m) => m.id === member.id).slot, 0);
  assert.equal(view.run.journal.flatMap((e) => e.deaths ?? []).length, 1);
});

test("automatic mode requires a confirmed transition, stops at wipes and never duplicates death notifications", () => {
  const { t, view } = live({ deaths: "automatic" });
  const zero = { ...pip, hp: 0 };
  const first = t.push({ ...frame, party: [starter, zero] }).pending;
  assert.equal(first.candidates[0].confirmed, false);
  t.apply(first.id);
  assert.equal(t.state().losses, 0);
  t.push(frame);
  t.push({ ...frame, party: [starter, zero] });
  assert.equal(t.state().losses, 1);
  t.push({ ...frame, party: [starter, { ...zero, dead: true }] });
  assert.equal(t.state().losses, 1);
  const wipe = t.push({ ...frame, party: [{ ...starter, hp: 0 }, zero], wipe: true }).pending;
  assert.equal(wipe.candidates.length, 1);
  assert(wipe.warnings.some((w) => w.includes("wipe")));
  assert.equal(view.run.members.filter((m) => m.slot).length, 1);
  const { t: manual } = live({ deaths: "manual" });
  manual.apply(manual.push(frame).pending.id);
  assert.equal(manual.push({ ...frame, party: [starter, zero] }).pending, undefined);
  assert.equal(manual.state().losses, 0);
});

test("a faint and heal during review survive the queue, with a detached event subscription", async () => {
  const { t, view } = live();
  const events = [];
  const stop = t.subscribe((snapshot) => { events.push(snapshot.pending?.id); if (snapshot.pending) snapshot.pending.command.deaths.push({}); });
  const before = t.push(frame);
  t.push({ ...frame, party: [starter, { ...pip, hp: 0 }] });
  t.push(frame);
  t.apply(before.pending.id);
  await new Promise((resolve) => setImmediate(resolve));
  const pending = t.state().pending;
  assert(pending.candidates[0].confirmed);
  t.apply(pending.id, [{ member: pending.candidates[0].member }]);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(t.state().losses, 1);
  assert.equal(view.run.members.filter((m) => m.slot).length, 1);
  stop();
  assert(events.includes(pending.id));
});

test("sources parse only the selected player, never the partner, and preserve the reported cause", () => {
  const mon = { key: "b", slot: "p2", name: "Pidove", nickname: "Pip", level: 14, hp: 0, maxHp: 34, area: "route-3", areaName: "Route 3" };
  const source = { api: 1, run: { id: "abcd1234", gen: 5, game: { name: "Pokémon Black" } },
    players: [{ slot: "p1", name: "Alex", party: [] }, { slot: "p2", name: "Sam", party: [mon], location: { name: "Nacrene City", battle: { name: "Watchog" } } }],
    encounters: [{ area: "route-3", name: "Route 3", results: { p2: { level: 10, outcome: "caught" } } }],
    graveyard: [{ area: "route-3", name: "Route 3", killer: { name: "Watchog" }, members: { p2: mon } }],
  };
  const chosen = souldew(source, run(), { source: "souldew", player: "p2" });
  assert.equal(chosen.label, "Sam");
  assert.equal(chosen.frame.party[0].metLevel, 10);
  assert.equal(chosen.frame.party[0].cause, "Watchog");
  assert.equal(chosen.frame.opponent, "Watchog");
  assert.equal(chosen.frame.bench.length, 0);
  const parse = pokelink(run(), { source: "pokelink", player: "Sam" });
  const row = { pid: 50, speciesName: "Pidove", nickname: "Pip", level: 14, hp: { current: 34, max: 34 }, move1: { name: "Gust" } };
  const info = parse("client:players:list", [{ username: "Alex" }, { username: "Sam", party: [{ slotId: 1, pokemon: row }], trainer: { badges: [{ value: 1 }, { value: 0 }] } }]);
  assert.deepEqual(info.frame.badges, [1]);
  assert.equal(info.frame.party[0].moves[0], "Gust");
  assert.equal(parse("player:party:death", { username: "Alex", pokemon: row }), undefined);
  assert(parse("player:party:death", { username: "Sam", pokemon: row }).frame.party[0].dead);
});

test("malformed frames, wrong games, ambiguous keys and external addresses are rejected", () => {
  for (const bad of [{ party: [] }, { party: [pip, pip] }, { game: "white" }, { party: [{ ...pip, hp: 55 }] }, { badges: -1 }, { token: "no" }])
    assert.throws(() => readLive(run(), { frame: { ...frame, ...bad } }), (e) => e.status >= 400);
  for (const bad of [{ source: "souldew", url: "https://example.com" }, { source: "souldew", run: "../../" }, { source: "other" }, { source: "pokelink", port: -1 }])
    assert.throws(() => linkOptions(bad));
});

test("souldew’s event stream accepts split UTF-8 and CRLF without treating one state as several deaths", async () => {
  const bytes = new TextEncoder().encode('event: faint\ndata: {}\n\nevent: state\r\ndata: {"label":"Pokémon"}\r\n\r\n');
  const stream = new ReadableStream({ start(c) { for (const value of bytes) c.enqueue(Uint8Array.of(value)); c.close(); } });
  const events = [];
  await streamEvents(stream, (event, data) => events.push([event, data.label]));
  assert.deepEqual(events, [["state", "Pokémon"]]);
});
