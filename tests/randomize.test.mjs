import test from "node:test";
import assert from "node:assert/strict";
import { newRun, randomize } from "../src/api.ts";
import { games } from "../src/games.ts";
import { createRun } from "../src/library.ts";
import { bothChoices, canRerollRules, draw, eligible, gameChoices, randomizer, rolledRules } from "../src/randomize.ts";
import { classicRules, customRules, validRules } from "../src/rulesets.ts";
import { decodeSave, encodeSave } from "../src/save.ts";

const { defaults, extras, unavailable, groups } = randomizer;

test("every extra appears in exactly one group and the largest draw fits a portable save", () => {
  const keys = Object.keys(extras);
  assert.equal(keys.length, 24);
  assert.deepEqual(Object.values(groups).flat().sort(), keys.sort());
  assert.equal(new Set(Object.values(extras)).size, keys.length);
  const { setup } = randomize({ games: ["emerald"], min: keys.length, max: keys.length });
  const restored = decodeSave(encodeSave(createRun(newRun(setup))));
  assert.deepEqual(restored.rules, setup.rules);
  assert.ok(restored.rules.notes.includes(extras.callTheShot));
  assert.ok(restored.rules.notes.includes(extras.oneBall));
});

test("each game can roll every supported rule count and start an empty guided run", () => {
  assert.deepEqual(defaults.games, Object.keys(games).filter((id) => !games[id].hack));
  for (const game of Object.keys(games)) {
    const available = Object.keys(extras).filter((key) => !unavailable[key]?.includes(game));
    for (let count = 0; count <= available.length; count++) {
      const { roll } = randomize({ games: [game], min: count, max: count });
      assert.equal(roll.game, game);
      assert.equal(roll.extras.length, count);
      assert.equal(new Set(roll.extras).size, count);
      assert.ok(roll.extras.every((key) => available.includes(key)));
      const rules = rolledRules(roll);
      assert.deepEqual(rules.enabled.slice(0, 2), ["first", "faint"]);
      assert.equal(rules.enabled.length + customRules(rules).length, count + 2);
      assert.ok(validRules(rules));
    }
    const { setup: preview } = randomize({ games: [game], count: available.length });
    const run = createRun(newRun(preview));
    assert.equal(run.game, game);
    assert.deepEqual(run.members, []);
    assert.deepEqual(run.journal, []);
    assert.deepEqual(decodeSave(encodeSave(run)).rules, preview.rules);
  }
});

test("rerolls preserve the requested half and avoid a repeat even when chance picks it again", (t) => {
  t.mock.method(Math, "random", () => 0);
  const options = { games: ["gold", "red", "crystal"], min: 2, max: 2, always: ["dupes"], never: ["nicknames"] };
  const first = draw(options);
  assert.deepEqual(first, { game: "gold", extras: ["dupes", "shiny"] });
  assert.deepEqual(gameChoices(options, first), ["crystal"]);
  assert.deepEqual(draw(options, first, "game"), { ...first, game: "crystal" });
  const rules = draw(options, first, "rules");
  assert.equal(rules.game, first.game);
  assert.deepEqual(rules.extras, ["dupes", "caps"]);
  const both = draw(options, first);
  assert.equal(both.game, "red");
  assert.deepEqual(both.extras, ["dupes", "caps"]);
  assert.deepEqual(first, { game: "gold", extras: ["dupes", "shiny"] });
  assert.ok(canRerollRules(options, "gold"));
  assert.ok(!canRerollRules({ ...options, min: 1, max: 1 }, "gold"));
  assert.deepEqual(eligible({ ...options, always: ["shiny", "set"], games: ["red", "gold", "xd", "legends-arceus"] }), ["gold"]);
});

test("all counts in the range are reachable, with required rules inside the count", (t) => {
  let value = 0;
  t.mock.method(Math, "random", () => value);
  const options = { games: ["emerald", "ruby"], min: 1, max: 4, always: ["randomLead"], never: ["items"] };
  for (const n of [1, 2, 3, 4]) {
    value = (n - 1) / 4;
    const { roll } = randomize(options);
    assert.equal(roll.extras.length, n);
    assert.ok(roll.extras.includes("randomLead"));
    assert.ok(!roll.extras.includes("items"));
    const { roll: other } = randomize({ ...options, previous: roll, reroll: "game" });
    assert.notEqual(other.game, roll.game);
    assert.deepEqual(other.extras, roll.extras);
    const { roll: rules } = randomize({ ...options, previous: roll, reroll: "rules" });
    assert.equal(rules.game, roll.game);
    assert.notDeepEqual(rules.extras, roll.extras);
  }
  assert.deepEqual(randomize({ min: 0, max: 0 }), randomize({ count: 0 }));
});

test("a range can alternate between no extras and the only optional rule", (t) => {
  t.mock.method(Math, "random", () => 0);
  const options = {
    games: ["red", "gold", "blue"], min: 0, max: 1, always: [],
    never: Object.keys(extras).filter((key) => key !== "shiny"),
  };
  assert.deepEqual(eligible(options), options.games);
  assert.deepEqual(eligible({ ...options, min: 1 }), ["gold"]);
  assert.ok(!canRerollRules(options, "red"));
  assert.ok(canRerollRules(options, "gold"));
  const first = draw(options);
  assert.deepEqual(first, { game: "red", extras: [] });
  assert.deepEqual(bothChoices(options, first), ["gold"]);
  const second = draw(options, first);
  assert.deepEqual(second, { game: "gold", extras: ["shiny"] });
  assert.deepEqual(draw(options, second, "rules"), { game: "gold", extras: [] });
  assert.deepEqual(draw(options, second, "game"), second);
});

test("game-specific limits narrow the top of a range without lowering its minimum", (t) => {
  t.mock.method(Math, "random", () => 0.999999);
  const all = Object.keys(extras).length;
  for (const game of Object.keys(games)) {
    const available = Object.keys(extras).filter((key) => !unavailable[key]?.includes(game));
    const { roll } = randomize({ games: [game], min: 0, max: all });
    assert.deepEqual(roll.extras, available);
    if (available.length < all) {
      assert.throws(() => randomize({ games: [game], min: available.length + 1, max: all }), { status: 422 });
    }
  }
  assert.equal(randomize({ games: ["gold", "yellow"], always: ["uniqueItems"] }).roll.game, "gold");
  assert.throws(() => randomize({ games: ["legends-arceus"], always: ["oneTM"] }), { status: 422 });
});

test("fixed choices are stable and drawn rules are detached from shared defaults", () => {
  const options = { games: ["yellow"], always: ["nicknames", "dupes"], count: 2 };
  const { setup: preview } = randomize(options);
  assert.deepEqual(preview.rules, classicRules);
  preview.rules.enabled.length = 0;
  assert.deepEqual(randomize(options).setup.rules.enabled, ["first", "faint", "nicknames", "dupes"]);
  assert.deepEqual(randomize({ count: 0 }).setup.rules, { enabled: ["first", "faint"], notes: "" });
  assert.equal(randomize({ games: ["red", "gold"], always: ["shiny"] }).setup.game, "gold");
  assert.equal(randomize({ games: ["odyssey", "odyssey-picnic"], always: ["caps"] }).setup.game, "odyssey");
  assert.throws(() => randomize({ games: ["odyssey-picnic"], always: ["caps"] }), { status: 422 });
  assert.throws(() => randomize({ games: Array(1) }), { status: 422 });
  assert.throws(() => randomize({ always: Array(1) }), { status: 422 });
});
