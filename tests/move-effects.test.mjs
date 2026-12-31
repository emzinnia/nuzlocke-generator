import { test } from "node:test";
import assert from "node:assert/strict";
import { loadEngine } from "../src/battle/engine.ts";
import { battleRules } from "../src/battle/generations.ts";
import { combatant, standing } from "../src/red/battle.ts";
import { playFight } from "../src/battle/fight.ts";

await Promise.all(["red", "crystal", "emerald", "platinum", "black", "x", "sun"].map(loadEngine));
const mon = (game, species, move = "Splash", level = 50, details = {}) =>
  standing(combatant({ species, level, details: { move1: move, ...details } }, false, battleRules(game)), {});
const wait = { move: null };
const mine = (move, result) => ({ party: { 0: { move, result } }, opponents: { 0: wait } });
const moveStep = (turn) => turn.steps.find((s) => s.side === "party");
const hit = (game, move, { result = "works", random, target = "Snorlax", species = "Mew", details, foe = wait, charge = false } = {}) => {
  const teams = { party: [mon(game, species, move, 40, details)], opponents: [mon(game, target)] };
  const turn = { party: { 0: { move, result } }, opponents: { 0: foe } };
  const { turns } = playFight(teams, {}, { turns: charge ? [mine(move), turn] : [turn] }, { random });
  const last = turns.at(-1);
  return { step: moveStep(last), user: last.after.party[0], foe: last.after.opponents[0], other: last.steps.find((s) => s.side === "opponents") };
};

test("Acid's chosen stat drop agrees with the game, even on a high critical hit", () => {
  for (const [game, stat, chance] of [["red", "Def", 33.2], ["crystal", "Def", 10], ["emerald", "Def", 10], ["platinum", "SpD", 10], ["black", "SpD", 10]]) {
    const { step, foe } = hit(game, "Acid", { result: ["high", "crit", "works"] });
    assert.deepEqual(step.extra, { text: "−1 " + stat + " to foe", chance }, game);
    const [strike] = step.strikes;
    assert.equal(strike.crit, true);
    assert.equal(strike.dealt, strike.max);
    assert.deepEqual(foe.boosts, { [stat]: -1 }, game);
  }
});

test("Psychic in Gen I lowers both sides of the same Special stat on subsequent hits", () => {
  const teams = { party: [mon("red", "Mew", "Psychic")], opponents: [mon("red", "Lapras", "Water Gun")] };
  const follow = (result) => playFight(teams, {}, { turns: [mine("Psychic", result), {
    party: { 0: { move: "Psychic" } }, opponents: { 0: { move: "Water Gun" } },
  }] }).turns;
  const [first, next] = follow("works");
  assert.deepEqual(moveStep(first).extra, { text: "−1 Spc to foe", chance: 33.2 });
  assert.deepEqual(next.before.opponents[0].boosts, { SpA: -1 });
  const damage = (turn, side) => turn.steps.find((s) => s.side === side).strikes[0].max;
  const plain = follow("average")[1];
  assert.ok(damage(next, "party") > damage(plain, "party"));
  assert.ok(damage(next, "opponents") < damage(plain, "opponents"));
  assert.deepEqual(hit("crystal", "Psychic").foe.boosts, { SpD: -1 });
});

test("the other Red and Blue stat drops become less likely in Gen II", () => {
  for (const [move, stat] of [["Aurora Beam", "Atk"], ["Bubble", "Spe"], ["BubbleBeam", "Spe"], ["Constrict", "Spe"]]) {
    for (const [game, chance] of [["red", 33.2], ["crystal", 10]]) {
      const { step, foe } = hit(game, move);
      assert.deepEqual(step.extra, { text: "−1 " + stat + " to foe", chance }, game + " " + move);
      assert.deepEqual(foe.boosts, { [stat]: -1 });
    }
  }
  const at = (roll) => hit("red", "Acid", { result: "average", random: () => roll / 256 }).foe.boosts.Def;
  assert.equal(at(84), -1);
  assert.equal(at(85), undefined);
});

