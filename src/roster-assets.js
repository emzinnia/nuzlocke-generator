import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import names from "../reference/pokemon.json" with { type: "json" };

// Generate the base species catalog only. Alternate forms and shinies stay out of the bundle.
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
      const art = {};
      for (const name of names) {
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
          if (build) {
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
            this.emitFile({ type: "asset", fileName, source });
            portrait = "/" + fileName;
          } else portrait = "/img/" + filename;
        }
        art[name] = { icon, portrait, width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
      }
      return "export default " + JSON.stringify(art);
    },
  };
}
