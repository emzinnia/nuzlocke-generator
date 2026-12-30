import { test } from "node:test";
import assert from "node:assert/strict";
import { trainersAt } from "../src/area-trainers.ts";
import { games } from "../src/games.ts";
import { journeyFor, validEntry } from "../src/journey.ts";

const names = (...args) => trainersAt(...args).map(({ name }) => name);
const trainer = (game, area, name, starter) => trainersAt(game, area, starter).find((t) => t.name === name);

test("each built-in game has local trainers with unique, loggable names and complete previews", () => {
  const id = crypto.randomUUID();
  for (const game of Object.keys(games)) {
    const journey = journeyFor(game);
    for (const starter of journey.starters) {
      let total = 0;
      for (const step of Object.keys(journey.encounters)) {
        const rows = trainersAt(game, step, starter);
        total += rows.length;
        assert.equal(new Set(rows.map((t) => t.name)).size, rows.length, game + " " + step);
        for (const { name, team, fight } of rows) {
          assert.ok(name === name.trim() && name !== "other", name);
          assert.ok(validEntry({ id, kind: "win", step, opponent: name, deaths: [] }, game), game + " " + name);
          assert.ok(team.length > 0 && team.length <= 6, name);
          if (fight) assert.ok(Object.hasOwn(journey.fights, fight), fight);
        }
      }
      assert.ok(total > 0, game + " " + starter);
    }
  }
  assert.deepEqual(trainersAt("red", "Route 1"), []);
  assert.deepEqual(trainersAt("black", "Route 70"), []);
  assert.deepEqual(trainersAt("black", "Bianca · Route 2"), []);
  assert.deepEqual(trainersAt("black", "constructor"), []);
});

test("Unova routes follow the version and the selected part of an area", () => {
  assert.deepEqual(names("black", "Route 7"), [
    "Backpacker Terrance", "Youngster Mikey", "Youngster Parker", "Ace Trainer Elmer", "Backpacker Ruth",
    "Pokémon Ranger Mary", "Pokémon Ranger Pedro", "Harlequin Pat", "Harlequin Ian", "Cheren",
  ]);
  assert.deepEqual(names("white", "Route 7"), names("black", "Route 7"));
  for (const game of ["black", "white"]) {
    const cheren = trainer(game, "Route 7", "Cheren", "Oshawott");
    assert.equal(cheren.fight, "Cheren · Twist Mountain");
    assert.deepEqual(cheren.team.at(-1), { species: "Servine", level: 35 });
    assert.ok(!names(game, "Twist Mountain").includes("Cheren"));
  }
  for (const game of ["black-2", "white-2"]) {
    const sequel = names(game, "Route 7");
    assert.ok(!sequel.includes("Cheren"));
    assert.ok(sequel.includes("Pokémon Breeder Marcus") && !sequel.includes("Youngster Mikey"));
    assert.equal(names(game, "Route 4").includes("Policeman Braven"), game === "black-2");
    assert.equal(names(game, "Route 4").includes("Backpacker Clifford"), game === "white-2");
  }
  const inside = names("black", "Pinwheel Forest (Inside)");
  const outside = names("black", "Pinwheel Forest (Outside)");
  assert.ok(outside.includes("Nurse Shery") && !inside.includes("Nurse Shery"));
  assert.ok(inside.includes("Twins Mayo & May") && !outside.includes("Twins Mayo & May"));
  assert.equal(inside.filter((n) => n.startsWith("Team Plasma Grunt ")).length, 4);
});

test("ordinary and guided teams follow the starter, with separate challenge teams and detached results", () => {
  const bianca = (starter) => trainer("black", "Route 2", "Bianca", starter);
  assert.equal(bianca("Oshawott").fight, "Bianca · Route 2");
  assert.deepEqual(bianca("Oshawott").team.at(-1), { species: "Tepig", level: 7 });
  assert.deepEqual(bianca("Tepig").team.at(-1), { species: "Snivy", level: 7 });
  bianca("Tepig").team.length = 0;
  assert.equal(bianca("Tepig").team.length, 2);
  for (const [starter, leader, monkey] of [["Snivy", "Chili", "Panpour"], ["Tepig", "Cress", "Pansage"], ["Oshawott", "Cilan", "Pansear"]]) {
    const leaders = names("black", "Striaton City", starter).filter((s) => ["Cilan", "Chili", "Cress"].includes(s));
    assert.deepEqual(leaders, [leader]);
    const students = trainersAt("black-2", "Floccesy Town", starter).filter((t) => t.name === "School Kid Seymour");
    assert.equal(students.length, 1);
    assert.deepEqual(students[0].team, [{ species: monkey, level: 9 }]);
    students[0].team[0].species = "Magikarp";
    assert.equal(trainer("black-2", "Floccesy Town", "School Kid Seymour", starter).team[0].species, monkey);
  }
  assert.equal(trainer("white-2", "Aspertia City", "Cheren").team.length, 2);
  assert.equal(trainer("white-2", "Aspertia City", "Cheren · Challenge Mode").team.length, 3);
});

test("unnamed trainers, gym locations, Legends and hack modes preserve their own teams", () => {
  assert.deepEqual(names("red", "Route 22"), ["Rival", "Rival · rematch"]);
  assert.deepEqual(trainer("red", "Route 21", "Fisherman 2").team, Array(6).fill({ species: "Magikarp", level: 27 }));
  assert.equal(trainer("red", "Cerulean City", "Misty").fight, "Misty");
  assert.equal(trainer("red", "Cerulean City", "Swimmer").team[0].species, "Horsea");
  assert.ok(names("gold", "Route 42").includes("Fisher Chris"));
  assert.ok(names("crystal", "Route 42").includes("Fisher Tully"));
  assert.equal(trainer("gold", "Route 27", "Bird Keeper Jose").team[0].level, 35);
  assert.equal(trainer("crystal", "Route 27", "Bird Keeper Jose").team[0].level, 34);
  assert.ok(names("sword", "Stow-on-Side").includes("Bea"));
  assert.ok(!names("shield", "Stow-on-Side").includes("Bea"));
  assert.ok(names("shield", "Stow-on-Side").includes("Allister"));
  assert.ok(names("legends-arceus", "Deertrack Path").includes("Mai"));
  assert.ok(names("legends-za", "Centrico Plaza").includes("Grisham"));
  assert.equal(trainer("radical-red", "Viridian Forest", "Lass Anne").team[0].level, 14);
  assert.equal(trainer("radical-red-hardcore", "Viridian Forest", "Lass Anne").team[0].level, 15);
});
