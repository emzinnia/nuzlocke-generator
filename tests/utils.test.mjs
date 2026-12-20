import test from "node:test";
import assert from "node:assert/strict";
import { gridPosition, squareCrop } from "../src/utils/layout.ts";
import {
  boxedMembers,
  isLevel,
  isSlot,
  openPartySlot,
  partyMembers,
  searchKey,
  slotTaken,
} from "../src/utils/pokemon.ts";

test("Pokémon searches handle accents, punctuation, gender and form names", () => {
  assert.equal(searchKey("Pokémon Let’s Go, Pikachu!"), "letsgopikachu");
  assert.equal(searchKey("Ho-Oh"), searchKey("Ho Oh"));
  assert.equal(searchKey("Nidoran♀"), searchKey("nidoran-f"));
  assert.notEqual(searchKey("Nidoran♀"), searchKey("Nidoran♂"));
  assert.equal(searchKey("Giratina Origin"), searchKey("giratina-origin"));
});

test("every party arrangement picks the lowest vacancy, ignoring boxed members", () => {
  const slots = [1, 2, 3, 4, 5, 6];
  for (let mask = 0; mask < 64; mask++) {
    const occupied = slots.filter((slot) => mask & (1 << (slot - 1)));
    const members = [0, ...occupied.reverse(), 0].map((slot) => ({ slot }));
    assert.equal(openPartySlot(members), slots.find((slot) => !occupied.includes(slot)) ?? 0);
  }
});

test("party helpers leave the roster in save order and allow shared box slots", () => {
  const members = [
    { id: "a", slot: 6 },
    { id: "b", slot: 0 },
    { id: "c", slot: 2 },
  ];
  assert.deepEqual(
    partyMembers(members).map((m) => m.id),
    ["c", "a"],
  );
  assert.deepEqual(
    members.map((m) => m.id),
    ["a", "b", "c"],
  );
  assert.equal(slotTaken(members, 0), false);
  assert.equal(slotTaken(members, 6, "a"), false);
  assert.equal(slotTaken(members, 6, "b"), true);
  assert.ok(isSlot(0) && isSlot(6) && !isSlot(7));
  assert.ok(isLevel(1) && isLevel(100) && !isLevel(0) && isLevel(255) && !isLevel(256));
  for (const value of [-1, 1.5, NaN, "2", null]) assert.ok(!isSlot(value) && !isLevel(value));
});

test("portrait geometry keeps slot positions and centers integer crops", () => {
  assert.deepEqual(gridPosition(0, 3), { column: 0, row: 0 });
  assert.deepEqual(gridPosition(5, 3), { column: 2, row: 1 });
  assert.deepEqual(squareCrop(420, 371), { x: 24, y: 0, width: 371, height: 371 });
  assert.deepEqual(squareCrop(482, 500), { x: 0, y: 9, width: 482, height: 482 });
  assert.throws(() => gridPosition(0, 0), RangeError);
  assert.throws(() => gridPosition(-1, 3), RangeError);
  assert.throws(() => squareCrop(0, 1), RangeError);
});

test("box grouping skips the party and preserves boxed order and the legacy destination", () => {
  const roster = [{ slot: 0, box: "champs" }, { slot: 1 }, { slot: 0 }, { slot: 0, box: "champs" }];
  const groups = boxedMembers(roster);
  assert.equal(groups.size, 2);
  assert.deepEqual(groups.get("0"), [roster[2]]);
  assert.deepEqual(groups.get("champs"), [roster[0], roster[3]]);
});
