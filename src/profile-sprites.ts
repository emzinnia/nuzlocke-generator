import { searchKey } from "./utils/pokemon.ts";
import type { Field } from "./run.ts";
import grass from "./img/grass.png";
import surf from "./img/surf.png";
import fishing from "./img/fishing.png";
import trade from "./img/trade.png";
import starter from "./img/starter.png";
import egg from "./assets/icons/pokemon/egg.png";

// Resolve only local assets. Free-form values without a sprite stay plain text.
const sprites = new Map<string, string>();
const images = import.meta.glob<string>(
  [
    "./assets/icons/{hold-item,pokeball,tera,type-symbols}/*.png",
    "./assets/icons/types/*.{png,svg}",
    "./img/checkpoints/*-badge.png",
  ],
  { eager: true, import: "default" },
);
export const badgeNames: string[] = [];
for (const [path, src] of Object.entries(images)) {
  const [folder, file] = path.split("/").slice(-2);
  const name = file.slice(0, -4);
  if (folder === "checkpoints")
    badgeNames.push(name.replaceAll("-", " ").replace(/\b\w/g, (c) => c.toUpperCase()));
  const value = folder === "pokeball" ? name + " Ball" : name;
  sprites.set(folder + "/" + searchKey(value), src);
}
for (const [name, src] of Object.entries({ grass, surf, fishing, trade, starter, hatched: egg }))
  sprites.set("method/" + name, src);

const folders = new Map<Field, string>([
  ["item", "hold-item"],
  ["ball", "pokeball"],
  ["method", "method"],
  ["type1", "types"],
  ["type2", "types"],
  ["teraType", "tera"],
  ["badges", "checkpoints"],
  ["checkpoints", "checkpoints"],
]);
export function fieldSprite(key: Field, value: string) {
  const folder = folders.get(key);
  if (folder && value) return sprites.get(folder + "/" + searchKey(value));
}
// White symbols for use on a swatch of the type's own color.
export const typeSymbol = (type: string) => sprites.get("type-symbols/" + searchKey(type));
