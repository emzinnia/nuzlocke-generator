// Bundle a fork of the damage calculator: node tools/bundle-calc.mjs <checkout>/calc <vendor name>
// The result is one readable module, kept in the repository so a build never needs the fork.
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { rolldown } from "rolldown";

const [, , source, name] = process.argv;
const out = "vendor/" + name;
const from = resolve(source, "src");
mkdirSync(out, { recursive: true });
// Only what the app calls. The package's own entry also supports plain script tags, which a
// module can't.
const entry = `
export { calculate, Pokemon, Move } from ${JSON.stringify(from + "/adaptable.ts")};
export { Field } from ${JSON.stringify(from + "/field.ts")};
export { Generations } from ${JSON.stringify(from + "/data/index.ts")};
export { toID } from ${JSON.stringify(from + "/util.ts")};
`;
const bundle = await rolldown({
  input: "entry",
  platform: "neutral",
  plugins: [{ name: "entry", resolveId: (id) => (id === "entry" ? id : undefined), load: (id) => (id === "entry" ? entry : undefined) }],
});
const { output } = await bundle.generate({ format: "esm", minify: false });
// Name each section by its place in the fork, not on this computer.
writeFileSync(out + "/index.mjs", output[0].code.replace(/^\/\/ .*\/src\//gm, "// src/"));
copyFileSync(source + "/../LICENSE", out + "/LICENSE");
