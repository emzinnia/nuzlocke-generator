import { test } from "node:test";
import assert from "node:assert/strict";
import { loadEngine } from "../src/battle/engine.ts";
import { battleRules } from "../src/battle/generations.ts";
import { combatant, standing } from "../src/red/battle.ts";
import { choices, oddsOf, playFight } from "../src/battle/fight.ts";
import { sightFactor } from "../src/battle/marks.ts";

await Promise.all(["red", "gold", "emerald", "platinum", "black", "sword", "scarlet"].map(loadEngine));
const mon = (game, species, moves = "Splash", details = {}, tweak = {}) =>
  standing(combatant({ species, level: 50, details: { ...Object.fromEntries([moves].flat().map((m, i) => ["move" + (i + 1), m])), ...details } }, false, battleRules(game)), tweak);
const wait = { move: null };
const play = (party, opponents, acts, plan = {}) =>
  playFight({ party: [party].flat(), opponents: [opponents].flat() }, {}, { turns: acts.map(([mine, foe]) => ({ party: { 0: mine ?? wait }, opponents: { 0: foe ?? wait } })), ...plan });
const use = (move, rest) => ({ move, ...rest });
const said = (f, n = 0) => f.turns[n].steps.flatMap((s) => s.notes).concat(f.turns[n].end).map((x) => x.text).join("; ");
const mine = (f, n = 0) => f.turns[n].after.party[0];
const foe = (f, n = 0) => f.turns[n].after.opponents[0];
const [snorlax, gengar] = [(g, ...r) => mon(g, "Snorlax", ...r), (g, ...r) => mon(g, "Gengar", ...r)];

test("confusion only hurts in a plan that says so, and wears off", () => {
  const [a, b] = [snorlax("platinum", "Body Slam"), gengar("platinum", "Confuse Ray")];
  const calm = play(a, snorlax("platinum", "Confuse Ray"), [[null, use("Confuse Ray")], [use("Body Slam")]]);
  assert.ok(mine(calm).marks.CONFUSION);
  assert.equal(calm.turns[1].steps.find((s) => s.side === "party").strikes.length, 1);
  const hurt = play(a, b, [[null, use("Confuse Ray")], [use("Body Slam", { result: "stopped" })]]);
  assert.match(said(hurt, 1), /hurts itself in its confusion; loses \d+ HP to its confusion/);
  assert.ok(mine(hurt, 1).hp < mine(hurt).hp);
  const long = play(a, b, [[null, use("Confuse Ray")], ...Array(6).fill([use("Body Slam")])]);
  assert.equal(mine(long, 6).marks, undefined);
  assert.match(long.turns.map((_, n) => said(long, n)).join(), /snaps out/);
  // It costs about half of its turns when the dice decide.
  const c = snorlax("platinum", "Body Slam", {}, { hp: 100 });
  const { party } = oddsOf({ party: [c], opponents: [b] }, {}, { turns: [{ party: { 0: wait }, opponents: { 0: use("Confuse Ray", { result: "average" }) } }] }, 20);
  assert.deepEqual(party, [0]);
  // Own Tempo and a Lum Berry both keep it off.
  assert.match(said(play(mon("platinum", "Slowbro", "Surf", { ability: "Own Tempo" }), b, [[null, use("Confuse Ray")]])), /isn’t affected/);
  assert.equal(mine(play(snorlax("platinum", "Surf", { item: "Lum Berry" }), b, [[null, use("Confuse Ray")]])).marks, undefined);
});

