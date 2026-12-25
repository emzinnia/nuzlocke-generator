import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { games } from "../src/games.ts";

const read = (game, file) => JSON.parse(readFileSync(new URL(`../data/games/${game}/${file}.json`, import.meta.url), "utf8"));

test("every game has encounters and trainers", () => {
  for (const game of Object.keys(games))
    for (const file of ["encounters", "trainers"])
      assert(existsSync(new URL(`../data/games/${game}/${file}.json`, import.meta.url)), `${game} ${file}`);
});

test("first Gym parties match each game", () => {
  assert.deepEqual(read("yellow", "trainers").Brock, [[["Geodude", 10], ["Onix", 12]]]);
  assert.deepEqual(read("crystal", "trainers").Falkner, [[["Pidgey", 7], ["Pidgeotto", 9]]]);
  assert.deepEqual(read("emerald", "trainers").Roxanne, [[["Geodude", 12], ["Geodude", 12], ["Nosepass", 15]]]);
  assert.deepEqual(read("platinum", "trainers").Roark, [[["Geodude", 12], ["Onix", 12], ["Cranidos", 14]]]);
});

test("fights that depend on the starter keep one party for each", () => {
  const fight = read("emerald", "trainers")["May · Route 103"];
  assert.deepEqual(fight, { Treecko: [["Torchic", 5]], Torchic: [["Mudkip", 5]], Mudkip: [["Treecko", 5]] });
});

test("version exclusives stay in their own games", () => {
  const all = (game) => new Set(Object.values(read(game, "encounters")).flatMap((area) => Object.values(area).flatMap(Object.keys)));
  for (const [first, second, mine, theirs] of [
    ["blue", "red", "Sandshrew", "Ekans"],
    ["gold", "silver", "Gligar", "Skarmory"],
    ["ruby", "sapphire", "Seedot", "Lotad"],
    ["firered", "leafgreen", "Ekans", "Sandshrew"],
    ["diamond", "pearl", "Stunky", "Glameow"],
    ["sword", "shield", "Farfetch'd (Galarian)", "Ponyta (Galarian)"],
    ["scarlet", "violet", "Great Tusk", "Iron Treads"],
  ]) {
    const [a, b] = [all(first), all(second)];
    assert(a.has(mine) && !b.has(mine), `${first}: ${mine}`);
    assert(b.has(theirs) && !a.has(theirs), `${second}: ${theirs}`);
  }
});

test("Orre lists Shadow Pokémon with the places that offer them", () => {
  const colosseum = read("colosseum", "encounters");
  assert.deepEqual(colosseum.Starter, { Starter: { Espeon: [25] } });
  assert.deepEqual(colosseum["Second starter"], { Gift: { Umbreon: [26] } });
  assert.deepEqual(colosseum["Mt. Battle"].Shadow, { Entei: [40] });
  const xd = read("xd", "encounters");
  assert.deepEqual(xd.Starter, { Starter: { Eevee: [10] } });
  assert.deepEqual(Object.keys(xd["Rock Poké Spot"]["Poké Spot"]), ["Sandshrew", "Gligar", "Trapinch"]);
  const shadows = (list) => new Set(Object.values(list).flatMap((area) => Object.keys(area.Shadow ?? {}))).size;
  assert.deepEqual([shadows(colosseum), shadows(xd)], [48, 83]);
  assert.deepEqual(read("colosseum", "trainers").Evice[0].at(-1), ["Tyranitar", 55]);
});
