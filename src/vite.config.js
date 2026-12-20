import { rosterAssets } from "./roster-assets.js";
import { resolve } from "node:path";
import { defineConfig } from "vite";
import { createHash } from "node:crypto";
import { attach } from "../server.mjs";
import { readFileSync } from "node:fs";

export default defineConfig({
  server: {
    fs: {
      allow: [
        import.meta.dirname,
        ...[
          "pokemon",
          "evolutions",
          "species",
          "forms",
          "movesByType",
          "abilities",
          "items",
          "natures",
          "nuzlockeRulesets",
          "pokeballs",
          "locations",
        ].map((name) => resolve(import.meta.dirname, "../reference/" + name + ".json")),
      ],
    },
  },
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    rolldownOptions: {
      input: [
        resolve(import.meta.dirname, "index.html"),
        resolve(import.meta.dirname, "ui/index.html"),
      ],
    },
  },
  plugins: [
    rosterAssets(),
    {
      name: "local-team",
      configureServer(server) {
        server.middlewares.use(attach(server.httpServer));
      },
      configurePreviewServer(server) {
        server.middlewares.use(attach(server.httpServer));
      },
      generateBundle: {
        order: "post",
        handler(_, bundle) {
          const files = [
            "/",
            ...Object.keys(bundle)
              .filter((name) => name.startsWith("assets/"))
              .map((name) => "/" + name),
          ];
          const worker = readFileSync(new URL("../offline.js", import.meta.url), "utf8");
          const hash = createHash("sha256")
            .update(worker)
            .update(JSON.stringify(files))
            .update(bundle["index.html"].source)
            .digest("hex");
          this.emitFile({
            type: "asset",
            fileName: "offline.js",
            source:
              "const version='red-" + hash + "', files=" + JSON.stringify(files) + ";\n" + worker,
          });
        },
      },
    },
  ],
});
