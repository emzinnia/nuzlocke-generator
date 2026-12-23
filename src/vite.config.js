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
        resolve(import.meta.dirname, "../data"),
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
      // Show the version from the first paint, so the header doesn't shift when scripts load.
      name: "version-label",
      transformIndexHtml(html) {
        const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
        return html
          .replaceAll("%APP_VERSION_SHORT%", "β" + version.split(".").at(-1))
          .replaceAll("%APP_VERSION%", "v" + version);
      },
    },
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
