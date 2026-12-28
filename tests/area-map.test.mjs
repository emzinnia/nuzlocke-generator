import { test } from "node:test";
import assert from "node:assert/strict";
import { newRun } from "../src/api.ts";
import { areas } from "../src/api-data.ts";
import { centerOf, mapOf, mapsFor } from "../src/area-map.ts";
import { terrainOf } from "../src/area-terrain.ts";
import { games } from "../src/games.ts";
import { journeyFor } from "../src/journey.ts";
import { createRun } from "../src/library.ts";

// Roaming Pokémon, trades and places that move or lie off the region map.
const nowhere = [
  /^Roaming |\(Roaming\)$|^Egg$|^In-game trade$|^Soaring in the sky$/,
  /^Grand Underground /,
  /^(Sinjoh Ruins|Distortion World|Birth Island|Faraway Island|Navel Rock|Marine Cave|Terra Cave)$/,
  /^(Crescent Isle|Fabled Cave|Gnarled Den|Mirage (Cave|Forest|Mountain)|Nameless Cavern|Pathless Plain|Trackless Forest)$/,
  /^(Glacier Room|(Iceberg|Iron|Rock Peak) Chamber|Iron Room|Nature (Preserve|Sanctuary)|Rocky Mountain Room|Underground Ruins)$/,
  /^(Poké Pelago|Ultra Megalopolis|Ultra Space|Ultra Space Wilds|Second starter|Lumiose City)$/,
  /^(Max Dens in the Galar Wild Area|Random caves across the Isle of Armor)$|^Hyperspace /,
  // Hisui's five areas are whole maps.
  /^(Obsidian Fieldlands|Crimson Mirelands|Cobalt Coastlands|Coronet Highlands|Alabaster Icelands)$/,
];

test("every area is on its map or has no fixed spot", () => {
  for (const game of Object.keys(games)) {
    assert(mapsFor(game).length, game);
    const lost = Object.keys(journeyFor(game).encounters).filter(
      (name) => name !== "Starter" && !mapOf(game, name) && !nowhere.some((p) => p.test(name)),
    );
    assert.deepEqual(lost, [], game);
  }
});

test("places fit their map, keep apart and appear once in a game", () => {
  for (const game of Object.keys(games)) {
    const { encounters } = journeyFor(game);
    const names = mapsFor(game).flatMap((m) => m.places.map((p) => p.name));
    assert.equal(new Set(names).size, names.length, game);
    for (const { id, size, places, ground = [] } of mapsFor(game)) {
      for (const { kind, points } of ground) assert(["land", "water"].includes(kind) && points.length > 2 && points.flat().every(Number.isFinite), id);
      for (const p of places) {
        assert.equal([p.at, p.line, p.box].filter(Boolean).length, 1, p.name);
        const [x, y] = centerOf(p);
        assert(x >= 0 && y >= 0 && x <= size[0] && y <= size[1], `${id}: ${p.name}`);
      }
      const points = places.filter((p) => p.at && Object.hasOwn(encounters, p.name));
      for (const [i, a] of points.entries())
        for (const b of points.slice(0, i)) assert(Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) > 0.68, `${game}: ${a.name} covers ${b.name}`);
    }
  }
});

test("a game sees only its own version of a place", () => {
  const at = (game, name) => mapsFor(game).flatMap((m) => m.places).find((p) => p.name === name);
  assert.notDeepEqual(at("black", "Victory Road").at, at("black-2", "Victory Road").at);
  assert.equal(at("crystal", "Route 47"), undefined);
  assert(at("heartgold", "Route 47"));
  assert.equal(mapOf("gold", "Victory Road"), "johto");
  assert.equal(mapOf("red", "victory road"), "kanto");
  assert.deepEqual(mapsFor("sword").map((m) => m.id), ["galar-south", "galar-north", "isle-of-armor", "crown-tundra"]);
  assert(at("scarlet", "Naranja Academy") && !at("scarlet", "Uva Academy"));
  assert(at("colosseum", "The Under Subway") && !at("xd", "The Under Subway"));
  assert.deepEqual(mapsFor("radical-red").map((m) => m.id), ["kanto", "sevii-1"]);
});

test("the areas response returns its own copy of the maps", () => {
  const run = createRun(newRun({ game: "emerald", title: "A" }));
  const first = areas(run);
  first.maps[0].places.length = 0;
  assert(areas(run).maps[0].places.length > 50);
  assert.equal(first.areas.find((a) => a.name === "Roaming Hoenn").map, undefined);
});

test("the land is drawn the same way every time, under every town and clear of sea routes", () => {
  // Counts crossings of the outline to the right of a point. Curves are close enough to their end points.
  const covers = (path, [x, y]) => {
    let within = false;
    for (const loop of path.split("Z").filter(Boolean)) {
      const points = [...loop.matchAll(/(-?[\d.]+) (-?[\d.]+)(?=Q|$)/g)].map((m) => [+m[1], +m[2]]);
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [[ax, ay], [bx, by]] = [points[i], points[j]];
        if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) within = !within;
      }
    }
    return within;
  };
  for (const game of ["black", "black-2", "emerald", "platinum", "heartgold", "firered", "x", "sun", "scarlet"])
    for (const map of mapsFor(game)) {
      const terrain = terrainOf(map);
      for (const p of map.places) if (p.kind === "town" && p.at) assert(covers(terrain.land, p.at), `${map.id}: ${p.name}`);
    }
  const [unova] = mapsFor("black");
  assert.deepEqual(terrainOf(unova), terrainOf(unova));
  const { land } = terrainOf(unova);
  assert(!covers(land, [0, 0]) && !covers(land, [12.9, 5.5]), "open sea and the river under Tubeline Bridge");
  assert(!covers(terrainOf(mapsFor("firered")[0]).land, [8, 14.6]), "Route 20");
});