test("status chances and the effect applied to survivors follow the battle generation", () => {
  for (const [move, status, before, after] of [["Poison Sting", "psn", 20, 30], ["Sludge", "psn", 40, 30], ["Thunder", "par", 10, 30], ["Fire Blast", "brn", 30, 10]]) {
    for (const [game, chance] of [["red", before], ["crystal", after]]) {
      const { step, foe } = hit(game, move);
      assert.equal(step.extra.chance, chance, game + " " + move);
      assert.equal(foe.status, status);
    }
  }
  for (const [game, chance] of [["emerald", 30], ["black-2", 30], ["x", 50]]) {
    const { step, foe } = hit(game, "Poison Fang");
    assert.deepEqual(step.extra, { text: "Badly poisoned", chance });
    assert.equal(foe.status, "tox");
    const drawn = hit(game, "Poison Fang", { result: "average", random: () => 0.4 });
    assert.equal(drawn.foe.status, chance === 30 ? undefined : "tox");
  }
});

test("flinching comes and goes, and forcing an old saved outcome can't add it back", () => {
  for (const [move, games] of [
    ["Rock Slide", [["red", 0], ["crystal", 30]]],
    ["Bite", [["red", 10], ["crystal", 30]]],
    ["Low Kick", [["red", 30], ["crystal", 30], ["emerald", 0]]],
    ["Sky Attack", [["red", 0], ["crystal", 0], ["emerald", 30]]],
    ["Waterfall", [["red", 0], ["crystal", 0], ["emerald", 0], ["platinum", 20]]],
  ]) {
    for (const [game, chance] of games) {
      const { step, other } = hit(game, move, { charge: move === "Sky Attack", foe: { move: "Tackle" } });
      assert.equal(step.strikes.length, 1, game + " " + move);
      assert.deepEqual(step.extra, chance ? { text: "Flinches", chance } : null);
      assert.equal(other.notes.some((note) => note.text === "flinches"), !!chance);
      assert.equal(other.strikes.length, chance ? 0 : 1);
    }
  }
});

test("two-turn moves keep their charge, and Skull Bash only raises Defense from Gen II", () => {
  for (const game of ["red", "crystal", "emerald"]) {
    for (const move of ["Skull Bash", "Sky Attack", "Razor Wind"]) {
      const { user, step } = hit(game, move);
      assert.equal(step.strikes.length, 0);
      assert.equal(user.charging.move, move);
      assert.equal(user.boosts.Def, move === "Skull Bash" && game !== "red" ? 1 : undefined);
    }
  }
});

test("Volt Tackle keeps its recoil before it gains paralysis, and confusion follows the game", () => {
  const early = hit("emerald", "Volt Tackle");
  assert.equal(early.step.extra, null);
  assert.equal(early.foe.status, undefined);
  assert.ok(early.user.hp < early.user.max);
  const later = hit("platinum", "Volt Tackle");
  assert.deepEqual(later.step.extra, { text: "Paralyzed", chance: 10 });
  assert.equal(later.foe.status, "par");
  for (const [game, move, chance] of [
    ["red", "Dizzy Punch", 0], ["crystal", "Dizzy Punch", 20],
    ["platinum", "Chatter", 31], ["black", "Chatter", 10], ["x", "Chatter", 100],
  ]) {
    const { step, foe } = hit(game, move, { species: move === "Chatter" ? "Chatot" : "Kangaskhan", result: chance === 100 ? "average" : "works" });
    assert.deepEqual(step.extra, chance && chance < 100 ? { text: "Confused", chance } : null);
    assert.equal(!!foe.marks?.CONFUSION, !!chance);
  }
  assert.equal(hit("platinum", "Chatter").step.extra, null);
  assert.equal(hit("black", "Chatter").foe.marks?.CONFUSION, undefined);
  const chatot = { species: "Chatot", details: { ability: "Serene Grace" } };
  assert.equal(hit("platinum", "Chatter", chatot).step.extra.chance, 31);
  assert.equal(hit("black", "Chatter", chatot).step.extra.chance, 20);
});

test("Gen I paralysis from damage respects the move's type, unlike Thunder Wave", () => {
  for (const [move, target] of [["Body Slam", "Snorlax"], ["Thunder", "Raichu"], ["Lick", "Gengar"]]) {
    const first = hit("red", move, { target });
    assert.equal(first.foe.status, undefined, move);
    assert.equal(first.step.extra, null, move);
    assert.equal(hit("crystal", move, { target }).foe.status, "par", move);
  }
  assert.equal(hit("red", "Thunder Wave", { target: "Raichu" }).foe.status, "par");
  assert.equal(hit("red", "Body Slam", { target: "Raichu" }).foe.status, "par");
});

