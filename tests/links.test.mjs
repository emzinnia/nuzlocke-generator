import { test } from "node:test";
import assert from "node:assert/strict";
import { createRun, changedRun, validChange } from "../src/library.ts";
import { inverse, reversed } from "../src/reverse.ts";
import { command, importRun } from "../src/api.ts";
import { encodeSave } from "../src/save.ts";
import {
  areaNote, candidates, describePairs, describePrompts, duoFallen, duoRows, duoSwapped, linkTo, losses, pairs, partnerOf, partyBeside, prompts, withPartnerNames,
} from "../src/links.ts";

const id = () => crypto.randomUUID();
function run(...catches) {
  let next = createRun({
    action: "create", id: id(), title: "Run", game: "red",
    copy: { members: [], activity: [], journal: [], boxes: [{ id: "0", name: "Box 1" }] },
  });
  for (const [step, species, name] of catches) {
    const entry = { id: id(), kind: "catch", step, species, level: 5, method: "Grass" };
    next = changedRun(next, { action: "log", id: entry.id, runId: next.id, entry });
    next.members.at(-1).name = name;
  }
  return next;
}
const link = (r, i, other, j) => {
  const edit = command(r, {
    action: "set", member: r.members[i].id, field: "linkedTo",
    value: other.members[j].name, link: linkTo(other, other.members[j]),
  });
  return [changedRun(r, edit), edit];
};
const bury = (r, i, name = "Dead") =>
  changedRun(r, command(r, { action: "box", name, assign: r.members[i].id }));

const mine = () => run(["Route 1", "Pidgey", "Pip"], ["Route 22", "Spearow", "Kite"]);
const theirs = () => run(["Viridian Forest", "Caterpie", "Spike"], ["Route 1", "Rattata", "Biscuit"]);

test("one edit links a name and its Pokémon, and one undo removes both", () => {
  const a = mine(), b = theirs();
  const [linked, edit] = link(a, 0, b, 1);
  assert.deepEqual(linked.members[0].details, { linkedTo: "Biscuit", linkedId: linkTo(b, b.members[1]) });
  assert.equal(reversed(linked, inverse(a, linked, edit)).members[0].details, undefined);
  // A typed name replaces the link, so the two can never disagree.
  const typed = changedRun(linked, command(linked, {
    action: "set", member: a.members[0].id, field: "linkedTo", value: "Someone",
  }));
  assert.deepEqual(typed.members[0].details, { linkedTo: "Someone" });
  for (const bad of [{ link: "nonsense" }, { field: "notes" }, { value: "" }])
    assert.ok(!validChange({ ...edit, ...bad }));
});

test("both players see a link that either one set, under the current nickname", () => {
  const b = theirs();
  const [a] = link(mine(), 0, b, 1);
  assert.equal(partnerOf(a, a.members[0], b).name, "Biscuit");
  assert.equal(partnerOf(b, b.members[1], a).name, "Pip");
  assert.equal(partnerOf(a, a.members[1], b), undefined);
  assert.equal(partnerOf(a, a.members[0], theirs()), undefined, "another run never matches");
  b.members[1] = { ...b.members[1], name: "Cookie" };
  assert.equal(withPartnerNames(a, b).members[0].details.linkedTo, "Cookie");
  assert.equal(a.members[0].details.linkedTo, "Biscuit");
});

test("suggestions put the same area first and linked Pokémon last", () => {
  const a = mine(), b = theirs();
  assert.deepEqual(
    candidates(a, a.members[0], b).map((c) => [c.partner.name, c.area]),
    [["Biscuit", "Route 1"], ["Spike", undefined]],
  );
  const [linked] = link(a, 0, b, 1);
  assert.deepEqual(candidates(linked, a.members[1], b).map((c) => c.partner.name), ["Spike", "Biscuit"]);
});

test("a loss waits for the living partner, and undoing it clears the prompt", () => {
  const b = theirs();
  const [a] = link(mine(), 0, b, 1);
  assert.deepEqual(losses(b, a), []);
  const entry = { id: id(), kind: "win", step: "Brock", deaths: [a.members[0].id] };
  const died = changedRun(a, { action: "log", id: entry.id, runId: a.id, entry });
  assert.deepEqual(losses(b, died).map((p) => [p.member.name, p.partner.name, p.step]), [["Biscuit", "Pip", "Brock"]]);
  assert.deepEqual(losses(died, b), [], "the player who lost first has nothing to match");
  assert.equal(describePairs(b, died)[0].status, "match-loss");
  assert.equal(describePairs(died, b)[0].status, "partner-to-match");
  const matched = bury(b, 1);
  assert.deepEqual(losses(matched, died), []);
  assert.equal(describePairs(matched, died)[0].status, "lost");
  assert.deepEqual(losses(b, a), []);
});

