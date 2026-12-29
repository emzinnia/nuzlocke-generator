// Rebuild with node tools/black-white-trainers.mjs <pokeblack checkout>.
// squiddonaut/pokeblack 67d91a78b16caccbd4fbecdddf8a74c823d208a6, asm/unk_0201FC1C.s.
// Only the derived IV and nature of each Pokémon in a guided battle go into the editor.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import dex from "../data/core/pokemon.json" with { type: "json" };

// Nature IDs in the games, in contrast to the alphabetized editor menu.
const natures = [
  "Hardy", "Lonely", "Brave", "Adamant", "Naughty",
  "Bold", "Docile", "Relaxed", "Impish", "Lax",
  "Timid", "Hasty", "Serious", "Jolly", "Naive",
  "Modest", "Mild", "Quiet", "Bashful", "Rash",
  "Calm", "Gentle", "Sassy", "Careful", "Quirky",
];

export function trainerStats(id, trainerClass, species, level, difficulty) {
  // FUN_0202A4B4 scales one byte into all six IVs, then builds the personality
  // from a fresh seed for this Pokémon. Each iteration keeps all 64 bits.
  const iv = Math.floor(difficulty * 31 / 255);
  let seed = BigInt(id + species + level + difficulty);
  for (let i = 0; i < trainerClass; i++)
    seed = BigInt.asUintN(64, seed * 0x5d588b656c078965n + 0x269ec3n);
  // FUN_0202A9F4 discards the low byte (gender and ability) before taking
  // the remainder. N's Reshiram and Zekrom have explicit nature IDs.
  const high = Number(trainerClass ? seed >> 48n : seed);
  const nature = id === 586 && species === 643 ? 13 : id === 587 && species === 644 ? 10 : high % 25;
  return [iv, natures[nature]];
}

// Both versions list these same archives in their files.sha1 manifests.
function archive(root, file, hash) {
  const bytes = readFileSync(join(root, "files/a/0/9", file));
  assert.equal(createHash("sha1").update(bytes).digest("hex"), hash, `Unexpected trainer archive ${file}`);
  const start = bytes.indexOf("GMIF") + 8;
  const count = bytes.readUInt32LE(24);
  return Array.from({ length: count }, (_, i) => {
    const at = 28 + i * 8;
    return bytes.subarray(start + bytes.readUInt32LE(at), start + bytes.readUInt32LE(at + 4));
  });
}

function trainers(root) {
  const headers = archive(root, "2", "4f4b1251427a522e31acb24c72bacf5319bc2a2e");
  const teams = archive(root, "3", "296bd091f64065a3ae83b3d028b026a22e9d6979");
  // Record zero is reserved. Optional move and item fields change the stride.
  return headers.slice(1).map(([flags, trainerClass, , size], index) => {
    const id = index + 1;
    const stride = 8 + (flags & 1 ? 8 : 0) + (flags & 2 ? 2 : 0);
    assert.equal(teams[id].length, size * stride, `Trainer ${id}`);
    const party = Array.from({ length: size }, (_, i) => {
      const row = teams[id].subarray(i * stride);
      const species = row.readUInt16LE(4), level = row.readUInt16LE(2);
      return { name: dex[species - 1], level, stats: trainerStats(id, trainerClass, species, level, row[0]) };
    });
    return { trainerClass, party };
  });
}

// These teams share a roster with another trainer. Use the class to distinguish
// the rivals, N from a Youngster, and the two Opelucid leaders.
const classes = new Map([
  ["Cheren · Nuvema Town", 37], ["Bianca · Nuvema Town", 38], ["N · Accumula Town", 40],
  ["Drayden", 56], ["Iris", 55],
]);

function match(available, step, party) {
  const matches = [];
  for (const t of available) {
    if (classes.has(step) && classes.get(step) !== t.trainerClass) continue;
    if (t.party.length !== party.length) continue;
    // The editor sometimes has a different order. Consume each slot once, even
    // when the same Pokémon appears twice at the same level (Elesa's Emolga).
    const left = [...t.party];
    const row = [];
    for (const [species, level] of party) {
      const i = left.findIndex((m) => m.name === species && m.level === level);
      if (i === -1) break;
      row.push(left.splice(i, 1)[0].stats);
    }
    if (!left.length) matches.push(row);
  }
  assert.equal(matches.length, 1, `${step}: expected one trainer for ${JSON.stringify(party)}, found ${matches.length}`);
  return matches[0];
}

if (import.meta.main) {
  if (!process.argv[2]) throw Error("Give the path to the pokeblack checkout.");
  const available = trainers(process.argv[2]);
  for (const game of ["black", "white"]) {
    const path = `data/games/${game}`;
    const fights = JSON.parse(readFileSync(path + "/trainers.json", "utf8"));
    const lines = Object.entries(fights).map(([step, choices]) => {
      const rows = Object.entries(choices).map(([key, party]) => [key, match(available, step, party)]);
      const fight = Array.isArray(choices) ? rows.map(([, party]) => party) : Object.fromEntries(rows);
      return `  ${JSON.stringify(step)}: ${JSON.stringify(fight)}`;
    });
    writeFileSync(path + "/ivs.json", "{\n" + lines.join(",\n") + "\n}\n");
  }
}
