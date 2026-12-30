// node tools/area-trainers.mjs [wiki-cache.json]
// Import the ordinary trainer tables. Scripted fights remain in each game's trainers.json.
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { games } from "../src/games.ts";
import { params, plain, templates } from "./wikitext.mjs";
import dex from "../data/core/pokemon.json" with { type: "json" };

const gyms = new Set((
  "Pewter Cerulean Vermilion Celadon Fuchsia Saffron Cinnabar Viridian Violet Azalea Goldenrod Ecruteak Cianwood Olivine " +
  "Blackthorn Rustboro Dewford Lavaridge Petalburg Fortree Mossdeep Sootopolis Oreburgh Eterna Hearthome Veilstone Pastoria " +
  "Canalave Snowpoint Sunyshore Striaton Nacrene Castelia Driftveil Icirrus Aspertia Humilau Virbank Cyllage Shalour Lumiose " +
  "Laverre"
).split(" "));
const stadiums = new Set("Motostoke Turffield Hulbury Stow-on-Side Ballonlea Circhester Hammerlocke Wyndon".split(" "));
const aliases = {
  "Pokémon Mansion": "Pokémon Mansion (Kanto)", "Power Plant": "Kanto Power Plant",
  "Trainers’ School": "Trainers' School (Alola)", "Mt. Silver": "Mt. Silver Cave",
  "Thrifty Megamart": "Thrifty Megamart (Abandoned Site)", "ONBS Building": "ONBS",
  "Pyrite Bldg": "Pyrite Building",
  "Pinwheel Forest (Outside)": "Pinwheel Forest", "Pinwheel Forest (Inside)": "Pinwheel Forest",
};
// Don't follow redirects from a single room to the whole cave or from a trade to a town.
const omit = /^(Starter|Second starter|In-game trade|Egg|Grand Underground|Ramanas Park|Max Dens|Roaming|Random caves|Lake .+ \(.+\)|Guidance Chamber|Trial Chamber|.* Room|.* Poké Spot|.* Chamber|Trainer Tower|Battle (Tower|Frontier)|Mirage |Underground Path|Safari Zone|Berry Fields)|\(Roaming\)/;
function pageFor(game, area) {
  const { region } = games[game];
  const route = /^Route (\d+)$/.exec(area);
  if (route) return (region === "Johto" && +route[1] <= 28 ? "Kanto" : region) + " " + area;
  if (area === "Victory Road") {
    const location = { Johto: "Kanto", Unova: game.endsWith("-2") ? "Black 2 and White 2" : "Black and White" };
    return "Victory Road (" + (location[region] ?? region) + ")";
  }
  if (area === "Pokémon League") return "Pokémon League (" + region + ")";
  return aliases[area] ?? area.replaceAll("’", "'");
}
const locations = new Map();
for (const [game, { region, hack }] of Object.entries(games)) {
  if (hack || region === "Hisui" || region === "Lumiose City") continue;
  const areas = JSON.parse(readFileSync(`data/games/${game}/encounters.json`));
  for (const area of Object.keys(areas)) {
    if (omit.test(area)) continue;
    const pages = [pageFor(game, area)];
    const city = area.replace(/ (City|Town|Island)$/, "");
    if (gyms.has(city) && !(region === "Johto" && city === "Cinnabar")) pages.push(city + " Gym");
    if (region === "Johto" && area === "Seafoam Islands") pages.push("Cinnabar Gym");
    if (stadiums.has(city)) pages.push(city + " Stadium");
    for (const page of pages) {
      if (!locations.has(page)) locations.set(page, []);
      locations.get(page).push([game, area]);
    }
  }
}

async function download(file) {
  const cache = file && existsSync(file) ? JSON.parse(readFileSync(file)) : {};
  const titles = [...locations.keys()].filter((title) => !Object.hasOwn(cache, title));
  for (let i = 0; i < titles.length; i += 15) {
    const batch = titles.slice(i, i + 15);
    const params = new URLSearchParams({
      action: "query", prop: "revisions", rvprop: "content|ids", rvslots: "main",
      format: "json", formatversion: "2", redirects: "1", titles: batch.join("|"),
    });
    const url = "https://bulbapedia.bulbagarden.net/w/api.php?" + params;
    const { query } = await fetch(url, {
      headers: { "User-Agent": "NuzlockeGenerator-area-trainers/1.0 (https://github.com/emzinnia/nuzlocke-generator)" },
      signal: AbortSignal.timeout(40000),
    }).then((res) => {
      if (!res.ok) throw Error(batch[0] + " " + res.status);
      return res.json();
    });
    const aliases = new Map([...(query.normalized ?? []), ...(query.redirects ?? [])].map(({ from, to }) => [from, to]));
    for (const name of batch) {
      const title = aliases.get(name) ?? name;
      const page = query.pages.find((p) => p.title === title);
      assert(page, name);
      const revision = page.revisions?.[0];
      cache[name] = { title, rev: revision?.revid, text: revision?.slots.main.content ?? "" };
    }
    if (file) writeFileSync(file, JSON.stringify(cache));
    await wait(1100);
  }
  return cache;
}

