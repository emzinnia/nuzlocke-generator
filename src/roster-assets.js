import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import names from "../data/core/pokemon.json" with { type: "json" };
import forms from "../data/core/forms.json" with { type: "json" };

// Package available sprites locally so alternate appearances work offline.
const folder = resolve(import.meta.dirname, "assets/icons/pokemon");
const pngData = (path) => "data:image/png;base64," + readFileSync(path).toString("base64");
function shinyIcon(key) {
  const path = resolve(folder, "shiny", key + ".png");
  return existsSync(path) ? pngData(path) : undefined;
}
export function rosterAssets() {
  let build = false;
  return {
    name: "roster-art",
    configResolved(config) {
      build = config.command === "build";
    },
    resolveId(id) {
      if (id === "virtual:roster-art") return "\0" + id;
    },
    load(id) {
      if (id !== "\0virtual:roster-art") return;
      const art = resolveRoster(build ? (file) => this.emitFile(file) : undefined);
      return "export default " + JSON.stringify(art);
    },
  };
}

// Form names in the art files that differ from the app's.
const artAliases = { "-school": "-schooling", "-lowkey": "-low-key" };

export function resolveRoster(emit) {
  const art = {};
  const regular = new Set(readdirSync(resolve(folder, "regular")));
  for (const [index, name] of names.entries()) {
    const key = name
      .toLowerCase()
      .normalize("NFD")
      .replaceAll("♀", "-f")
      .replaceAll("♂", "-m")
      .replace(/[^a-z0-9 -]/g, "")
      .replaceAll(" ", "-");
    const png = readFileSync(
      resolve(import.meta.dirname, "assets/icons/pokemon/regular", key + ".png"),
    );
    const icon = "data:image/png;base64," + png.toString("base64");
    const filename = [key, name.toLowerCase().replaceAll(" ", "")]
      .map((base) => base + ".jpg")
      .find((file) => existsSync(resolve(import.meta.dirname, "img", file)));
    let portrait;
    if (filename) {
      if (emit) {
        const source = readFileSync(resolve(import.meta.dirname, "img", filename));
        const hash = createHash("sha256").update(source).digest("hex").slice(0, 16);
        const folder = [
          "bulbasaur",
          "pidgey",
          "rattata",
          "pikachu",
          "butterfree",
          "geodude",
        ].includes(key)
          ? "assets"
          : "portraits";
        const fileName = folder + "/" + key + "-" + hash + ".jpg";
        emit({ type: "asset", fileName, source });
        portrait = "/" + fileName;
      } else portrait = "/img/" + filename;
    }
    // Ken Sugimori's art by National Dex number, with a form or gender suffix.
    // Red comparison art uses the same on-demand offline cache as portraits.
    const sugimori = (file, tag) => {
      const path = "img/sugimori/" + file;
      if (!existsSync(resolve(import.meta.dirname, path))) return;
      if (!emit) return "/" + path;
      const source = readFileSync(resolve(import.meta.dirname, path));
      const hash = createHash("sha256").update(source).digest("hex").slice(0, 16);
      const fileName = "portraits/" + key + tag + "-" + hash + ".png";
      emit({ type: "asset", fileName, source });
      return "/" + fileName;
    };
    const number = index + 1;
    const illustration = sugimori(number + ".png", "");
    const female = sugimori("female/" + number + ".png", "-female");
    const variants = {};
    for (const { iconSuffix } of Object.values(forms)) {
      if (!iconSuffix) continue;
      const variant = key + iconSuffix;
      const art =
        sugimori(number + iconSuffix + ".png", iconSuffix) ??
        (artAliases[iconSuffix] && sugimori(number + artAliases[iconSuffix] + ".png", iconSuffix));
      const icon = regular.has(variant + ".png");
      if (!icon && !art) continue;
      variants[iconSuffix] = {
        ...(icon && {
          icon: pngData(resolve(folder, "regular", variant + ".png")),
          shiny: shinyIcon(variant),
        }),
        ...(art && { illustration: art }),
      };
    }
    art[name] = {
      icon,
      portrait,
      illustration,
      ...(female && { female }),
      width: png.readUInt32BE(16),
      height: png.readUInt32BE(20),
      shiny: shinyIcon(key),
      forms: variants,
    };
  }
  return art;
}
