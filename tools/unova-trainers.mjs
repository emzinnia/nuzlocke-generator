import { readFileSync, writeFileSync } from "node:fs";

// Nature IDs in the games, in contrast to the alphabetized editor menu.
export const natures = [
  "Hardy", "Lonely", "Brave", "Adamant", "Naughty",
  "Bold", "Docile", "Relaxed", "Impish", "Lax",
  "Timid", "Hasty", "Serious", "Jolly", "Naive",
  "Modest", "Mild", "Quiet", "Bashful", "Rash",
  "Calm", "Gentle", "Sassy", "Careful", "Quirky",
];

export function unovaStats(id, trainerClass, species, level, difficulty) {
  // Gen V scales one byte into all six IVs, then builds the personality
  // from a fresh seed for this Pokémon. Each iteration keeps all 64 bits.
  const iv = Math.floor(difficulty * 31 / 255);
  let seed = BigInt(id + species + level + difficulty);
  for (let i = 0; i < trainerClass; i++)
    seed = BigInt.asUintN(64, seed * 0x5d588b656c078965n + 0x269ec3n);
  // Gender and ability set the low byte, which is discarded for nature.
  const high = Number(trainerClass ? seed >> 48n : seed);
  return [iv, natures[high % 25]];
}

export function writeTrainerStats(game, statsFor) {
  const path = `data/games/${game}`;
  const fights = JSON.parse(readFileSync(path + "/trainers.json", "utf8"));
  const lines = Object.entries(fights).map(([step, choices]) => {
    const rows = Object.entries(choices).map(([key, party]) => [key, statsFor(step, key, party)]);
    const fight = Array.isArray(choices) ? rows.map(([, party]) => party) : Object.fromEntries(rows);
    return `  ${JSON.stringify(step)}: ${JSON.stringify(fight)}`;
  });
  writeFileSync(path + "/ivs.json", "{\n" + lines.join(",\n") + "\n}\n");
}