// The art alone does not identify the game. HeartGold reuses Diamond sprites,
// and Black 2 and White 2 can split one table into version-specific sections.
const versions = {
  RB: ["red", "blue", "green"], Y: ["yellow"], GS: ["gold", "silver"], C: ["crystal"],
  R: ["ruby"], Ru: ["ruby"], S: ["sapphire"], Sa: ["sapphire"], E: ["emerald"],
  OR: ["omega-ruby"], AS: ["alpha-sapphire"],
};
function applies(game, area, row) {
  const { pos: [sprite, trainer, name], heading, section, master } = row;
  const { gen, region } = games[game];
  const code = row.game;
  const art = sprite.replaceAll("_", " ").replace(/^spr /, "Spr ");
  if (master) return gen === 7 && region === "Kanto";
  if (code === "colo" || code === "xd") return game === (code === "colo" ? "colosseum" : "xd");
  if (code === "PE") return gen === 7 && region === "Kanto";
  if (code === "BDSP") return gen === 8 && region === "Sinnoh";
  if (code && Number(code) !== gen) return false;
  if (!code) {
    if (/^Spr GS /.test(art) && gen !== 2) return false;
    if (/^Spr (FRLG|RS) /.test(art) && gen !== 3) return false;
    if (/^Spr (HGSS|DP) /.test(art) && gen !== 4) return false;
    if (/^Spr (BW|B2W2) /.test(art) && gen !== 5) return false;
    if (/^VS/.test(art) && gen !== 6) return false;
  }
  const tags = [...(trainer + name).matchAll(/\{\{sup\/\d\|([^}]+)\}\}/gi)];
  if (tags.length && !tags.some(([, key]) => versions[key]?.includes(game))) return false;
  if (gen === 1) {
    if (/Red and Blue/.test(heading)) return game !== "yellow";
    if (/(?:^|\/ )(?:Pokémon )?Yellow$/.test(heading)) return game === "yellow";
  }
  if (region === "Hoenn") {
    if (/Pokémon (Omega )?Ruby$/.test(heading)) return game.endsWith("ruby");
    if (/Pokémon (Alpha )?Sapphire$/.test(heading)) return game.endsWith("sapphire");
    if (/Emerald/.test(heading) && !/Ruby/.test(heading)) return game === "emerald";
    if (/Ruby and Sapphire/.test(heading) && game === "emerald") return false;
    if (/Ruby/.test(heading) && !/Sapphire/.test(heading)) return game.endsWith("ruby");
    if (/Sapphire/.test(heading) && !/Ruby/.test(heading)) return game.endsWith("sapphire");
  }
  if (region === "Sinnoh" && gen === 4) {
    if (/Platinum/.test(heading)) return game === "platinum";
    if (/Diamond and Pearl/.test(heading)) return game !== "platinum";
  }
  if (region === "Unova") {
    if (game.endsWith("-2") !== /Spr B2W2/.test(art)) return false;
    if (area === "Pinwheel Forest (Outside)" && !heading.includes("Outer area")) return false;
    if (area === "Pinwheel Forest (Inside)" && !heading.includes("Inner area")) return false;
    if (section === "Black 2" || section === "White 2") return games[game].name === section;
    if (section.startsWith("After trading Cottonee")) return game === "black";
    if (section.startsWith("After trading Petilil")) return game === "white";
    if (heading.endsWith("Pokémon White")) return game === "white";
  }
  if (region === "Alola") return game.startsWith("ultra-") === /Ultra Sun|Team Rocket's Castle/.test(heading + area.replaceAll("’", "'"));
  if (region === "Galar") {
    if (heading.includes("Pokémon Sword")) return game === "sword";
    if (heading.includes("Pokémon Shield")) return game === "shield";
  }
  return true;
}

