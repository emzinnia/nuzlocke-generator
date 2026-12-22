// Bundles the sync server into plain JavaScript for the Vercel Function.
// Vercel compiles TypeScript files on its own and would break the server's
// `.ts` imports, so the function imports this bundle instead.
import { defineConfig } from "vite";

export default defineConfig({
  build: {
    ssr: "server.mjs",
    outDir: "build",
    emptyOutDir: true,
    target: "node24",
    minify: false,
    sourcemap: false,
    rolldownOptions: { output: { format: "es", entryFileNames: "server.mjs" } },
  },
});