test("Twineedle can poison Steel in Gen II only and checks both hits from Gen IV", () => {
  for (const [game, chance] of [["crystal", 20], ["emerald", 20], ["platinum", 36]]) {
    const { foe, step } = hit(game, "Twineedle", { target: "Steelix" });
    assert.equal(step.extra?.chance, game === "crystal" ? 20 : undefined);
    assert.equal(foe.status, game === "crystal" ? "psn" : undefined);
    assert.equal(hit(game, "Twineedle", { target: "Muk" }).foe.status, undefined);
    const drawn = hit(game, "Twineedle", { result: "average", random: () => 0.3 });
    assert.equal(drawn.step.extra.chance, chance);
    assert.equal(drawn.foe.status, chance === 36 ? "psn" : undefined);
  }
  const doubled = hit("platinum", "Twineedle", { result: "average", random: () => 0.65, details: { ability: "Serene Grace" } });
  assert.equal(doubled.step.extra.chance, 64);
  assert.equal(doubled.foe.status, undefined);
});

test("early computer opponents can fail to lower a stat even when the attack lands", () => {
  for (const [game, rate] of [["red", 24.9], ["crystal", 7.5], ["emerald", 10]]) {
    const teams = { party: [mon(game, "Snorlax")], opponents: [mon(game, "Mew", "Acid")] };
    const plan = { turns: [{ party: { 0: wait }, opponents: { 0: { move: "Acid", result: "average" } } }] };
    const [turn] = playFight(teams, {}, plan, { random: () => 0.08 }).turns;
    assert.equal(turn.steps.find((s) => s.side === "opponents").extra.chance, rate);
    assert.equal(turn.after.party[0].boosts.Def, rate > 8 ? -1 : undefined);
  }
});

test("Diamond Storm checks each target hit in Gen VI and checks once per move in Gen VII", () => {
  const spread = (game, move, result, second = wait) => {
    const teams = { party: [mon(game, "Mew", move)], opponents: [mon(game, "Snorlax"), mon(game, "Lapras")] };
    const plan = { turns: [{ party: { 0: { move, result } }, opponents: { 0: wait, 1: second } }] };
    let n = 0;
    const random = () => ++n % 2 ? 0.05 : 0.9;
    return playFight(teams, { double: true }, plan, { random }).turns[0];
  };
  for (const [game, stages] of [["x", 1], ["sun", 2]]) {
    const move = "Diamond Storm";
    assert.equal(hit(game, move).user.boosts.Def, stages);
    const both = spread(game, move, "works");
    assert.deepEqual(moveStep(both).extra, { chance: 50, text: game === "x" ? "+1 Def per target hit" : "+2 Def" });
    assert.equal(both.after.party[0].boosts.Def, 2);
    assert.equal(spread(game, move, "works", { move: "Protect" }).after.party[0].boosts.Def, stages);
    assert.equal(spread(game, move, "miss").after.party[0].boosts.Def, undefined);
    const draws = spread(game, move, "average").after.party[0].boosts.Def ?? 0;
    assert.equal(draws === 1, game === "x");
  }
  const acid = spread("emerald", "Acid", "average");
  assert.equal(acid.after.opponents.filter((b) => b.boosts.Def === -1).length, 1);
});

test("critical-hit moves and Focus Energy follow the handheld game's critical rates", () => {
  const crit = (game, move, draw, focus = false, item) => {
    const teams = { party: [mon(game, "Mew", move, 35, { item })], opponents: [mon(game, "Snorlax")] };
    const turns = [];
    if (focus) turns.push(mine("Focus Energy"));
    if (["Sky Attack", "Razor Wind"].includes(move)) turns.push(mine(move));
    turns.push(mine(move));
    const fight = playFight(teams, {}, { turns }, { random: () => draw });
    return moveStep(fight.turns.at(-1)).strikes[0].crit;
  };
  assert.equal(crit("red", "Tackle", 0.1), true);
  assert.equal(crit("red", "Tackle", 0.1, true), false);
  assert.equal(crit("red", "Slash", 0.5), true);
  assert.equal(crit("red", "Sky Attack", 0.3), false);
  assert.equal(crit("crystal", "Sky Attack", 0.1), false);
  assert.equal(crit("emerald", "Sky Attack", 0.1), true);
  assert.equal(crit("red", "Razor Wind", 0.3), false);
  assert.equal(crit("crystal", "Razor Wind", 0.2), true);
  assert.equal(crit("emerald", "Razor Wind", 0.1), false);
  assert.equal(crit("platinum", "Razor Wind", 0.1), true);
  for (const game of ["crystal", "emerald", "platinum", "black"]) {
    assert.equal(crit(game, "Slash", 0.4, true), false);
    assert.equal(crit(game, "Slash", 0.4, true, "Scope Lens"), true);
  }
});