test("partners share a column, and a lost partner keeps its place", () => {
  const b = theirs();
  const [a] = link(mine(), 0, b, 1);
  assert.deepEqual(partyBeside(a, b).map((m) => m?.name), ["Biscuit", "Spike", undefined, undefined, undefined, undefined]);
  assert.equal(partyBeside(a, bury(b, 1))[0].name, "Biscuit");
  assert.ok(!partyBeside(a, bury(b, 0)).some((m) => m?.name === "Spike"));
});

test("links survive a save file and a strict run", () => {
  const b = theirs();
  const [a] = link({ ...mine(), strict: true }, 0, b, 1);
  const copy = createRun(importRun(encodeSave(a)));
  assert.deepEqual(copy.members[0].details, a.members[0].details);
});

test("the image pairs partners in rows and keeps a lost partner facing the living one", () => {
  const b = theirs();
  const [a] = link(mine(), 0, b, 1);
  const names = (rows) => rows.map((r) => [r.mine?.name, r.theirs?.name, r.linked]);
  assert.deepEqual(names(duoRows(a, b)), [["Pip", "Biscuit", true], ["Kite", "Spike", false]]);
  // The other player gets the same pairs from their side.
  assert.deepEqual(names(duoRows(b, a)), [["Spike", "Kite", false], ["Biscuit", "Pip", true]]);
  const lost = bury(b, 1);
  assert.deepEqual(names(duoRows(a, lost))[0], ["Pip", "Biscuit", true]);
  const both = bury(a, 0);
  assert.deepEqual(names(duoRows(both, lost)), [[undefined, "Spike", false], ["Kite", undefined, false]]);
  assert.deepEqual(duoFallen(both, lost, new Set()).map((l) => l.map((m) => m.name)), [["Pip"], ["Biscuit"]]);
  const hidden = { ...b, members: b.members.map((m) => ({ ...m, details: { hidden: "1" } })) };
  assert.ok(duoRows(a, hidden).every((r) => !r.theirs));
});

test("a full party is never pushed out of the image by a loss", () => {
  const routes = ["Route 1", "Route 22", "Route 3", "Route 4", "Route 24", "Route 25", "Route 6"];
  const many = (n) => run(...routes.slice(0, n).map((r, i) => [r, "Pidgey", "P" + i]));
  let b = many(6);
  const [a] = link(many(6), 0, b, 0);
  b = bury(b, 0);
  const entry = { id: id(), kind: "catch", step: "Route 6", species: "Oddish", level: 13, method: "Grass" };
  b = changedRun(b, { action: "log", id: entry.id, runId: b.id, entry });
  const rows = duoRows(a, b);
  assert.equal(rows.length, 6);
  assert.equal(new Set(rows.map((r) => r.theirs.id)).size, 6);
  assert.ok(rows.every((r) => r.theirs.slot), "all six living Pokémon are shown");
});

test("Black takes the black side, and the layout is a valid shared style", () => {
  const as = (game, more) => ({ ...mine(), game, ...more });
  assert.ok(duoSwapped(as("white"), as("black")));
  assert.ok(duoSwapped(as("white-2"), as("black-2")));
  assert.ok(!duoSwapped(as("black"), as("white")));
  assert.ok(!duoSwapped(as("red"), as("blue")));
  const styled = (layout) => command(mine(), { action: "style", style: { layout } });
  assert.ok(validChange(styled("Soul Link")));
  assert.throws(() => styled("Versus"));
});

const set = (r, i, field, value) =>
  changedRun(r, command(r, { action: "set", member: r.members[i].id, field, value }));
const log = (r, entry) => {
  const e = { id: id(), ...entry };
  return changedRun(r, { action: "log", id: e.id, runId: r.id, entry: e });
};
const soul = (r, clauses) => ({
  ...r, rules: { enabled: [], notes: "", preset: { name: "Soul Link", clauses } },
});
const asks = (a, b) => prompts(a, b).map((p) => [p.kind, p.member?.name ?? p.type]);

