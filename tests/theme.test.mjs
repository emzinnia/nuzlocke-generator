import { test } from "node:test";
import assert from "node:assert/strict";
import { initial } from "../src/run.ts";
import { cardData, classic, presets, isTheme, readTheme, allFields } from "../src/themes/theme.ts";
import { timelineDefaults, timelineStyle } from "../src/themes/timeline-style.ts";

test("older themes gain the compact timeline without changing their team settings", () => {
  const old = Object.fromEntries(Object.entries(classic).filter(([key]) => !key.startsWith("timeline")));
  old.css = ".title{color:blue}";
  assert.ok(isTheme(old));
  assert.deepEqual(readTheme(old), { ...old, ...timelineDefaults });
  assert.deepEqual(timelineStyle(old), timelineDefaults);
  const custom = { ...old, timelineLayout: "Cards", timelineTotals: false, timelineCss: ".event{padding:6px}" };
  assert.equal(readTheme(custom).css, old.css);
  assert.equal(readTheme(custom).timelineCss, custom.timelineCss);
  assert.equal(timelineStyle(custom).timelineTotals, false);
  assert.equal(timelineStyle().timelineTotals, true);
  assert.ok(isTheme({ ...old, timelineCss: "a".repeat(256_000) }));
});

test("trainer and game text only appear when requested in a custom line", () => {
  const run = initial();
  const member = run.members[0];
  const template = "{trainerTitle} {trainerName} #{trainerId} · {playTime}/{totalTime} · {money} · {expShareStatus}";
  const original = cardData(run, member, "", allFields);
  assert.equal(cardData(run, member, "{trainerName}").line, "");
  run.trainer = {
    title: "Ace", name: "Leaf", id: "00010", notes: "Private", time: "1:20",
    totalTime: "121:00", money: "₽300", expShareStatus: "On",
  };
  assert.deepEqual(cardData(run, member, "", allFields), original);
  assert.equal(cardData(run, member, template).line, "Ace Leaf #00010 · 1:20/121:00 · ₽300 · On");
  assert.equal(cardData(run, member, "{trainerNotes}").line, "Private");
});

test("theme values stay within supported bounds", () => {
  assert.ok(presets.every(isTheme));
  assert.ok(isTheme({ ...classic, css: "x".repeat(256_000) }));
  for (const unsafe of [
    { layout: "Wide" },
    { background: "red;}" },
    { font: "constructor" },
    { radius: -1 },
    { css: "x".repeat(256_001) },
    { title: "yes" },
  ])
    assert.equal(isTheme({ ...classic, ...unsafe }), false);
});

test("templates use current species, recorded details and only selected fields", () => {
  const run = initial();
  const member = run.members[0];
  member.details = {
    number: "111",
    nature: "Timid",
    notes: "private",
    move1: "Gust",
    "HP Stat": "35",
  };
  const template = "{dex} {name} {species} {types} {nature} {moves} {HP Stat} {game}";
  assert.equal(
    cardData(run, member, template).line,
    "#016 Pip Pidgey Normal / Flying Timid Gust 35 Red",
  );
  member.species = "Pikachu";
  assert.equal(cardData(run, member, "{number} {types}").line, "025 Electric");
  member.species = "CustomMon";
  assert.equal(cardData(run, member, "{dex}{number}{missing}{constructor}").line, "");
  member.details.type1 = "Fire";
  assert.equal(cardData(run, member, "{types}").line, "Fire");
});

test("legacy themes keep templates or migrate single field selections", () => {
  const { fields, ...preset } = classic;
  const old = { ...preset, level: true, dex: true, detail: "{types}" };
  assert.deepEqual(readTheme(old).fields, [...fields, "dex", "types"]);
  assert.equal(readTheme(old).detail, "");
  assert.equal(readTheme({ ...old, detail: "{nature} · {item}" }).detail, "{nature} · {item}");
  assert.equal(readTheme({ ...classic, fields: ["notes", "notes"] }), undefined);
  assert.equal(readTheme({ ...classic, fields: ["hidden"] }), undefined);
});
test("all fields show available values, catch defaults, moves, and separate stat rows", () => {
  const run = initial(),
    member = run.members[0];
  member.details = {
    ability: "Keen Eye",
    move1: "Gust",
    move3: "Fly",
    extraMoves: "Sky Attack",
    shiny: "1",
    notes: "Won!",
    extra: "Ribbon",
    "Atk IV": "0",
    "HP Stat": "15",
    "Spe EV": "252",
  };
  run.journal = [
    { kind: "catch", id: member.id, step: "Route 1", level: 3, method: "Walking" },
    { kind: "death", deaths: [member.id], causes: { [member.id]: "Bide" } },
  ];
  const data = cardData(run, member, "{met} · {metLevel}", allFields);
  assert.equal(data.line, "Route 1 · 3");
  assert.deepEqual(data.traits, ["Shiny"]);
  assert.equal(data.headline, "Pidgey");
  const values = Object.fromEntries(data.sections.flat().map((f) => [f.key, f.value]));
  assert.deepEqual(values, {
    ability: "Keen Eye",
    moves: "Gust · Fly · Sky Attack",
    origin: "Red",
    met: "Route 1",
    metLevel: "3",
    method: "Walking",
    cause: "Bide",
    notes: "Won!",
    extra: "Ribbon",
  });
  assert.deepEqual(
    data.numbers.map((r) => r.values.filter(Boolean)),
    [["15"], ["0"], ["252"]],
  );
  const limited = cardData(run, member, "", ["ability", "IV"]);
  assert.deepEqual(
    limited.sections.flat().map((f) => f.key),
    ["ability"],
  );
  assert.deepEqual(
    limited.numbers.map((r) => r.key),
    ["IV"],
  );
  assert.equal(limited.name, "");
  assert.deepEqual(limited.traits, []);
});

test("styles that listed the retired date of death still load, without drawing it", () => {
  const fields = [...classic.fields, "deathDate"];
  assert.ok(isTheme({ ...classic, fields }));
  assert.ok(!allFields.includes("deathDate"));
  const run = initial();
  const member = { ...run.members[0], details: { deathDate: "2026-01-02" } };
  assert.doesNotMatch(JSON.stringify(cardData(run, member, "", fields)), /2026-01-02/);
});
