import test from "node:test";
import assert from "node:assert/strict";
import { newRun, randomize } from "../src/api.ts";
import { games } from "../src/games.ts";
import { createRun } from "../src/library.ts";
import { canRerollRules, draw, eligible, gameChoices, randomizer, rolledRules } from "../src/randomize.ts";
import { classicRules, customRules, validRules } from "../src/rulesets.ts";
import { decodeSave, encodeSave } from "../src/save.ts";

const { defaults, extras, unavailable } = randomizer;

test("each game can roll every supported rule count and start an empty guided run", () => {
  assert.deepEqual(defaults.games, Object.keys(games).filter((id) => !games[id].hack));
  for (const game of Object.keys(games)) {
    const available = Object.keys(extras).filter((key) => !unavailable[key]?.includes(game));
    for (let count = 0; count <= available.length; count++) {
      const roll = draw({ ...defaults, games: [game], count });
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
  const options = { ...defaults, games: ["gold", "red", "crystal"], count: 2, always: ["dupes"], never: ["nicknames"] };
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
  assert.ok(!canRerollRules({ ...options, count: 1 }, "gold"));
  assert.deepEqual(eligible({ ...options, always: ["shiny", "set"], games: ["red", "gold", "xd", "legends-arceus"] }), ["gold"]);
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
