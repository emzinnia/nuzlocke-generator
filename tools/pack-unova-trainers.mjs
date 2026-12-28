// Build the offline timeline pack from the Gen 5 VS Sprites collection.
// Pokémon artwork © The Pokémon Company, Nintendo, Creatures and GAME FREAK.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const folder = process.argv[2];
if (!folder) throw Error('Usage: node tools/pack-unova-trainers.mjs "/path/to/Gen 5 VS Sprites"');
const sources = {
  LEADER: "Cilan Chili Cress Lenora Burgh Elesa Elesa2 Clay Skyla Brycen Drayden Iris Cheren Roxie Marlon",
  ELITEFOUR: "Shauntal Grimsley Caitlin Marshal",
  CHAMPION: "Alder",
  PLASMA: "Colress Ghetsis Ghetsis2",
  POKEMONTRAINER: "Bianca Cheren Hugh N",
};
function image(file) {
  const bytes = readFileSync(join(folder, file + ".png"));
  const width = bytes.readUInt32BE(16);
  if (bytes.toString("ascii", 1, 4) !== "PNG" || ![128, 256].includes(width) || bytes.readUInt32BE(20) !== width / 2)
    throw Error("Expected a 2:1 VS sprite for " + file);
  return "data:image/png;base64," + bytes.toString("base64");
}
const portraits = {};
for (const [role, names] of Object.entries(sources)) {
  for (const name of names.split(" ")) {
    const key = name === "Cheren" && role === "LEADER" ? "Cheren2" : name;
    const portrait = image("vsTrainer_" + role + "_" + name);
    const bar = role === "LEADER" && name !== "Iris" ? image("vsBar_LEADER_" + name.replace(/2$/, "")) : undefined;
    portraits[key] = { portrait, bar };
  }
}
writeFileSync(new URL("../src/assets/unova-trainers.json", import.meta.url), JSON.stringify(portraits, null, 2) + "\n");
