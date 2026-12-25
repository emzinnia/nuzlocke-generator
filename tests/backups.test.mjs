import { test } from "node:test";
import assert from "node:assert/strict";
import { budgetFor, days, expired, lowOn, recent, weeks } from "../src/backup-policy.ts";

const hour = 60 * 60 * 1000, day = 24 * hour;
const now = new Date(2026, 5, 15, 20).getTime();
const point = (at, run = "a", size = 1) => ({ id: run + at, run, at, size });
const kept = (points, budget = Infinity) => {
  const drop = expired(points, now, budget);
  return points.filter((p) => !drop.has(p.id));
};

test("the latest backups all stay, then one a day, then one a week", () => {
  // Every hour for 120 days.
  const points = Array.from({ length: 120 * 24 }, (_, i) => point(now - i * hour));
  const left = kept(points);
  assert.deepEqual(left.slice(0, recent), points.slice(0, recent));
  const older = left.slice(recent);
  const daily = older.filter((p) => now - p.at < days * day);
  const dates = daily.map((p) => new Date(p.at).toDateString());
  assert.equal(new Set(dates).size, dates.length, "one for each day");
  assert.ok(daily.length >= days - 1 && daily.length <= days);
  const weekly = older.filter((p) => now - p.at >= days * day);
  assert.ok(weekly.length >= weeks - days / 7 - 1 && weekly.length <= weeks - days / 7 + 1);
  assert.ok(weekly.every((p) => now - p.at < weeks * 7 * day));
  // Pruning again changes nothing.
  assert.deepEqual(kept(left), left);
});

test("an old Nuzlocke keeps its last backup, and others don't use up its place", () => {
  const old = point(now - 400 * day, "old");
  const busy = Array.from({ length: 30 }, (_, i) => point(now - i * hour, "busy"));
  assert.ok(kept([...busy, old]).includes(old));
  // Over budget, history goes before anyone's only copy.
  assert.deepEqual(kept([...busy, old], 2), [busy[0], old]);
  assert.deepEqual(kept([...busy, old], 1), [busy[0]]);
});

test("low storage counts both the room left and the share used", () => {
  const MB = 1024 * 1024;
  assert.equal(lowOn({}), false);
  assert.equal(lowOn({ usage: 10 * MB, quota: 1000 * MB }), false);
  assert.equal(lowOn({ usage: 950 * MB, quota: 1000 * MB }), true);
  assert.equal(lowOn({ usage: 5 * MB, quota: 15 * MB }), true);
  assert.equal(budgetFor(), 50 * MB);
  assert.equal(budgetFor(100 * MB), 20 * MB);
});