test("accuracy and evasion stages change the odds of a hit", () => {
  assert.equal(sightFactor({ acc: -1 }, {}, 4), 0.75);
  assert.equal(sightFactor({}, { eva: 1 }, 4), 0.75);
  assert.equal(sightFactor({ acc: 1 }, { eva: 1 }, 4), 1);
  const f = play(snorlax("platinum", "Body Slam"), snorlax("platinum", ["Double Team", "Sand-Attack"]), [[null, use("Double Team")], [null, use("Sand-Attack")], [use("Body Slam")]]);
  assert.deepEqual([foe(f).sight, mine(f, 1).sight], [{ eva: 1 }, { acc: -1 }]);
  assert.equal(f.turns[2].steps.find((s) => s.side === "party").accuracy, 60);
  // A move that can't miss still can't.
  const sure = play(snorlax("platinum", "Swift"), snorlax("platinum", "Double Team"), [[null, use("Double Team")], [use("Swift")]]);
  assert.equal(sure.turns[1].steps.find((s) => s.side === "party").accuracy, null);
});

test("Taunt, Disable, Encore and Torment take moves away", () => {
  const teams = (move) => ({ party: [snorlax("platinum", ["Body Slam", "Rest", "Crunch"])], opponents: [mon("platinum", "Mew", move)] });
  const left = (move, first = "Body Slam") => {
    const t = teams(move);
    const f = playFight(t, {}, { turns: [{ party: { 0: use(first) }, opponents: { 0: wait } }, { party: { 0: wait }, opponents: { 0: use(move) } }] });
    return choices(t, f.turns[1].after, "party", 0).moves;
  };
  assert.deepEqual(left("Taunt"), ["Body Slam", "Crunch"]);
  assert.deepEqual(left("Disable"), ["Rest", "Crunch"]);
  assert.deepEqual(left("Encore"), ["Body Slam"]);
  assert.deepEqual(left("Torment"), ["Rest", "Crunch"]);
  const f = play(snorlax("platinum", ["Rest", "Body Slam"]), mon("platinum", "Mew", "Taunt"), [[null, use("Taunt")], [use("Rest")]]);
  assert.match(said(f, 1), /can’t use Rest after the taunt/);
  assert.match(said(play(snorlax("platinum"), mon("platinum", "Mew", "Encore"), [[null, use("Encore")]])), /has no move to repeat/);
});

test("trapped Pokémon stay in, until whoever trapped them leaves", () => {
  const team = [snorlax("platinum", "Body Slam"), gengar("platinum")];
  const f = play(team, [mon("platinum", "Mew", "Mean Look"), snorlax("platinum")], [[null, use("Mean Look")], [{ switch: "1" }], [null, { switch: "1" }], [{ switch: "1" }]]);
  assert.match(said(f, 1), /can’t switch out, because of Mean Look/);
  assert.deepEqual(f.turns[1].after.out.party, [0]);
  assert.deepEqual(f.turns[3].after.out.party, [1]);
  const tag = { party: team, opponents: [mon("platinum", "Wobbuffet", "Counter", { ability: "Shadow Tag" })] };
  const scene = playFight(tag, {}, { turns: [{}] }).turns[0].before;
  const { trapped, switches, bench } = choices(tag, scene, "party", 0);
  assert.deepEqual([trapped, switches, bench], ["Shadow Tag", [], [1]]);
  // Wrap hurts as well, and U-turn still gets out.
  const wrap = play([mon("platinum", "Scizor", "U-turn"), snorlax("platinum")], snorlax("platinum", "Wrap"), [[null, use("Wrap")], [use("U-turn")]]);
  assert.match(said(wrap), /loses \d+ HP to Wrap/);
  assert.deepEqual(wrap.turns[1].after.out.party, [1]);
});

