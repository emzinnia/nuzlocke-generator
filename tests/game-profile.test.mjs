import { test } from "node:test";
import assert from "node:assert/strict";
import { gameProfile, previewGameProfile } from "../src/game-profiles/profile.ts";
import { newRun } from "../src/api.ts";
import { createRun } from "../src/library.ts";
import { initial } from "../src/run.ts";
import { decodeSave, encodeSave } from "../src/save.ts";
import { games } from "../src/games.ts";

const original = { format: "nuzlocke-game-profile", version: 1, game: "emerald" };
test("game profile strips all personal history and preserves a hack's reusable settings", () => {
  const run = initial();
  run.trainer = { name: "Private", id: "23456", money: "200", stats: "Private: 3", levelCap: "20",
    image: "https://private.example/trainer", notes: "Private", areas: "Ruins", hiddenAreas: "Route 1",
    checkpoints: "[x] Bronze | champion-ribbon\n[x] Boulder Badge", types: "Wind #FF2299", moveTypes: "Gust | Wind" };
  run.rules = { enabled: ["dupes", "faint"], notes: "Private", wording: { faint: "Private" } };
  const profile = gameProfile(run);
  assert.doesNotMatch(JSON.stringify(profile), /[Pp]rivate|23456|200|Pip|Fern|Boulder|earned|revision|trainer/);
  assert.deepEqual(profile.types, [{ name: "Wind", color: "#ff2299" }]);
  assert.deepEqual(profile.moves, [{ name: "Gust", type: "Wind" }]);
  assert.deepEqual(profile.checkpoints, [{ name: "Bronze", icon: "champion-ribbon" }]);
  assert.equal(profile.levelCap, 20);
  const result = previewGameProfile(profile);
  const copy = createRun(newRun(result.create));
  assert.deepEqual(copy.members, []);
  assert.deepEqual(copy.journal, []);
  assert.deepEqual(gameProfile(copy), profile);
  assert.equal(copy.trainer.checkpoints, "[ ] Bronze | champion-ribbon");
  assert.equal(result.areas.includes("Route 1"), false);
  profile.rules.enabled.pop();
  assert.equal(run.rules.enabled.length, 2);
});
test("game profiles can replace the area list for every base game and round-trip through a portable run", () => {
  for (const game of Object.keys(games)) {
    const { areas, create, profile } = previewGameProfile({
      ...original, game, baseAreas: false, customGame: { name: "World", gen: 9 },
      partySize: 8, areas: ["New north", "New south"], checkpoints: [{ name: "Warden" }],
    });
    assert.deepEqual(areas, ["New north", "New south"], game);
    const run = createRun(newRun(create));
    assert.deepEqual(gameProfile(run), profile, game);
    assert.deepEqual(decodeSave(encodeSave(run)).trainer, run.trainer);
  }
});
test("game profiles fail closed on malformed data, inherited badges and settings that would be lost", () => {
  for (const change of [
    { script: "eval" }, { version: 0 }, { name: "Extra" }, { customGame: { name: "World", gen: 10 } },
    { customGame: { name: "World", gen: 4 }, strict: true }, { areas: ["Lost", "lost"] },
    { areas: ["A\nB"] }, { areas: ["a".repeat(81)] }, { levelCap: 0 }, { partySize: 31 },
    { types: [{ name: "Wind", color: "red" }] }, { rules: { notes: "private" } },
    { checkpoints: [{ name: "Stone Badge" }] }, { checkpoints: [{ name: "Boss", earned: true }] },
    { checkpoints: [{ name: "Boss", icon: "https://example.com" }] },
    { areas: Array.from({ length: 501 }, (_, i) => "Route " + i) },
  ]) assert.throws(() => previewGameProfile({ ...original, ...change }), (e) => [400, 422].includes(e.status));
});
