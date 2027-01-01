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
import { Buffer } from "buffer";
import { gen4 } from ${JSON.stringify(root + "/src/parsers/gen4.ts")};
import { gen5 } from ${JSON.stringify(root + "/src/parsers/gen5.ts")};
export { getGen5LevelFromExp as levelFor } from ${JSON.stringify(root + "/src/parsers/gen5.ts")};
// The DS keeps the same party records in RAM as in a save. Parse each
// independently so duplicate personality IDs are visible to the caller.
export function dsPartyMember(bytes, game) {
  const fourth = ["DP", "Platinum", "HGSS"].includes(game);
  if ((!fourth && !["BW", "B2W2"].includes(game)) || bytes.length !== (fourth ? 236 : 220)) return null;
  return (fourth ? gen4 : gen5)(Buffer.from(bytes), {
    game, status: "Team", position: 1, isParty: true, slotIndex: 0, pidTracker: new Map()
  });
}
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
      transform(code, id) {
        // Expose the same validated save slot that supplied the party. Repeating
        // slot selection in the importer can pair a backup's map with today's team.
        const parser = id.match(/\/parsers\/(gen[345])\.ts$/)?.[1];
        if (!parser) return;
        const base = {
          gen3: 'active.label === "A" ? 0 : 0xe000',
          gen4: "active.general.buffer.byteOffset - buffer.byteOffset",
          gen5: "active.baseOffset",
        }[parser];
        const party = "pokemon: [...party, ...boxed],";
        if (code.split(party).length !== 2) throw Error("Check the save slot in " + id);
        const source = code.replace(party, party + "\n        activeBase: " + base + ",");
        if (parser === "gen4") return source + "\nexport { decodePokemon as gen4 };";
        return parser === "gen5" ? source + "\nexport { getGen5LevelFromExp, decodePokemon as gen5 };" : source;
      },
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
