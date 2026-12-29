// Rebuild trainers' IVs with node tools/trainer-ivs.mjs <directory>.
// The directory keeps downloaded files, so a second run is offline and repeatable.
// Gens II–IV come from the pret disassemblies. For Black and White see black-white-trainers.mjs.
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { searchKey } from "../src/utils/pokemon.ts";

const cache = process.argv[2];
if (!cache) throw Error("Give a directory for downloads.");
await mkdir(cache, { recursive: true });
async function fetched(name, url) {
  const path = `${cache}/${name}`;
  if (!existsSync(path)) {
    const res = await fetch(url);
    if (!res.ok) throw Error(`${url} ${res.status}`);
    await writeFile(path, await res.text());
  }
  return readFile(path, "utf8");
}
const raw = (repo, branch, path) => `https://raw.githubusercontent.com/pret/${repo}/${branch}/${path}`;
const key = (name) => searchKey(name.replace(/^SPECIES_/, ""));
// A trainer has one number from 0 to 255 for each Pokémon, which the games scale to 0–31.
// Platinum gives a few a number past the end of that scale, and rolls their IVs at random instead.
const scaled = (n) => (n > 255 ? null : Math.floor((n * 31) / 255));

async function gen3(name, repo) {
  const text = await fetched(name, raw(repo, "master", "src/data/trainer_parties.h"));
  return [...text.matchAll(/(?:s|g)(?:Trainer)?Party_(\w+)\[\]\s*=\s*\{([\s\S]*?)\n\};/g)].map(([, who, body]) => ({
    who,
    party: [...body.matchAll(/\.iv = (\d+),\s*\.(?:lvl|level) = (\d+),\s*\.species = (\w+)/g)].map(([, iv, level, species]) => [key(species), Number(level), scaled(Number(iv))]),
  }));
}
const gen4 = (list) =>
  list.map(({ name, party }) => ({
    who: name.replace("{TRNAME}", ""),
    party: party.map((m) => [key(m.species), m.level, scaled(m.difficulty ?? m.iv_scale)]),
  }));
async function platinum() {
  const tree = JSON.parse(await fetched("platinum-tree.json", "https://api.github.com/repos/pret/pokeplatinum/git/trees/main?recursive=1")).tree;
  const paths = tree.map((t) => t.path).filter((p) => /^res\/trainers\/data\/.*\.json$/.test(p));
  const wanted = paths.filter((p) => !/\/(youngster|lass|camper|picnicker|bug_catcher|fisherman|hiker|swimmer|tuber|sailor|ace_trainer|grunt|galactic_grunt)/.test(p));
  const out = [];
  for (let i = 0; i < wanted.length; i += 24)
    out.push(...(await Promise.all(wanted.slice(i, i + 24).map(async (p) => JSON.parse(await fetched("pt-" + p.split("/").at(-1), raw("pokeplatinum", "main", p)))))));
  return gen4(out.filter((t) => t.party?.length));
}
const sources = {
  "ruby sapphire": () => gen3("ruby.h", "pokeruby"),
  emerald: () => gen3("emerald.h", "pokeemerald"),
  "firered leafgreen": () => gen3("firered.h", "pokefirered"),
  "diamond pearl": async () => gen4(JSON.parse(await fetched("diamond.json", raw("pokediamond", "master", "files/poketool/trainer/trdata.json"))).trdata),
  platinum,
  "heartgold soulsilver": async () => gen4(JSON.parse(await fetched("heartgold.json", raw("pokeheartgold", "master", "files/poketool/trainer/trainers.json"))).trainers),
};
const same = (a, b) => a.length === b.length && a.every((x) => b.includes(x)) && b.every((x) => a.includes(x));
const missing = [];
const read = async (game, file) => JSON.parse(await readFile(`data/games/${game}/${file}.json`, "utf8"));
async function write(game, found) {
  await writeFile(`data/games/${game}/ivs.json`, "{\n" + Object.entries(found).map(([step, v]) => `  ${JSON.stringify(step)}: ${JSON.stringify(v)}`).join(",\n") + "\n}\n");
}
function byFight(game, trainers, look) {
  const out = {};
  for (const [step, fight] of Object.entries(trainers)) {
    const rows = Object.entries(fight).map(([choice, party]) => [choice, look(step, party)]);
    for (const [choice, row] of rows) if (!row) missing.push([game, step, choice].join(" · "));
    if (!rows.some(([, row]) => row)) continue;
    out[step] = Array.isArray(fight) ? rows.map(([, row]) => row ?? null) : Object.fromEntries(rows.filter(([, row]) => row));
  }
  return out;
}
for (const [games, load] of Object.entries(sources)) {
  const known = await load();
  for (const game of games.split(" ")) {
    const found = byFight(game, await read(game, "trainers"), (step, party) => {
      // The same Pokémon at the same levels are the same fight, whatever the source calls it.
      const mine = party.map(([name, level]) => key(name) + level);
      const fits = known.filter((t) => same(mine, t.party.map(([name, level]) => name + level)));
      const named = fits.filter((t) => searchKey(t.who).includes(searchKey(step.split(/[ ·]/)[0])));
      if (!fits.length && step.includes(" & ")) {
        // A tag battle is two trainers' parties, listed one after the other.
        for (const a of known)
          for (const b of known) {
            const both = [...a.party, ...b.party];
            if (a.party.length && b.party.length && both.length === party.length && party.every(([name, level], i) => both[i][0] === key(name) && both[i][1] === level)) return both.map((m) => m[2]);
          }
        return;
      }
      const rows = (named.length ? named : fits).map((t) => party.map(([name, level]) => t.party.find((m) => m[0] + m[1] === key(name) + level)[2]));
      return new Set(rows.map(String)).size === 1 ? rows[0] : undefined;
    });
    await write(game, found);
  }
}

// Gen II sets DVs by trainer class: Attack, Defense, Speed and Special. HP takes their lowest bits.
const classes = {
  Silver: "RIVAL1", Lance: "CHAMPION", "Lt. Surge": "LT_SURGE", Blue: "BLUE", Red: "RED", Eusine: "MYSTICALMAN",
  Proton: "EXECUTIVEM", Petrel: "EXECUTIVEM", Archer: "EXECUTIVEM", Ariana: "EXECUTIVEF",
};
for (const [games, repo] of [["gold silver", "pokegold"], ["crystal", "pokecrystal"]]) {
  const text = await fetched(repo + "-dvs.asm", raw(repo, "master", "data/trainers/dvs.asm"));
  const table = new Map([...text.matchAll(/dn\s+(\d+),\s*(\d+),\s*(\d+),\s*(\d+)\s*;\s*(\w+)/g)].map(([, ...m]) => [m[4], m.slice(0, 4).map(Number)]));
  for (const game of games.split(" ")) {
    const found = byFight(game, await read(game, "trainers"), (step, party) => {
      const who = step.split(" · ")[0].split(" & ")[0];
      // The rival's class changes for his last battles, at Mt. Moon and Indigo Plateau.
      const name = who === "Silver" && /Mt\. Moon|Indigo/.test(step) ? "RIVAL2" : (classes[who] ?? who.toUpperCase());
      const dvs = table.get(name);
      if (!dvs) return;
      const [atk, def, spe, spc] = dvs;
      const hp = (atk % 2) * 8 + (def % 2) * 4 + (spe % 2) * 2 + (spc % 2);
      return party.map(() => [hp, atk, def, spe, spc, spc].map((n) => n * 2).join("/"));
    });
    await write(game, found);
  }
}
console.log(missing.length + " fights without IVs:\n" + missing.join("\n"));
