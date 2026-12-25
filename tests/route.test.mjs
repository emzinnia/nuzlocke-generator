import { test } from "node:test";
import assert from "node:assert/strict";
import { games } from "../src/games.ts";
import { journeyFor } from "../src/journey.ts";
import { routeOf, travelled } from "../src/route.ts";
import { journalText } from "../src/journal.ts";
import { createRun } from "../src/library.ts";
import { newRun } from "../src/api.ts";

test("every game's route covers each stop once, in chapters without gaps", () => {
  for (const game of Object.keys(games)) {
    const journey = journeyFor(game);
    const { chapters, stops, forks } = routeOf(journey);
    assert.deepEqual(stops.flatMap((s) => s.steps), journey.steps, game);
    let next = 0;
    for (const { title, from, to } of chapters) {
      assert(title && from === next && to >= from, `${game}: ${title}`);
      next = to + 1;
    }
    assert.equal(next, stops.length, game);
    // Nothing a run must beat is marked as optional.
    for (const boss of journey.bosses)
      assert(!stops.find((s) => s.steps.includes(boss)).optional, `${game}: ${boss}`);
    for (const [i, fork] of forks.entries()) {
      assert(fork.paths.length > 1, game);
      const all = fork.paths.flat();
      assert(all.every((n) => stops[n].fork === i && fork.paths[stops[n].path].includes(n)), game);
      // Chapters never end partway through a fork unless its paths run side by side.
      if (fork.kind !== "tracks") assert.equal(stops[fork.from].chapter, stops[fork.to].chapter, game);
    }
  }
});

test("known forks and chapters land where the games put them", () => {
  const red = routeOf(journeyFor("red"));
  const names = (route, path) => path.map((i) => route.stops[i].steps[0]);
  const [bill, , cities] = red.forks;
  assert.deepEqual(bill.paths.map((p) => names(red, p)), [["Route 24", "Route 25"], ["Misty"]]);
  assert.equal(cities.kind, "any");
  assert.deepEqual(red.chapters.map((c) => c.title), [
    "Brock", "Misty", "Lt. Surge", "Erika", "Koga and Sabrina", "Blaine", "Giovanni", "Pokémon League", "Postgame",
  ]);
  const paldea = routeOf(journeyFor("scarlet"));
  assert.deepEqual(paldea.forks[0].names, ["Victory Road", "Path of Legends", "Starfall Street"]);
  assert.equal(names(paldea, paldea.forks[0].paths[0])[0], "Katy");
});

test("a run's results and journal follow its log", () => {
  const run = createRun(newRun({ game: "red", guided: true }));
  const id = crypto.randomUUID();
  run.title = "Run *one*";
  run.members.push({ id, species: "Pidgey", name: "Kiwi", level: 3, slot: 1, versions: {} });
  const entry = (step, kind, more) => ({ id: crypto.randomUUID(), step, kind, ...more });
  run.journal = [
    { id, step: "Route 1", kind: "catch", species: "Pidgey", method: "Grass", level: 3 },
    entry("Route 22", "skip"),
    entry("Brock", "loss", { deaths: [id], causes: { [id]: "Bide" } }),
    entry("Brock", "note", { note: "Bring <water>" }),
    entry("Brock", "win", { deaths: [] }),
  ];
  const trail = travelled(run);
  const at = (step) => trail.find((s) => s.step === step);
  assert.equal(at("Route 1").caught, id);
  assert.equal(at("Route 22").skipped, true);
  const { done, losses, deaths, notes } = at("Brock");
  assert.deepEqual({ done, losses, deaths, notes }, { done: true, losses: 1, deaths: 1, notes: 1 });
  assert.equal(
    journalText(run),
    `# Run \\*one\\*

Red · 1 badge · 1 death

## Route 1

- Caught Pidgey · Lv. 3 · Grass · “Kiwi”

## Route 22

- Skipped

## Brock

- Lost · Died · Kiwi — Bide
- Bring \\<water\\>
- Won · Boulder Badge

## Party

- Kiwi (Pidgey) · Lv. 3
`,
  );
});