test("catches from the same area link by themselves until a player says otherwise", () => {
  const a = mine(), b = theirs();
  assert.equal(partnerOf(a, a.members[0], b).name, "Biscuit");
  assert.equal(partnerOf(b, b.members[1], a).name, "Pip");
  assert.equal(partnerOf(a, a.members[1], b), undefined);
  assert.equal(a.members[0].details, undefined, "nothing is written to either run");
  // Later catches in the same area don't take over the pair.
  const extra = log(b, { kind: "catch", step: "Route 1", species: "Pidgey", level: 3, method: "Grass" });
  assert.equal(partnerOf(a, a.members[0], extra).name, "Biscuit");
  // Clearing the link on either side holds, and undoing that brings it back.
  const edit = command(b, { action: "set", member: b.members[1].id, field: "linkedTo", value: "" });
  const cleared = changedRun(b, edit);
  for (const [x, y] of [[a, cleared], [cleared, a]]) assert.deepEqual(pairs(x, y), []);
  assert.equal(pairs(a, reversed(cleared, inverse(b, cleared, edit))).length, 1);
  // A typed name or a different choice also wins.
  assert.deepEqual(pairs(set(a, 0, "linkedTo", "Someone"), b), []);
  const [chosen] = link(a, 1, b, 1);
  assert.deepEqual(pairs(chosen, b).map((p) => [p.member.name, p.partner.name]), [["Kite", "Biscuit"]]);
  assert.deepEqual(pairs(b, chosen).map((p) => [p.member.name, p.partner.name]), [["Biscuit", "Kite"]]);
});

test("a missed encounter asks the partner to box theirs", () => {
  const a = mine();
  const b = log(theirs(), { kind: "miss", step: "Route 22" });
  assert.deepEqual(asks(a, b), [["missed", "Kite"]]);
  assert.deepEqual(asks(b, a), []);
  assert.deepEqual(asks(set(a, 1, "slot", 0), b), [], "boxed is enough");
  assert.deepEqual(asks(link(a, 1, b, 0)[0], b), [], "a pair made by hand counts");
  assert.deepEqual(asks(soul(a, [1, 3, 4]), b), [], "the ruleset's checkbox turns it off");
  assert.deepEqual(areaNote(run(), b, "Route 22"), { missed: true });
});

test("pairs are asked to move together, from both sides", () => {
  const a = mine(), b = theirs();
  const boxed = set(b, 1, "slot", 0);
  assert.deepEqual(asks(a, boxed), [["box", "Pip"]]);
  assert.deepEqual(asks(boxed, a), [["party", "Biscuit"]]);
  assert.deepEqual(asks(set(a, 0, "slot", 0), boxed), []);
  assert.deepEqual(asks(soul(a, [2, 3]), boxed), []);
  // A death is its own prompt.
  assert.deepEqual(asks(a, bury(b, 1)), [["loss", "Pip"]]);
  assert.deepEqual(describePrompts(a, boxed), [
    { id: `box:${a.members[0].id}:${b.members[1].id}`, kind: "box", member: a.members[0].id, partner: b.members[1].id },
  ]);
});

test("the optional type rule finds repeats across both parties and inside a pair", () => {
  const a = soul(mine(), [2, 3, 4, 5]), b = theirs();
  const [normal] = prompts(a, b);
  assert.equal(normal.type, "Normal");
  assert.deepEqual([normal.members, normal.partners].map((l) => l.map((m) => m.name)), [["Pip", "Kite"], ["Biscuit"]]);
  assert.deepEqual(asks(mine(), b), [], "off unless chosen");
  // Boxed together, the pair still can't be used, so it stays listed.
  const boxed = set(set(a, 0, "slot", 0), 1, "slot", 0);
  assert.deepEqual(prompts(boxed, set(b, 1, "slot", 0)).map((p) => p.members.map((m) => m.name)), [["Pip"]]);
  // A corrected type is respected, and a catch is steered away beforehand.
  assert.deepEqual(asks(set(set(a, 0, "type1", "Flying"), 1, "type1", "Dark"), b), []);
  assert.equal(areaNote(soul(run(), [5]), b, "Route 1").avoid, "Normal");
  assert.equal(areaNote(run(), b, "Route 1").avoid, undefined);
});
