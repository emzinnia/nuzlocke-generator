import { test } from "node:test";
import assert from "node:assert/strict";
import * as fork from "../vendor/radical-red-calc/index.mjs";
import { analysis } from "../src/api-analysis.ts";
import { importRun, newRun } from "../src/api.ts";
import { battleRules } from "../src/battle/generations.ts";
import { engineFor, loadEngine } from "../src/battle/engine.ts";
import { games, hackOf } from "../src/games.ts";
import { hackData, typesIn } from "../src/hacks.ts";
import { journeyFor, levelCap, variants } from "../src/journey.ts";
import { createRun } from "../src/library.ts";
import { combatant, hitRange, moveInfo, opponentTeam } from "../src/red/battle.ts";
import { schemaFor, strictIssue } from "../src/game-schema.ts";
import { encodeSave } from "../src/save.ts";

const modes = ["radical-red", "radical-red-hardcore"];
// Before anything loads it, so an estimate never falls back to the wrong rules.
test("a hack's calculator must load before it's used", async () => {
  assert.throws(() => engineFor("radical-red"), /hasn't loaded/);
  await loadEngine("emerald");
  assert.throws(() => engineFor("radical-red"), /hasn't loaded/);
  await loadEngine("radical-red");
  assert.equal(engineFor("radical-red").calculate, fork.calculate);
  assert.equal(battleRules("emerald").engine, "standard");
});

test("every opponent resolves in the hack's own calculator", async () => {
  await loadEngine("radical-red");
  const gen = fork.Generations.get(9);
  for (const game of modes) {
    const journey = journeyFor(game);
    for (const step of Object.keys(journey.fights))
      for (const choice of [...variants(journey, step), undefined])
        for (const mon of opponentTeam(step, choice, game)) {
          const where = `${game} ${step} ${mon.species}`;
          assert(mon.model, where);
          assert(mon.model.ability, where + " ability " + mon.details.ability);
          for (const name of mon.moves) assert(moveInfo(name, mon.rules), `${where} ${name}`);
          // A shortened item name would quietly do nothing.
          const { item } = mon.details;
          if (item && item !== "Necrozium Z") assert(gen.items.get(fork.toID(item)), `${where} ${item}`);
          // The ghost really is stronger than the cap.
          if (mon.species !== "Marowak") assert(levelCap(journey, step) >= mon.level, `${where} is over the cap`);
        }
  }
});

test("damage equals the hack's calculator for the same Pokémon", async () => {
  await loadEngine("radical-red");
  const gen = fork.Generations.get(9);
  const [mine] = opponentTeam("Misty", undefined, "radical-red-hardcore");
  const foes = opponentTeam("Sabrina", undefined, "radical-red-hardcore");
  const spread = (d, kind, usual) =>
    Object.fromEntries(["hp", "atk", "def", "spe", "spa", "spd"].map((k, i) => [k, Number(d[["HP", "Atk", "Def", "Spe", "SpA", "SpD"][i] + " " + kind] ?? usual)]));
  const direct = ({ model, level, details: d }) =>
    new fork.Pokemon(gen, model.name, { level, ability: model.ability, item: model.item, nature: d.nature, ivs: spread(d, "IV", 31), evs: spread(d, "EV", 0) });
  let compared = 0;
  for (const foe of foes)
    for (const name of foe.moves) {
      const hit = hitRange(foe, mine, name);
      if (!hit) continue;
      const move = new fork.Move(gen, name, { ability: foe.model.ability, item: foe.model.item, species: foe.model.name });
      assert.deepEqual([hit.min, hit.max], fork.calculate(gen, direct(foe), direct(mine), move).range(), foe.species + " " + name);
      compared++;
    }
  assert(compared > 10);
});

test("Radical Red's changes reach types, moves, caps and Strict mode", async () => {
  await loadEngine("radical-red");
  assert.deepEqual(typesIn("radical-red", "Lapras", 9), ["Water", "Dragon"]);
  assert.deepEqual(typesIn("scarlet", "Lapras", 9), ["Water", "Ice"]);
  assert.deepEqual(typesIn("radical-red", "Mantine", 9, "Sevii"), ["Electric", "Poison"]);
  const [normal, hardcore] = modes.map(journeyFor);
  assert.deepEqual([levelCap(normal, "Brock"), levelCap(hardcore, "Brock")], [15, 16]);
  assert.equal(normal.starters.length, 27);
  // Level-up moves follow the hack's own list.
  const [sevii] = [combatant({ species: "Mantine", level: 40, details: { form: "Sevii" } }, false, battleRules("radical-red"))];
  assert.equal(sevii.model.name, "Mantine-Sevii");
  assert(sevii.moves.length > 0);
  const lists = hackData("radical-red").learnsets();
  assert(lists.get("Bulbasaur").includes("Magical Leaf"));
  assert(!lists.get("Bulbasaur").includes("Vine Whip"));
  assert([...lists.values()].every((list) => list.every(Boolean)));

  const run = createRun(newRun({ game: "radical-red", starter: "Charmander", strict: true }));
  const schema = schemaFor(run);
  assert(schema.species.length > 900 && schema.species.includes("Chillet"));
  assert(schema.items.includes("Kangaskhanite"));
  const [member] = run.members;
  const edit = (value) => strictIssue(run, { id: crypto.randomUUID(), runId: run.id, member: member.id, field: "move1", value, base: "" });
  assert.equal(edit("Flamethrower"), undefined);
  assert.match(edit("Spore"), /can’t learn Spore in Radical Red/);
});

test("hack runs analyze, export and import", async () => {
  await loadEngine("radical-red");
  const run = createRun(newRun({ game: "radical-red", starter: "Squirtle" }));
  assert.equal(hackOf(run.game).base, "FireRed");
  const { plan, opponents } = analysis(run, { step: "Blue · Route 22", starter: "Blue’s Bulbasaur" });
  assert.equal(opponents.at(-1).species, "Bulbasaur");
  assert.equal(plan.opponents.length, opponents.length);
  const copy = importRun(encodeSave(run));
  assert.equal(games[copy.game].name, "Radical Red");
  assert.equal(copy.copy.journal[0].species, "Squirtle");
});

const renegade = ["renegade-platinum", "renegade-platinum-classic"];
test("Renegade Platinum has its own families, level-up schedules, types and damage in each edition", () => {
  for (const game of [...renegade, "platinum"]) {
    const run = createRun(newRun({ game, guided: true, strict: true, starter: "Turtwig" }));
    const rules = battleRules(game);
    const mon = (species) => combatant({ species, level: 50 }, false, rules);
    const complete = game === renegade[0];
    const charizard = mon("Charizard");
    assert.deepEqual(charizard.types, ["Fire", complete ? "Dragon" : "Flying"]);
    assert.equal(charizard.model.rawStats.spa, complete ? 122 : 121);
    const roll = hitRange(charizard, mon("Clefairy"), "Dragon Claw");
    if (game === "platinum") {
      assert.ok(roll.max > 0);
      assert.equal(moveInfo("Cut", rules).type, "Normal");
      assert.equal(moveInfo("Scald", rules), undefined);
      continue;
    }
    assert.equal(roll.max, 0);
    assert.ok(hitRange(mon("Clefairy"), mon("Garchomp"), "Moonblast").min > 0);
    assert.deepEqual(moveInfo("Cut", rules), { name: "Cut", type: "Grass", power: 60, accuracy: 100, pp: 25, kind: "Physical" });
    assert.equal(moveInfo("Brine", rules), undefined);
    assert.equal(moveInfo("Scald", rules).power, 80);
    assert.equal(schemaFor(run).species.length, 493);
    assert.deepEqual(hackData(game).evolutions("Haunter"), [["Gengar", "Level 36"]]);
    assert.deepEqual(hackData(game).levelSchedule("Bulbasaur", 5).map((r) => r.move), ["Tackle", "Growl", "Vine Whip"]);
    assert.equal(analysis(run, { step: "Cyrus · Distortion World · 1" }).double, true);
    assert.equal(analysis(run, { step: "Cyrus · Distortion World · 2" }).double, false);
    assert.equal(importRun(encodeSave(run)).game, game);
  }
});

test("Renegade Platinum resolves every guided team, including rival branches and the four League rolls", () => {
  for (const game of renegade) {
    const j = journeyFor(game);
    assert.equal(Object.keys(j.encounters).length, 82);
    assert.equal(Object.keys(j.fights).length, 65);
    assert.equal(j.rates["Route 201"].Night.Hoothoot, 10);
    assert.equal(j.rates["Route 201"].Day.Hoothoot, undefined);
    assert.equal(j.rates["Route 203"]["Good Rod"], undefined);
    assert.deepEqual(j.encounters["Route 219"]["Old Rod"].Krabby, [10]);
    assert.deepEqual(j.bosses.map((step) => levelCap(j, step)), [16, 26, 33, 39, 44, 53, 56, 62, 72, 73, 74, 75, 78]);
    assert.equal(variants(j, "Cynthia").length, 4);
    assert.equal(opponentTeam("Barry · Route 201", "Turtwig", game)[0].species, "Chimchar");
    assert.equal(opponentTeam("Dawn · Route 202", "Chimchar", game)[0].species, "Turtwig");
    assert.equal(opponentTeam("Roark", undefined, game).at(-1).details.ability, game === renegade[0] ? "Rock Head" : "Mold Breaker");
    for (const step of Object.keys(j.fights)) {
      const options = variants(j, step);
      for (const option of options.length ? options : [undefined]) {
        const team = opponentTeam(step, option, game);
        for (const m of team) {
          assert.ok(m.model, step + " " + m.species);
          for (const name of m.moves) assert.ok(moveInfo(name, m.rules), step + " " + name);
        }
      }
    }
  }
});