test("Tri Attack starts in Gen II with three mutually exclusive statuses and respects later immunities", () => {
  assert.equal(hit("red", "Tri Attack").step.extra, null);
  for (const [target, result, early, later] of [
    ["Rapidash", "brn", "crystal", "emerald"],
    ["Dewgong", "frz", "crystal", "emerald"],
    ["Raichu", "par", "black", "x"],
  ]) {
    const options = { target, result: ["high", "crit", result] };
    const before = hit(early, "Tri Attack", options);
    assert.equal(before.step.extra.chance, 20);
    assert.deepEqual(before.step.extra.choices.map((c) => c.chance), [6.7, 6.7, 6.7]);
    assert.equal(before.step.strikes[0].crit, true);
    assert.equal(before.foe.status, result);
    const after = hit(later, "Tri Attack", options);
    assert.equal(after.step.extra.chance, 13.3);
    assert.equal(after.step.extra.choices.some((c) => c.result === result), false);
    assert.equal(after.foe.status, undefined);
  }
  assert.equal(hit("emerald", "Tri Attack", { target: "Gengar" }).step.extra, null);
  const grace = hit("platinum", "Tri Attack", { details: { ability: "Serene Grace" }, result: "average", random: () => 0.35 });
  assert.equal(grace.step.extra.chance, 40);
  assert.equal(grace.foe.status, "frz");
  const blocked = hit("black", "Tri Attack", { details: { ability: "Sheer Force" }, result: "brn" });
  assert.equal(blocked.step.extra, null);
  assert.equal(blocked.foe.status, undefined);
});

test("only Gen II Tri Attack can thaw a frozen target", () => {
  for (const game of ["crystal", "emerald"]) {
    const teams = { party: [mon(game, "Porygon", "Tri Attack")], opponents: [standing(mon(game, "Snorlax"), { status: "frz" })] };
    const [turn] = playFight(teams, {}, { turns: [mine("Tri Attack", "works")] }).turns;
    assert.deepEqual(moveStep(turn).extra, game === "crystal" ? { text: "Thaws foe", chance: 33.3 } : null);
    assert.equal(turn.after.opponents[0].status, game === "crystal" ? undefined : "frz");
  }
});

test("sunlight blocks a new freeze, including Tri Attack, unless the weather is suppressed", () => {
  const use = (game, move, details = {}) => {
    const teams = { party: [mon(game, "Porygon", move, 30)], opponents: [mon(game, "Snorlax", "Splash", 55, details)] };
    const plan = mine(move, move === "Tri Attack" ? "frz" : "works");
    return playFight(teams, { weather: "Sun" }, { turns: [plan] }).turns[0];
  };
  for (const game of ["crystal", "emerald", "black", "sword"]) {
    const turn = use(game, "Tri Attack");
    assert.deepEqual(moveStep(turn).extra.choices.map((c) => c.result), ["par", "brn"]);
    assert.equal(moveStep(turn).extra.chance, 13.3);
    assert.equal(turn.after.opponents[0].status, undefined);
    assert.equal(moveStep(use(game, "Ice Beam")).extra, null);
  }
  assert.equal(use("emerald", "Ice Beam", { ability: "Air Lock" }).after.opponents[0].status, "frz");
  assert.equal(use("sword", "Tri Attack", { item: "Utility Umbrella" }).after.opponents[0].status, "frz");
});

test("Fire Spin, Hidden Power Fire and Scald start thawing targets in different games", () => {
  for (const [move, games, self] of [
    ["Fire Spin", [["red", false], ["crystal", false], ["emerald", true]]],
    ["Flamethrower", [["red", true], ["crystal", true]]],
    ["Hidden Power Fire", [["crystal", false], ["emerald", false], ["platinum", true]]],
    ["Scald", [["black", false], ["x", true]], true],
    ["Steam Eruption", [["x", true]], true],
    ["Scorching Sands", [["sword", true]], true],
    ["Matcha Gotcha", [["scarlet", true]], true],
  ]) {
    for (const [game, thaws] of games) {
      const user = mon(game, "Mew", move, 30);
      const teams = { party: [self ? standing(user, { status: "frz" }) : user], opponents: [standing(mon(game, "Snorlax"), { status: "frz" })] };
      const [turn] = playFight(teams, {}, { turns: [mine(move, "average")] }).turns;
      const where = game + " " + move;
      assert.ok(moveStep(turn).strikes[0]?.dealt > 0, where);
      assert.equal(turn.after.party[0].status, undefined, where);
      assert.equal(turn.after.opponents[0].status, thaws ? undefined : "frz", where);
    }
  }
});