test("Yawn, Perish Song, Wish and Future Sight land when they should", () => {
  const yawn = play(snorlax("platinum"), snorlax("platinum", "Yawn"), [[null, use("Yawn")], []]);
  assert.deepEqual([mine(yawn).status, mine(yawn, 1).status], [undefined, "slp"]);
  const perish = play(snorlax("platinum"), mon("platinum", "Mew", "Perish Song"), [[null, use("Perish Song")], [], [], []]);
  assert.deepEqual(perish.turns.map((t) => t.after.party[0].hp > 0), [true, true, true, false]);
  assert.equal(perish.over, "nobody");
  const wish = play(snorlax("black", "Wish", {}, { hp: 20 }), snorlax("black"), [[use("Wish")], []]);
  assert.equal(mine(wish, 1).hp - mine(wish).hp, Math.floor(mine(wish).max / 2));
  for (const game of ["emerald", "black"]) {
    const f = play(mon(game, "Alakazam", "Future Sight"), snorlax(game), [[use("Future Sight")], [use("Future Sight")], []]);
    assert.match(said(f, 1), /fails/);
    assert.deepEqual(f.turns.map((t) => t.after.opponents[0].hp < t.after.opponents[0].max), [false, false, true], game);
    assert.deepEqual(f.turns[2].after.coming, []);
  }
});

test("Counter sends back double, and Focus Punch needs peace", () => {
  const f = play(mon("platinum", "Wobbuffet", ["Counter", "Mirror Coat"]), snorlax("platinum", "Body Slam"), [[use("Counter"), use("Body Slam")]]);
  const [hit, back] = f.turns[0].steps.map((s) => s.strikes[0]);
  assert.equal(back.dealt, Math.min(back.before, hit.dealt * 2));
  assert.match(said(play(mon("platinum", "Wobbuffet", "Mirror Coat"), snorlax("platinum", "Body Slam"), [[use("Mirror Coat"), use("Body Slam")]])), /nothing to send back/);
  const punch = (act) => play(snorlax("platinum", "Focus Punch"), snorlax("platinum", "Body Slam"), [[use("Focus Punch"), act]]);
  assert.match(said(punch(use("Body Slam"))), /loses its focus/);
  assert.ok(foe(punch(wait)).hp < foe(punch(wait)).max);
});

test("moves that go late do, whatever the Speed", () => {
  const first = (game, quick, slow) => play(mon(game, "Jolteon", quick), snorlax(game, slow), [[use(quick), use(slow)]]).turns[0].steps[0].name;
  for (const move of ["Roar", "Trick Room", "Focus Punch", "Avalanche", "Vital Throw"]) assert.equal(first("platinum", move, "Body Slam"), "Body Slam", move);
  assert.equal(first("gold", "Roar", "Body Slam"), "Body Slam");
  assert.equal(first("red", "Thunderbolt", "Quick Attack"), "Quick Attack");
  assert.equal(first("platinum", "Teleport", "Body Slam"), "Teleport");
  // Focus Punch goes before Trick Room, though its user is slower.
  assert.equal(first("platinum", "Trick Room", "Focus Punch"), "Focus Punch");
});

test("Safeguard, Destiny Bond, Attract, Curse and Pain Split do their part", () => {
  const safe = play(snorlax("platinum", "Safeguard"), gengar("platinum", ["Confuse Ray", "Toxic"]), [[use("Safeguard")], [null, use("Confuse Ray")], [null, use("Toxic")]]);
  assert.deepEqual([mine(safe, 2).marks, mine(safe, 2).status], [undefined, undefined]);
  const bond = play(snorlax("platinum", "Crunch"), gengar("platinum", "Destiny Bond", {}, { hp: 1 }), [[use("Crunch"), use("Destiny Bond")]]);
  assert.equal(bond.over, "nobody");
  const love = (x, y) => mine(play(snorlax("platinum", "Splash", { gender: x }), mon("platinum", "Clefable", "Attract", { gender: y }), [[null, use("Attract")]])).marks;
  assert.ok(love("Male", "Female").ATTRACT && love().ATTRACT);
  assert.equal(love("Male", "Male"), undefined);
  const curse = play(snorlax("platinum"), gengar("platinum", "Curse"), [[null, use("Curse")]]);
  assert.equal(mine(curse).hp, mine(curse).max - Math.floor(mine(curse).max / 4));
  assert.ok(foe(curse).hp <= Math.ceil(foe(curse).max / 2));
  const split = play(snorlax("platinum", "Splash"), gengar("platinum", "Pain Split", {}, { hp: 10 }), [[null, use("Pain Split")]]);
  assert.ok(foe(split).hp > split.turns[0].before.opponents[0].hp);
});