function* entries(raw, page) {
  const headings = [];
  let section = "", starter;
  for (const item of templates(raw.replace(/<!--[\s\S]*?-->/g, ""))) {
    if (item.heading !== undefined) {
      headings.length = item.level;
      headings[item.level] = plain(item.heading);
      starter = undefined;
      section = "";
      continue;
    }
    // Alder's students share a table header for each starter. Teacher Emily lists it on each row.
    if (page === "Floccesy Town" && /^MSP\/3\|/.test(item.template)) {
      starter = params(item.template).pos[1];
      continue;
    }
    if (!/^trainer(header|footer|div|entry)/i.test(item.template)) continue;
    const row = params(item.template);
    const kind = row.name.toLowerCase();
    if (kind === "trainerdiv") {
      if (row.pos[1]) section = plain(row.pos[1]);
      continue;
    }
    if (kind === "trainerheader" || kind === "trainerfooter") {
      section = "";
      continue;
    }
    const heading = headings.filter(Boolean).join(" / ");
    // Show each Trainer's initial team, not each successive phone or VS Seeker rematch.
    if (!kind.startsWith("trainerentry") || /Stadium 2?|Special Demo|rematch/i.test(heading) ||
        /rematch/i.test(section) || /rematch|unused/i.test(row.pos[2]) || /Japanese and Korean versions/i.test(row.pos[3]) ||
        (/rematch/i.test(row.pos[3]) && !/initial battle/i.test(row.pos[3]))) continue;
    const chosen = row.pos[3].match(/chose \{\{p\|([^}]+)\}\}/)?.[1] ?? starter;
    yield { ...row, heading, section, starter: chosen, master: kind === "trainerentry/master" };
  }
}

// A single row can give separate values per release, e.g. Chris in Gold
// and Silver, Tully in Crystal. The same notation occurs inside levels.
function forVersion(raw, game) {
  if (!raw.includes("}}/")) return raw;
  const choices = raw.split(/(?<=\}\})\//);
  return choices.find((text) => versions[text.match(/\{\{sup\/\d\|([^}]+)\}\}/i)?.[1]]?.includes(game)) ?? raw;
}
function trainerName([, trainer, name], game) {
  const clean = (s) => plain(s.replace(/\{\{(?:sup\/\d|tt|dotw)\|[^}]*\}\}/gi, "")
    .replace(/\{\{(?:an|ho|un|kal|OBP)\|([^}]+)\}\}/gi, (_, body) => body.split("|").at(-1)))
    .replaceAll("&amp;", "&").replaceAll("&nbsp;", " ").replace(/\*/g, "").replace(/\s+/g, " ").trim();
  return [clean(trainer), clean(forVersion(name, game))].filter(Boolean).join(" ");
}
function member(number, level) {
  const species = dex[parseInt(number) - 1];
  const form = number.replace(/^\d+/, "");
  let region;
  if (form === "-Alola" || (form === "A" && species !== "Deerling")) region = "Alolan";
  if (form === "-Galar" || (form === "G" && !["Burmy", "Wormadam"].includes(species))) region = "Galarian";
  if (form === "-Hisui") region = "Hisuian";
  if (form.startsWith("-Paldea")) region = form.replace("-Paldea", "Paldean").replace(" Combat", "").replace(" ", "-");
  const lv = parseInt(level.replace(/^\{\{tt\|/i, ""));
  assert(species && lv >= 1 && lv <= 100, number + " " + level);
  return [region ? species + " (" + region + ")" : species, lv];
}
function team({ pos, master }, game) {
  if (master) return [member(pos[3], pos[6])];
  return Array.from({ length: Number(pos[4]) }, (_, i) => {
    return member(pos[5 + i * 5], forVersion(pos[8 + i * 5], game));
  });
}

const pages = await download(process.argv[2]);
const rosters = {}, sources = {};
for (const [page, uses] of locations) {
  const { text, rev, title } = pages[page];
  for (const row of entries(text, page)) {
    for (const [game, area] of uses) {
      if (!applies(game, area, row)) continue;
      const roster = ((rosters[game] ??= {})[area] ??= []);
      const name = trainerName(row.pos, game);
      assert(name.length <= 60 && !/[{}|[\]]/.test(name), name);
      const party = team(row, game);
      // Some NPCs have many rematch teams, or appear on both a city and its Gym page.
      // Keep separate unnamed trainers even if they use the same party.
      const named = name !== trainerName([null, row.pos[1], ""], game);
      if (named && roster.some(([key, , starter]) => key === name && starter === row.starter)) continue;
      roster.push(row.starter ? [name, party, row.starter] : [name, party]);
      sources[title] = rev;
    }
  }
}

// Identical tables (including levels) are shared by the versions that use them.
const shared = new Map();
for (const game of Object.keys(games)) {
  for (const [area, rows] of Object.entries(rosters[game] ?? {})) {
    const key = JSON.stringify([area, rows]);
    if (!shared.has(key)) shared.set(key, { area, rows, titles: [] });
    shared.get(key).titles.push(game);
  }
}
const groups = {};
for (const { area, rows, titles } of shared.values()) (groups[titles.join(" ")] ??= {})[area] = rows;
const quote = JSON.stringify;
const blocks = Object.entries(groups).map(([key, tables]) => {
  const lines = Object.entries(tables).map(([area, rows]) => `    ${quote(area)}: ${quote(rows)}`);
  return `  ${quote(key)}: {\n${lines.join(",\n")}\n  }`;
});
writeFileSync("data/generated/area-trainers.json", "{\n" + blocks.join(",\n") + "\n}\n");
writeFileSync("data/area-trainer-sources.json", JSON.stringify(sources, null, 2) + "\n");