test("Secret Power follows the current terrain, even when it changes during the fight", () => {
  assert.equal(hit("emerald", "Secret Power").foe.status, "par");
  const teams = { party: [mon("sun", "Mew", "Secret Power", 25)], opponents: [mon("sun", "Snorlax")] };
  const use = mine("Secret Power", "works");
  const { turns } = playFight(teams, { terrain: "Misty" }, { turns: [use, mine("Psychic Terrain"), use, mine("Grassy Terrain"), use] });
  assert.deepEqual(moveStep(turns[0]).extra, { text: "−1 SpA to foe", chance: 30 });
  assert.deepEqual(moveStep(turns[2]).extra, { text: "−1 Spe to foe", chance: 30 });
  assert.deepEqual(turns[2].after.opponents[0].boosts, { SpA: -1, Spe: -1 });
  assert.equal(turns[4].after.opponents[0].status, "slp");
});

test("a guaranteed critical hit is reported even without a roll override in Let's Go", () => {
  assert.equal(hit("lets-go-pikachu", "Zippy Zap", { result: "average" }).step.strikes[0].crit, true);
});

test("Growth uses the sunlight in effect on its turn from Gen V, even in doubles", () => {
  const growth = (game, weather, details = {}, partner, setup = []) => {
    const party = [mon(game, "Venusaur", "Growth", 35, details)];
    if (partner) party.push(mon(game, "Golduck", "Splash", 40, { ability: partner }));
    const turns = [...setup, mine("Growth")].map((t) => ({ ...t, party: { ...t.party, 1: wait } }));
    const field = { weather, double: !!partner };
    const teams = { party, opponents: [mon(game, "Snorlax")] };
    return playFight(teams, field, { turns }).turns.at(-1).after.party[0].boosts;
  };
  const normal = { Atk: 1, SpA: 1 };
  const sunny = { Atk: 2, SpA: 2 };
  assert.deepEqual(growth("platinum", "Sun"), { SpA: 1 });
  assert.deepEqual(growth("black", "Rain"), normal);
  assert.deepEqual(growth("black", "Sun"), sunny);
  assert.deepEqual(growth("black", undefined, {}, null, [mine("Sunny Day")]), sunny);
  assert.deepEqual(growth("black", "Sun", {}, "Cloud Nine"), normal);
  assert.deepEqual(growth("x", "Harsh Sunshine"), sunny);
  assert.deepEqual(growth("sword", "Sun", { item: "Utility Umbrella" }), normal);
  assert.deepEqual(growth("black", "Sun", { ability: "Contrary" }), { Atk: -2, SpA: -2 });
});

test("guaranteed stat changes stay automatic across their generation boundaries", () => {
  for (const [move, early, later, side, before, after] of [
    ["Amnesia", "red", "crystal", "user", { SpA: 2 }, { SpD: 2 }],
    ["Stockpile", "emerald", "platinum", "user", {}, { Def: 1, SpD: 1 }],
    ["Charge", "emerald", "platinum", "user", {}, { SpD: 1 }],
    ["Tail Glow", "platinum", "black", "user", { SpA: 2 }, { SpA: 3 }],
    ["String Shot", "black", "x", "foe", { Spe: -1 }, { Spe: -2 }],
    ["Rapid Spin", "sun", "sword", "user", {}, { Spe: 1 }],
  ]) {
    for (const [game, expected] of [[early, before], [later, after]]) {
      const played = hit(game, move, { result: "average" });
      assert.deepEqual(played[side].boosts, expected, game + " " + move);
      assert.equal(played.step.extra, null);
    }
  }
  assert.equal(hit("platinum", "Minimize").user.sight.eva, 1);
  assert.equal(hit("black", "Minimize").user.sight.eva, 2);
  assert.equal(hit("black", "Sweet Scent").foe.sight.eva, -1);
  assert.equal(hit("x", "Sweet Scent").foe.sight.eva, -2);
});
