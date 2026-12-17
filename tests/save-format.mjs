// node tests/save-format.mjs. No user data or network requests.
import { chromium } from "playwright";
import { stripTypeScriptTypes } from "node:module";
import { readFile } from "node:fs/promises";
import { team } from "../src/run.ts";
const source = stripTypeScriptTypes(
  await readFile(new URL("../src/save.ts", import.meta.url), "utf8"),
);
// Optionally include a trusted previous copy of save.ts in the same rotation.
const baseline = process.argv[2]
  ? stripTypeScriptTypes(await readFile(process.argv[2], "utf8"))
  : null;
const browser = await chromium.launch({ channel: "chromium" });
try {
  const page = await browser.newPage();
  const results = await page.evaluate(
    async ({ source, team, baseline }) => {
      const { encodeSave, decodeSave, validate, schema } = await import(
        URL.createObjectURL(new Blob([source], { type: "text/javascript" }))
      );
      const enc = new TextEncoder(),
        dec = new TextDecoder("utf8", { fatal: true });
      function jsonEncode(save) {
        return enc.encode(JSON.stringify({ schema, ...validate(save) }));
      }
      function jsonDecode(bytes) {
        const { schema: v, ...save } = JSON.parse(dec.decode(bytes));
        if (v !== schema) throw Error();
        return validate(save);
      }
      function tupleEncode(save) {
        validate(save);
        return enc.encode(
          JSON.stringify([
            schema,
            save.title,
            save.members.map((m) => [m.id, m.species, m.name, m.level, m.slot]),
            save.activity,
          ]),
        );
      }
      function tupleDecode(bytes) {
        const [v, title, rows, activity] = JSON.parse(dec.decode(bytes));
        if (v !== schema) throw Error();
        return validate({
          title,
          members: rows.map(([id, species, name, level, slot]) => ({
            id,
            species,
            name,
            level,
            slot,
          })),
          activity,
        });
      }
      async function gzip(bytes, Stream) {
        return new Uint8Array(
          await new Response(
            new Blob([bytes]).stream().pipeThrough(new Stream("gzip")),
          ).arrayBuffer(),
        );
      }
      const cases = [
        ["JSON", jsonEncode, jsonDecode],
        ["Tuples", tupleEncode, tupleDecode],
        ["NZLK", encodeSave, decodeSave],
        [
          "JSON.gz",
          (s) => gzip(jsonEncode(s), CompressionStream),
          async (b) => jsonDecode(await gzip(b, DecompressionStream)),
        ],
        [
          "NZLK.gz",
          (s) => gzip(encodeSave(s), CompressionStream),
          async (b) => decodeSave(await gzip(b, DecompressionStream)),
        ],
      ];
      if (baseline) {
        const old = await import(
          URL.createObjectURL(new Blob([baseline], { type: "text/javascript" }))
        );
        cases.splice(2, 0, ["NZLK baseline", old.encodeSave, old.decodeSave]);
      }
      let seed = 27;
      const digit = () =>
        ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 28).toString(16);
      const id = () => "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, digit);
      const results = [];
      for (const n of [6, 100, 546, 1000]) {
        const save = {
          title: "Pokémon Red",
          members:
            n === 6
              ? team
              : Array.from({ length: n }, (_, i) => ({
                  ...team[i % 6],
                  id: id(),
                  name: (i % 3 ? "Fern" : "芽") + i,
                  level: 1 + (i % 100),
                  slot: i < 6 ? i + 1 : 0,
                })),
          activity: Array.from({ length: 12 }, (_, i) => ({
            id: id(),
            text: "Fern · Lv. " + (20 - i),
          })),
        };
        const jobs = [];
        for (const [format, encode, decode] of cases) {
          const data = await encode(save);
          if (format === "NZLK baseline") {
            const current = encodeSave(save);
            if (current.length !== data.length || data.some((b, i) => current[i] !== b))
              throw Error("Schema bytes changed");
          }
          if (JSON.stringify(await decode(data)) !== JSON.stringify(save))
            throw Error(format + " mismatch");
          jobs.push({ format, encode, decode, data, enc: [], dec: [] });
        }
        for (let round = 0; round < 36; round++) {
          for (let j = 0; j < jobs.length; j++) {
            const { format, encode, decode, data, enc, dec } = jobs[(j + round) % jobs.length];
            const batch = format.endsWith(".gz") ? 1 : Math.max(3, Math.ceil(1800 / n));
            let check = 0;
            const t = performance.now();
            for (let k = 0; k < batch; k++) check += (await encode(save)).length;
            const mid = performance.now();
            for (let k = 0; k < batch; k++) check += (await decode(data)).members.length;
            if (round >= 5) {
              dec.push((performance.now() - mid) / batch);
              enc.push((mid - t) / batch);
            }
            if (check !== (data.length + n) * batch) throw Error("bad batch");
          }
        }
        const stats = (xs) => {
          xs.sort((a, b) => a - b);
          return [xs[15], xs[29]].map((x) => +x.toFixed(4));
        };
        for (const { format, data, enc, dec } of jobs)
          results.push({ n, format, bytes: data.length, encode: stats(enc), decode: stats(dec) });
      }
      return results;
    },
    { source, team, baseline },
  );
  console.log(JSON.stringify({ browser: browser.version(), results }));
} finally {
  await browser.close();
}
