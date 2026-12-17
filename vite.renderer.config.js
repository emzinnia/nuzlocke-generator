import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

// Standalone ESM entry. Keep the generated worker relative to engine.js.
export default defineConfig({
  base: "./",
  publicDir: false,
  build: {
    outDir: "dist/renderer",
    rollupOptions: {
      input: fileURLToPath(new URL("./src/renderer/index.ts", import.meta.url)),
      preserveEntrySignatures: "strict",
      output: { entryFileNames: "engine.js" },
    },
  },
});
