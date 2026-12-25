// Bundle the original generator's game save parsers: node tools/bundle-saves.mjs <its checkout>
// The result is one module, kept in the repository so a build never needs that checkout.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { rolldown } from "rolldown";

const root = resolve(process.argv[2]);
const out = "vendor/game-saves";
mkdirSync(out, { recursive: true });
const find = (path) => ["", ".ts", ".tsx", "/index.ts"].map((end) => path + end).find((file) => /\.tsx?$/.test(file) && existsSync(file));
const entry = `
import ${JSON.stringify(root + "/src/parsers/worker.ts")};
export { getGen5LevelFromExp as levelFor } from ${JSON.stringify(root + "/src/parsers/gen5.ts")};
// The parsers answer as a web worker would, one save at a time.
let last = Promise.resolve();
export function parseSave(save, game = "Auto", fileName, boxMappings = []) {
  last = last.then(() => new Promise((done) => {
    self.postMessage = done;
    self.onmessage({ data: { save, selectedGame: game, fileName, boxMappings } });
  }));
  return last;
}
`;
const bundle = await rolldown({
  input: "entry",
  platform: "browser",
  transform: { define: { "import.meta.env": "{}", "process.env.NODE_ENV": '"production"' } },
  plugins: [
    {
      name: "generator",
      resolveId(id, from) {
        if (id === "entry" || id === "fs") return id;
        // Its imports start at src, and its packages are its own.
        if (id === "buffer") return root + "/node_modules/buffer/index.js";
        if (/^[a-z]/i.test(id)) return find(root + "/src/" + id) ?? null;
      },
      load: (id) => (id === "entry" ? entry : id === "fs" ? "export {}" : undefined),
      transform: (code, id) => (id.endsWith("/parsers/gen5.ts") ? code + "\nexport { getGen5LevelFromExp };" : undefined),
    },
  ],
});
const { output } = await bundle.generate({
  format: "esm",
  minify: true,
  // Stand in for the worker's scope, and keep the parsers' own logging quiet.
  intro: "const self = {}, console = new Proxy({}, { get: () => () => {} });",
});
writeFileSync(out + "/index.mjs", output[0].code);