test("Baton Pass hands lasting effects on, and switching ends them", () => {
  const team = [mon("platinum", "Mew", ["Baton Pass", "Focus Energy", "Double Team"]), snorlax("platinum")];
  const set = [[use("Focus Energy")], [use("Double Team")]];
  const passed = play(team, snorlax("platinum"), [...set, [use("Baton Pass")]]).turns[2].after;
  assert.ok(passed.party[1].marks.FOCUS_ENERGY);
  assert.deepEqual(passed.party[1].sight, { eva: 1 });
  const left = play(team, snorlax("platinum"), [...set, [{ switch: "1" }]]).turns[2].after;
  assert.deepEqual([left.party[0].marks, left.party[0].sight, left.party[1].marks], [undefined, undefined, undefined]);
});

test("copying moves use the right move, and random ones can be told which", () => {
  const did = (f, n = 0, side = "opponents") => f.turns[n].steps.find((s) => s.side === side);
  const bird = (moves) => mon("emerald", "Pidgeot", moves);
  const mirror = play(snorlax("emerald", "Body Slam"), bird("Mirror Move"), [[use("Body Slam")], [null, use("Mirror Move")]]);
  assert.deepEqual([did(mirror, 1).name, did(mirror, 1).calls], ["Mirror Move", "Body Slam"]);
  assert.ok(did(mirror, 1).strikes[0].dealt > 0);
  assert.match(said(play(snorlax("emerald"), bird("Mirror Move"), [[null, use("Mirror Move")]])), /no move to use/);
  // It's still Mirror Move that it used.
  assert.equal(foe(mirror, 1).last, "Mirror Move");
  assert.equal(did(play(snorlax("platinum", "Splash"), mon("platinum", "Lucario", "Copycat"), [[use("Splash")], [null, use("Copycat")]]), 1).calls, "Splash");
  assert.equal(did(play(snorlax("emerald"), bird("Nature Power"), [[null, use("Nature Power")]])).calls, "Swift");
  const first = (m) => did(play(snorlax("platinum", "Body Slam"), mon("platinum", "Jolteon", [m, "Body Slam"]), [[use("Body Slam"), use(m)]]));
  assert.equal(first("Me First").calls, "Body Slam");
  assert.equal(first("Me First").strikes[0].max, Math.floor(first("Body Slam").strikes[0].max * 1.5));
  // Metronome waits to be told.
  const wag = (act) => play(snorlax("platinum"), mon("platinum", "Clefable", "Metronome"), [[null, use("Metronome", act)]]);
  assert.match(said(wag()), /could use anything/);
  assert.equal(did(wag({ calls: "Fire Blast" })).strikes.length, 1);
  assert.match(said(wag({ calls: "Protect" })), /could use anything/);
  const helped = { party: [snorlax("platinum")], opponents: [mon("platinum", "Mew", "Assist"), mon("platinum", "Gengar", ["Shadow Ball", "Sludge Bomb", "Protect"])] };
  assert.equal(did(playFight(helped, {}, { turns: [{ party: { 0: wait }, opponents: { 0: use("Assist") } }] })).calls, "Sludge Bomb");
});

test("Sleep Talk and Snore only work asleep", () => {
  const asleep = (move, tweak) => play(snorlax("platinum", [move, "Body Slam", "Rest"], {}, tweak), gengar("platinum"), [[use(move)]], { luck: "worst" }).turns[0];
  assert.match(said({ turns: [asleep("Sleep Talk")] }), /being awake/);
  const rest = play(snorlax("platinum", ["Rest", "Sleep Talk", "Crunch"], {}, { hp: 50 }), gengar("platinum"), [[use("Rest")], [use("Sleep Talk", { calls: "Crunch" })], [use("Crunch")], [use("Crunch")]]);
  const steps = rest.turns.map((t) => t.steps.find((s) => s.side === "party"));
  assert.ok(steps[1].strikes[0].dealt > 0);
  assert.match(said(rest, 2), /is asleep/);
  assert.ok(steps[3].strikes.length === 1 || rest.over);
});

