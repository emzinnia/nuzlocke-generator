// Run with a local PokeAPI/sprites checkout (source revision 28242b540).
// The generated pack travels with the app. All artwork © The Pokémon Company.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.argv[2];
if (!root) throw new Error("Usage: node tools/pack-bw-art.mjs /path/to/sprites");
const folder = join(root, "sprites/pokemon/versions/generation-v/black-white");
const images = {};
function add(key, path) {
  const png = readFileSync(path);
  if (png.toString("ascii", 1, 4) !== "PNG" || !png.readUInt32BE(16) || !png.readUInt32BE(20))
    throw new Error("Invalid PNG " + path);
  images[key] = png.toString("base64");
}
// The sprite archive uses separate Pokédex numbers for these forms.
const forms = [
  "386-attack", "386-defense", "386-speed", "413-sandy", "413-trash", "492-sky",
  "487-origin", "479-heat", "479-wash", "479-frost", "479-fan", "479-mow",
  "351-sunny", "351-rainy", "351-snowy", "550-blue-striped", "555-zen",
  "648-pirouette", "641-therian", "642-therian", "645-therian", "646-black",
  "646-white", "647-resolute",
];
for (const variant of ["", "shiny/"]) {
  for (let n = 1; n <= 649; n++) add(variant + n, join(folder, variant, n + ".png"));
  forms.forEach((form, i) => add(variant + form, join(folder, variant, (10001 + i) + ".png")));
  for (const sub of ["", "female/"]) {
    const dir = join(folder, variant, sub);
    for (const file of readdirSync(dir).sort()) {
      const match = /^(\d+)(-[a-z-]+)?\.png$/.exec(file);
      if (!match || +match[1] > 649 || (!sub && !match[2])) continue;
      add(variant + sub + file.slice(0, -4), join(dir, file));
    }
  }
}
const types = "normal fighting flying poison ground rock bug ghost steel fire water grass electric psychic ice dragon dark".split(" ");
types.forEach((name, i) => add("type/" + name, join(root, "sprites/types/generation-v/black-white", (i + 1) + ".png")));
writeFileSync(new URL("../src/assets/bw-art.json", import.meta.url), JSON.stringify(images, null, 2) + "\n");
