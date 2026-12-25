import { test } from "node:test";
import { loadEngine } from "../src/battle/engine.ts";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { games } from "../src/games.ts";
import { battleRules } from "../src/battle/generations.ts";
import { fightPlan, race } from "../src/battle/plan.ts";
import { combatant, hitRange, moveInfo, opponentTeam } from "../src/red/battle.ts";
import { journeyFor, variants } from "../src/journey.ts";
import { analysis } from "../src/api-analysis.ts";
import { newRun } from "../src/api.ts";
import { createRun } from "../src/library.ts";
import { gameLearnsets } from "../src/compatibility.ts";
import { moveID } from "../src/move-catalog.ts";

const team = (game, list) =>
  list.map(([species, level, details]) => combatant({ species, level, details }, false, battleRules(game)));

test("opponents use the moves, abilities and items their trainers give them", async () => {
  for (const game of Object.keys(games)) await loadEngine(game);
  const [, , , manectric] = opponentTeam("Wattson", "Mudkip", "emerald");
  assert.deepEqual(manectric.moves, ["Quick Attack", "Thunder Wave", "Shock Wave", "Howl"]);
  assert.equal(manectric.details.ability, "Static");
  assert.equal(manectric.estimatedMoves, false);
  // A held stone brings the Mega's stats, types and ability into the fight.
  const gardevoir = opponentTeam("Diantha", "", "x").at(-1);
  assert.equal(gardevoir.forme, "Gardevoir-Mega");
  assert.equal(gardevoir.model.ability, "Pixilate");
  assert.equal(opponentTeam("Ultra Necrozma", "", "ultra-sun")[0].types.join(), "Psychic,Dragon");
  // Every fight still resolves to stats and moves the calculator knows, apart from Shadow moves.
  let known = 0,
    total = 0;
  for (const game of Object.keys(games)) {
    const journey = journeyFor(game);
    for (const step of Object.keys(journey.fights))
      for (const choice of [...variants(journey, step), undefined])
        for (const mon of opponentTeam(step, choice, game)) {
          assert(mon.stats.every((s) => Number(s.value) > 0), `${game} ${step} ${mon.species}`);
          for (const name of mon.moves) {
            total++;
            if (moveInfo(name, mon.rules)) known++;
            else assert.match(game + name, /^(xd|colosseum)Shadow/, `${game} ${step} ${mon.species} ${name}`);
          }
        }
  }
  assert(known / total > 0.99);
});

test("recorded sets agree with what each game lets a Pokémon learn", async () => {
  for (const game of Object.keys(games)) await loadEngine(game);
  let legal = 0,
    total = 0;
  for (const game of Object.keys(games)) {
    const file = new URL(`../data/games/${game}/sets.json`, import.meta.url);
    if (!existsSync(file) || game === "xd" || game.startsWith("legends")) continue;
    const lists = gameLearnsets(game);
    for (const step of Object.keys(JSON.parse(readFileSync(file, "utf8"))))
      for (const mon of opponentTeam(step, undefined, game)) {
        const list = lists.get(mon.species + (mon.details?.form ? ` (${mon.details.form})` : "")) ?? lists.get(mon.species);
        const ids = new Set(list?.map(moveID));
        for (const name of mon.moves) {
          total++;
          if (ids.has(moveID(name))) legal++;
        }
      }
  }
  // Trainers may break the rules now and then. A misread table would break them constantly.
  assert(legal / total > 0.97, `${legal}/${total}`);
});

test("a race assumes the worst rolls and respects speed, immunity and Sturdy", () => {
  const [marshtomp, taillow] = team("emerald", [["Marshtomp", 24], ["Taillow", 22]]);
  const foes = opponentTeam("Wattson", "Mudkip", "emerald");
  const win = race(marshtomp, foes[3]);
  assert.equal(win.result, "safe");
  assert.notEqual(win.answer, "Shock Wave");
  assert(win.cost > 0 && win.cost <= 50);
  const lose = race(taillow, foes[3]);
  assert.equal(lose.result, "loses");
  assert.equal(lose.cost, null);
  // Mega Drain is 4× on Geodude, so only Sturdy keeps it standing.
  const [grass] = team("black", [["Serperior", 60, { move1: "Leaf Storm" }]]);
  const [plain, sturdy] = ["Rock Head", "Sturdy"].map(
    (ability) => team("black", [["Geodude", 12, { ability, move1: "Tackle" }]])[0],
  );
  assert.equal(race(grass, plain).turns, 1);
  assert.equal(race(grass, sturdy).turns, 2);
  // Splash never wins and has nothing to report.
  const [fish] = team("emerald", [["Magikarp", 5, { move1: "Splash" }]]);
  assert.deepEqual([race(fish, foes[0]).turns, race(fish, foes[0]).move], [null, undefined]);
});

test("missing damage is never mistaken for taking none", () => {
  const foes = opponentTeam("Lance", undefined, "red");
  // Gen I has no Dark type, so nothing Lance does to this Pidgey can be rated by type.
  const [odd, plain, strong] = team("red", [
    ["Pidgey", 1, { type1: "Dark", type2: "Electric" }],
    ["Pidgey", 1],
    ["Articuno", 60, { type1: "Dark", move1: "Blizzard" }],
  ]);
  for (const mine of [odd, plain]) {
    const plan = fightPlan([mine], foes);
    assert.equal(plan.covered, 0);
    assert(plan.races[0].every((r) => r.result === "loses" && r.cost === null));
  }
  const maybe = race(strong, foes[4]);
  assert.deepEqual([maybe.result, maybe.cost], ["unknown", null]);
  // Dragon Rage always takes 40.
  assert.deepEqual([hitRange(foes[0], plain, "Dragon Rage").min, hitRange(foes[0], plain, "Dragon Rage").max], [40, 40]);
  // Chipping away for longer than anyone could isn't a win, even at no risk.
  const [wall, harmless] = team("emerald", [["Shuckle", 50, { move1: "Tackle" }], ["Steelix", 50, { move1: "Harden" }]]);
  const slow = race(wall, harmless);
  assert(slow.turns > 10 && slow.survives === null);
  assert.equal(slow.result, "loses");
});

test("a plan names threats and boxed Pokémon that beat them", () => {
  const foes = opponentTeam("Wattson", "Mudkip", "emerald");
  const plan = fightPlan(team("emerald", [["Taillow", 22]]), foes, team("emerald", [["Whismur", 24], ["Marshtomp", 26]]));
  assert(plan.covered < 4);
  assert.equal(plan.bench[0].bench, 1);
  assert.deepEqual(plan.bench[0].covers.map((c) => c.opponent), plan.threats.slice().sort());
  assert.deepEqual(fightPlan([], foes).opponents[0].best, null);
});

test("the analysis API returns the plan with living boxed Pokémon at the party's level", () => {
  const run = createRun(newRun({ game: "emerald", guided: true }));
  for (const [species, level, destination] of [["Taillow", 24], ["Marshtomp", 16, "0"], ["Swampert", 60, "dead"]]) {
    const id = crypto.randomUUID();
    run.members.push({ id, species, name: "", level, slot: destination ? 0 : 1, version: "", ...(destination === "dead" && { box: "dead" }) });
  }
  run.boxes.push({ id: "dead", name: "Dead", version: "" });
  const { plan, matchups, opponents } = analysis(run, { step: "Wattson" });
  assert.deepEqual(plan.bench.map((b) => [b.species, b.level]), [["Marshtomp", 24]]);
  assert.equal(matchups[0].race.result.length > 0, true);
  assert.equal(opponents[0].ability, "Soundproof");
  JSON.stringify(plan);
});