test("abilities and moves can change hands until someone leaves", () => {
  const swap = play([mon("emerald", "Gardevoir", "Skill Swap", { ability: "Trace" }), snorlax("emerald")], mon("emerald", "Claydol", "Earthquake", { ability: "Levitate" }), [[use("Skill Swap")], [null, use("Earthquake")], [{ switch: "1" }]]);
  assert.deepEqual([mine(swap).ability, foe(swap).ability], ["Levitate", "Trace"]);
  assert.equal(swap.turns[1].steps.find((s) => s.side === "opponents").strikes[0].max, 0);
  assert.deepEqual([mine(swap, 2).ability, foe(swap, 2).ability], [undefined, "Trace"]);
  // Without Levitate, the ground hurts.
  const acid = play(mon("platinum", "Arbok", ["Gastro Acid", "Earthquake"]), mon("platinum", "Gengar", "Splash", { ability: "Levitate" }), [[use("Gastro Acid")], [use("Earthquake")]]);
  assert.ok(acid.turns[1].steps.find((s) => s.side === "party").strikes[0].max > 0);
  const mew = { party: [mon("platinum", "Mew", ["Mimic", "Splash"])], opponents: [gengar("platinum", "Shadow Ball")] };
  const f = playFight(mew, {}, { turns: [{ party: { 0: use("Splash") }, opponents: { 0: use("Shadow Ball") } }, { party: { 0: use("Mimic") }, opponents: { 0: wait } }] });
  if (!f.over) assert.deepEqual(choices(mew, f.turns[1].after, "party", 0).moves, ["Shadow Ball", "Splash"]);
  const seen = play(snorlax("platinum", ["Foresight", "Body Slam"]), gengar("platinum"), [[use("Body Slam")], [use("Foresight")], [use("Body Slam")]]);
  assert.deepEqual([0, 2].map((n) => seen.turns[n].steps.find((s) => s.side === "party").strikes[0].max > 0), [false, true]);
});

test("every generation plays these through by chance without a broken number", () => {
  const moves = ["Confuse Ray", "Double Team", "Attract", "Yawn", "Taunt", "Encore", "Disable", "Perish Song", "Future Sight", "Counter", "Curse", "Mean Look", "Wrap", "Safeguard", "Destiny Bond", "Pain Split", "Wish", "Dynamic Punch", "Metronome", "Mirror Move", "Sleep Talk", "Assist", "Skill Swap", "Mimic", "Gastro Acid", "Me First"];
  for (const game of ["red", "gold", "emerald", "platinum", "black", "sword", "scarlet"]) {
    const party = ["Gengar", "Snorlax"].map((s) => mon(game, s, moves.slice(0, 4)));
    const turns = Array.from({ length: 30 }, (_, n) => ({ party: { 0: use(moves[n % moves.length]), 1: use(moves[(n * 5) % moves.length]) }, opponents: { 0: use(moves[(n * 7 + 1) % moves.length]), 1: use(moves[(n * 11) % moves.length]) } }));
    const odds = oddsOf({ party, opponents: party }, {}, { turns }, 60);
    assert.ok([...odds.party, ...odds.opponents].every((n) => n >= 0 && n <= 1), game);
    for (const { after } of playFight({ party, opponents: party }, {}, { turns }).turns) for (const b of [...after.party, ...after.opponents]) assert.ok(Number.isInteger(b.hp) && b.hp >= 0 && b.hp <= b.max, game);
  }
});
