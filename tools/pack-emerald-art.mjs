// From a clean pret/pokeemerald checkout at d2e25d26edb99e4341377c8c42af1c41e452a635.
// All artwork © The Pokémon Company. This tool only selects original frames and palettes.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crc32, deflateSync, inflateSync } from "node:zlib";
import { searchKey } from "../src/utils/pokemon.ts";

const root = process.argv[2];
if (!root) throw Error("Usage: node tools/pack-emerald-art.mjs /path/to/pokeemerald");
const text = path => readFileSync(join(root, path), "utf8");
const art = {};
function chunk(name, bytes) {
  const out = Buffer.alloc(bytes.length + 12);
  out.writeUInt32BE(bytes.length);
  out.write(name, 4);
  bytes.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, -4)), out.length - 4);
  return out;
}

// The source sheets are 4-bit indexed PNGs with one unfiltered IDAT.
// Keep the original pixel indices. Index zero is transparent on the GBA.
function add(key, path, { pal, size, x = 0, y = 0 } = {}) {
  const png = readFileSync(join(root, path));
  const header = png.subarray(16, 29);
  const width = header.readUInt32BE(), height = header.readUInt32BE(4);
  const w = size ?? width, h = size ?? height;
  if (header[8] !== 4 || header[9] !== 3 || header[12] || x % 2 || x + w > width || y + h > height) throw Error(path);
  const part = name => {
    const i = png.indexOf(name);
    if (i < 0 || i !== png.lastIndexOf(name)) throw Error(path);
    return png.subarray(i + 4, i + 4 + png.readUInt32BE(i - 4));
  };
  const palette = pal ? Buffer.from(text(pal).trim().split(/\s+/).slice(3).map(Number)) : part("PLTE");
  if (palette.length !== 48) throw Error(pal ?? path);
  const raw = inflateSync(part("IDAT")), stride = 1 + width / 2;
  const data = Buffer.alloc((1 + w / 2) * h);
  for (let i = 0; i < h; i++) {
    const row = (i + y) * stride, start = row + 1 + x / 2;
    if (raw[row] !== 0) throw Error("Unexpected PNG filter in " + path);
    raw.copy(data, i * (1 + w / 2) + 1, start, start + w / 2);
  }
  header.writeUInt32BE(w);
  header.writeUInt32BE(h, 4);
  art[key] = Buffer.concat([
    png.subarray(0, 8), chunk("IHDR", header), chunk("PLTE", palette), chunk("tRNS", Buffer.of(0)),
    chunk("IDAT", deflateSync(data, { level: 9 })), chunk("IEND", Buffer.alloc(0)),
  ]).toString("base64");
}

const mon = "graphics/pokemon/";
const species = [...text("include/constants/pokedex.h").matchAll(/^ +NATIONAL_DEX_(\w+),/gm)]
  .slice(1, 387).map(m => m[1]);
const palettes = new Map([...text("src/pokemon_icon.c").matchAll(/\[SPECIES_(\w+)\] = ([0-2]),/g)]
  .map(([, id, palette]) => [id, mon + "icon_palettes/icon_palette_" + palette + ".pal"]));
function front(id, folder, colors = folder, file = "front", y = 0) {
  for (const variant of ["normal", "shiny"])
    add(variant + "/" + id, mon + folder + "/" + file + ".png", {
      pal: mon + colors + "/" + variant + ".pal", size: 64, y,
    });
}
function icon(id, folder, species, file = "icon") {
  const pal = palettes.get(species);
  if (!pal) throw Error("Missing icon palette for " + species);
  add("icon/" + id, mon + folder + "/" + file + ".png", { pal, size: 32 });
}
for (const [i, name] of species.entries()) {
  const folder = name.toLowerCase();
  if (name === "UNOWN") continue;
  front(i + 1, name === "CASTFORM" ? "castform/normal" : folder);
  icon(i + 1, folder, name);
}
for (const letter of [..."abcdefghijklmnopqrstuvwxyz", "exclamation", "question"]) {
  const folder = "unown/" + (letter.length > 1 ? letter + "_mark" : letter);
  front("201-" + letter, folder, "unown");
  icon("201-" + letter, folder, "UNOWN");
}
for (const weather of ["rainy", "sunny", "snowy"]) front("351-" + weather, "castform/" + weather);
front("386-speed", "deoxys", "deoxys", "anim_front", 64);
icon("386-speed", "deoxys", "DEOXYS", "icon_speed");
icon("egg", "egg", "EGG");
add("normal/egg", mon + "egg/front.png", { pal: mon + "egg/normal.pal" });

const types = "normal fighting flying poison ground rock bug ghost steel fire water grass electric psychic ice dragon dark";
for (const name of types.split(" ")) add("type/" + name, "graphics/types/" + (name === "fighting" ? "fight" : name) + ".png");
const badges = "Stone Knuckle Dynamo Heat Balance Feather Mind Rain".split(" ");
badges.forEach((name, i) => add("badge/" + name, "graphics/trainer_card/badges.png", { x: i * 16, size: 16 }));

// Some items share a drawing but use different palettes.
const files = new Map([...text("src/data/graphics/items.h").matchAll(/(gItemIcon\w+)\[\] = INCGFX_U32\("([^"]+)"/g)]
  .map(([, id, path]) => [id, path]));
const items = text("src/data/item_icon_table.h").matchAll(/\[ITEM_(\w+)\] = \{(gItemIcon_\w+), (gItemIconPalette_\w+)\}/g);
for (const [, name, picture, palette] of items) {
  if (picture === "gItemIcon_QuestionMark") continue;
  if (!files.has(palette)) throw Error(palette);
  add("item/" + searchKey(name), files.get(picture), { pal: files.get(palette) });
}
const trainers = {
  May: "may", Brendan: "brendan", Wally: "wally", "Steven Stone": "steven",
  Roxanne: "leader_roxanne", Brawly: "leader_brawly", Wattson: "leader_wattson",
  Flannery: "leader_flannery", Norman: "leader_norman", Winona: "leader_winona",
  "Tate and Liza": "leader_tate_and_liza", Juan: "leader_juan",
  Archie: "aqua_leader_archie", Matt: "aqua_admin_m", Shelly: "aqua_admin_f",
  Maxie: "magma_leader_maxie", Tabitha: "magma_admin",
  Sidney: "elite_four_sidney", Phoebe: "elite_four_phoebe", Glacia: "elite_four_glacia",
  Drake: "elite_four_drake", Wallace: "champion_wallace",
};
for (const [name, file] of Object.entries(trainers)) {
  // Only these three use separate palettes in src/data/graphics/trainers.h.
  const pal = ["brendan", "may", "wally"].includes(file) ? "graphics/trainers/palettes/" + file + ".pal" : undefined;
  add("trainer/" + searchKey(name), "graphics/trainers/front_pics/" + file + ".png", { pal });
}
writeFileSync(new URL("../src/assets/emerald-art.json", import.meta.url), JSON.stringify(art, null, 2) + "\n");
