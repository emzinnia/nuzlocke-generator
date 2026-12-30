// Rebuild boss parties with node tools/trainers.mjs [cache.json].
// The cache keeps downloaded wikitext, so a second run is offline and repeatable.
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { parties, plain, solos } from "./wikitext.mjs";
import { table } from "./game-table.mjs";

const pages = `Brock|Misty|Lt. Surge|Erika|Koga|Sabrina|Blaine|Giovanni|Lorelei|Bruno|Agatha|Lance
Blue (game)|Blue (game)/Yellow|Blue (game)/FireRed and LeafGreen|Trace (game)|Red (game)|Green (game)
Falkner|Bugsy|Whitney|Morty|Chuck|Jasmine|Pryce|Clair|Will|Karen|Janine|Eusine|Petrel|Proton|Ariana|Archer
Silver (game)|Silver (game)/Gold, Silver, and Crystal
Roxanne|Brawly|Wattson|Flannery|Norman|Winona|Tate and Liza|Wallace|Juan|Sidney|Phoebe|Glacia|Drake
Steven Stone|May (game)|Brendan (game)|Wally|Maxie|Archie|Tabitha|Courtney|Matt|Shelly|Zinnia
Roark|Gardenia|Maylene|Crasher Wake|Fantina|Byron|Candice|Volkner|Aaron|Bertha|Flint|Lucian|Cynthia
Barry (game)|Barry (game)/Diamond and Pearl|Barry (game)/Platinum|Cyrus|Mars|Jupiter|Saturn
Cilan|Chili|Cress|Lenora|Burgh|Elesa|Clay|Skyla|Brycen|Drayden|Iris|Cheren|Roxie|Marlon
Shauntal|Marshal|Grimsley|Caitlin|Alder|N|Ghetsis|Bianca|Hugh|Colress|Zinzolin|Shadow Triad
Viola|Grant|Korrina|Ramos|Clemont|Valerie|Olympia|Wulfric|Malva|Siebold|Wikstrom|Drasna|Diantha
Calem (game)|Serena (game)|Lysandre|Shauna|Tierno|Trevor|Professor Sycamore|AZ|Xerosic|Aliana|Bryony|Celosia|Mable
Sina|Dexio|Ilima|Lana|Kiawe|Mallow|Sophocles|Acerola|Mina|Hala|Olivia|Nanu|Hapu|Kahili|Molayne|Professor Kukui
Hau|Gladion|Guzma|Plumeria|Lusamine|Faba|Ryuki|Dulse|Soliera
Milo|Nessa|Kabu|Bea|Allister|Opal|Gordie|Melony|Piers|Raihan|Leon|Hop|Hop/Sword and Shield|Bede|Marnie
Rose|Oleana|Sordward|Shielbert|Klara|Avery|Mustard|Peony
Volo|Kamado|Beni|Adaman|Irida|Mai|Akari (game)|Rei (game)|Melli|Clover
Katy|Brassius|Iono|Kofu|Larry|Ryme|Tulip|Grusha|Rika|Poppy|Hassel|Geeta|Nemona|Arven|Penny|Titan Pokémon
Giacomo|Mela|Atticus|Ortega|Eri|Clavell|Professor Sada|Professor Turo|Carmine|Kieran|Lacey|Crispin|Amarys|Drayton
Canari|Corbeau|Ivor|Jacinthe|Lebanne|Grisham|Griselle|Urbain|Taunie|Lida|Naveen|Vinnie|Zach|Philippe|Gwynn|Yvon|Rintaro|Emma|Rogue Mega Evolution
Verdant Cavern|Brooklet Hill|Wela Volcano Park|Lush Jungle|Hokulani Observatory|Vast Poni Canyon|Seafolk Village|Thrifty Megamart (Abandoned Site)
Miror B.|Dakim|Venus|Ein|Nascour|Evice|Gonzap|Trudly|Folly|Reath|Ferma|Cail|Willie|Justy
Lovrina|Snattle|Gorigan|Greevil|Ardos|Eldes|Chobin|Naps|Zook|Wakin|Hexagon Brothers`.split(
  /[|\n]/,
);
const titles = {
  RGB: "",
  Y: "yellow",
  Yellow: "yellow",
  GSC: "gold silver crystal",
  C: "crystal",
  RS: "ruby sapphire",
  Ru: "ruby",
  Sa: "sapphire",
  E: "emerald",
  RSE: "ruby sapphire emerald",
  FRLG: "firered leafgreen",
  DP: "diamond pearl",
  Pt: "platinum",
  Platinum: "platinum",
  HGSS: "heartgold soulsilver",
  hgss: "heartgold soulsilver",
  BW: "black white",
  "Black and White": "black white",
  Bl: "black",
  W: "white",
  B2W2: "black-2 white-2",
  B2: "black-2",
  W2: "white-2",
  XY: "x y",
  "X and Y": "x y",
  ORAS: "omega-ruby alpha-sapphire",
  OR: "omega-ruby",
  AS: "alpha-sapphire",
  "Omega Ruby": "omega-ruby",
  SM: "sun moon",
  Su: "sun",
  M: "moon",
  Moon: "moon",
  USUM: "ultra-sun ultra-moon",
  US: "ultra-sun",
  UM: "ultra-moon",
  SMUSUM: "sun moon ultra-sun ultra-moon",
  SUS: "sun ultra-sun",
  MUM: "moon ultra-moon",
  PE: "lets-go-pikachu lets-go-eevee",
  LGP: "lets-go-pikachu",
  LGE: "lets-go-eevee",
  SwSh: "sword shield",
  Sw: "sword",
  Sh: "shield",
  BDSP: "brilliant-diamond shining-pearl",
  LA: "legends-arceus",
  SV: "scarlet violet",
  Sc: "scarlet",
  V: "violet",
  ZA: "legends-za",
  Colo: "colosseum",
  XD: "xd",
};
// Battle facilities, side games, allies and demos aren't fights in a run.
const facility =
  /World Tournament|Battle (Tree|Maison|Chateau|Tower|Agency|Royal|Subway|Frontier|Institute)|Gym Leader Castle|Challenge Cup|Battleground|Pokéstar|League Club Room/i;
const aside =
  /(Orre|Deep|Pyrite|Realgam) Colosseum|Poké Spot|After (?:others are )?snagg|(Demo|Cutscene) battle|(?<!and Multi Battle )partner|with (the )?player|tutorial|Unused|Demo Version|tournament|Max Raid|Gathered!|Challenge the Champion Lance|Legendary Pokémon|Mystery Doors|Class$|Tier$|Reward match|League Club Room/i;

async function download() {
  const out = {};
  const batches = [];
  for (let i = 0; i < pages.length; i += 15) batches.push(pages.slice(i, i + 15));
  for (const batch of batches) {
    const query = new URLSearchParams({
      action: "query",
      prop: "revisions",
      rvprop: "content|ids",
      rvslots: "main",
      titles: batch.join("|"),
      format: "json",
      formatversion: "2",
    });
    const res = await fetch("https://bulbapedia.bulbagarden.net/w/api.php?" + query);
    if (!res.ok) throw Error(batch[0] + " " + res.status);
    for (const page of (await res.json()).query.pages) {
      if (!page.revisions) throw Error("Missing page: " + page.title);
      const { revid, slots } = page.revisions[0];
      out[page.title] = { rev: revid, text: slots.main.content };
    }
  }
  return out;
}
const cache = process.argv[2];
const source = cache && existsSync(cache) ? JSON.parse(await readFile(cache, "utf8")) : await download();
if (cache && !existsSync(cache)) await writeFile(cache, JSON.stringify(source));

const species = JSON.parse(await readFile("data/core/pokemon.json", "utf8"));
const breeds = { "Combat Breed": "Paldean", "Blaze Breed": "Paldean-Blaze", "Aqua Breed": "Paldean-Aqua" };
const regions = { Alola: "Alolan", Galar: "Galarian", Hisui: "Hisuian", Paldea: "Paldean" };
// A page can give one party several levels: by difficulty, story stage or rematch.
function levels(value = "") {
  const tips = [...value.matchAll(/\{\{tt\|(\d+)\|([^{}]*)\}\}/g)];
  if (tips.length > 1)
    return tips.flatMap(([, level, label], i) =>
      label === "Easy Mode" ? [] : [[i && label !== "Normal Mode" ? label : "", Number(level)]],
    );
  const plainLevels = value.match(/^\d+(\/\d+)*(?!-)/)?.[0].split("/") ?? [];
  if (!tips.length) return plainLevels.map((n, i) => [i ? "Rematch" : "", Number(n)]);
  const hard = tips[0][2].match(/(\d+) in Challenge Mode/);
  return [["", Number(tips[0][1])], ...(hard ? [["Challenge Mode", Number(hard[1])]] : [])];
}
function member(mon) {
  // Dex numbers survive the page's spelling. Other forms use the base species.
  const name = species[Number.parseInt(mon.ndex) - 1] ?? species.find((s) => s === plain(mon.pokemon));
  if (!name) return;
  const text = [mon.ndex, mon.form, mon.pokemon, mon.formname].join(" ");
  const region = text.match(/Alola|Galar|Hisui|Paldea/)?.[0];
  const breed = Object.keys(breeds).find((b) => text.includes(b));
  const form = breed ? breeds[breed] : region && regions[region];
  return { name: form ? `${name} (${form})` : name, levels: levels(mon.level), set: battleSet(mon) };
}
// What each member brings to the fight, kept beside its party so names and levels alone decide
// which fights are the same. An ability is left out when the page gives several.
const sets = new WeakMap();
const known = (text) => {
  const value = plain(text).replaceAll("&nbsp;", " ").replaceAll("’", "'").replace(/\*+$/, "").trim();
  return /^(none|no item|unknown|\?*|-+|—)$/i.test(value) || /[{}|[\]]/.test(value) ? undefined : value;
};
function battleSet(mon) {
  const moves = [1, 2, 3, 4].map((i) => known(mon["move" + i])).filter(Boolean);
  return {
    moves: [...new Set(moves)],
    ability: mon.ability2 ? undefined : known(mon.ability),
    // Some items are only held in one version of a pair.
    item: mon.heldgame ? undefined : known(mon.held),
  };
}
// Members without a level for a stage keep the one they have.
function stages(mons) {
  const members = mons.map(member);
  if (!members.length || !members.every((m) => m?.levels.length)) return [];
  const labels = [...new Set(members.flatMap((m) => m.levels.map(([label]) => label)))];
  return labels.map((label) => [
    label,
    members.map((m) => {
      const entry = [m.name, (m.levels.find(([l]) => l === label) ?? m.levels[0])[1]];
      sets.set(entry, m.set);
      return entry;
    }),
  ]);
}
const place = (s) =>
  plain(s)
    .replace(/^(Kanto|Johto|Hoenn|Sinnoh|Unova|Kalos|Alola|Galar) (?=Route)/, "")
    .replace(/#.*/, "")
    .replace(/ \((?!Area)[^()]*\)$/, "")
    .replaceAll("'", "’");

const subpages = {
  "Blue (game)/Yellow": ["Y", "Yellow"],
  "Blue (game)/FireRed and LeafGreen": ["FRLG"],
  "Silver (game)/Gold, Silver, and Crystal": ["GSC"],
};
const full = new Set(
  Object.entries(subpages).flatMap(([page, codes]) => codes.map((c) => page.split("/")[0] + "/" + c)),
);
const games = {};
const skipped = [];
// These pages describe places, so their trainers are already on their own pages.
const places = /Titan Pokémon|Rogue Mega|Cavern|Hill|Park|Jungle|Observatory|Canyon|Village|Megamart/;
for (const title of pages) {
  const { text } = source[title] ?? {};
  if (!text) throw Error("Missing page: " + title);
  if (places.test(title)) continue;
  for (const party of parties(text)) {
    const versions = titles[plain(party.game)];
    // Rival subpages repeat and extend the fights on the main page.
    if (versions && full.has(title + "/" + plain(party.game))) continue;
    const path = party.path.map(plain);
    const location = place(party.location);
    if (!versions || facility.test(location) || path.some((h) => aside.test(h))) continue;
    const teams = stages(party.mons);
    if (!teams.length) {
      skipped.push([title, party.game, location, party.mons.length].join(" · "));
      continue;
    }
    const caption = party.caption?.match(/\{\{(PlayerChoice|BlueEevee)\|(?:\d+\|)?([^{}|]+)/);
    const tower = party.caption?.match(/IOA\|(dark|water)/)?.[1];
    const choice = tower ? (tower === "dark" ? "Tower of Darkness" : "Tower of Waters") : caption?.[2];
    const version = titles[choice];
    const own = title.replace(/ \(game\).*|\/.*/g, "").replace("Professor ", "");
    for (const [stage, team] of teams) {
      if (aside.test(stage) || /Mega Dimension/.test(stage)) continue;
      for (const game of (version ?? versions).split(" ")) {
        (games[game] ??= []).push({
          who: party.double ? plain(party.name) + " & " + plain(party.name2) : own === "Hexagon Brothers" ? plain(party.name) : own,
          leader:
            /Leader|Elite|Champion|League/i.test(plain(party.class) + " " + location) ||
            / Gym$/.test(location),
          rematch: path.some((h) =>
            /rematch|Weekend|Hall of Fame|Memory Link|Subsequent|post-Sevii/i.test(h),
          ),
          location,
          path,
          stage: stage === "Challenge Mode" ? "" : stage,
          choice: version ? undefined : choice,
          hard: stage === "Challenge Mode" || path.some((h) => /Challenge Mode/.test(h)),
          team,
        });
      }
    }
  }
}
function boss(game, who, location, team) {
  const list = (games[game] ??= []);
  const met = list.filter((f) => f.who === who);
  if (met.some((f) => JSON.stringify(f.team) === JSON.stringify(team))) return;
  list.push({ who, leader: !met.length, rematch: !!met.length, location, path: [], stage: "", team });
}

// The wiki omits or misstates these. The levels come from the pret disassemblies.
for (const [location, team] of [
  ["Mt. Moon", [["Ekans", 14], ["Meowth", 14], ["Koffing", 14]]],
  ["Team Rocket Hideout", [["Koffing", 25], ["Meowth", 25], ["Ekans", 25]]],
  ["Pokémon Tower", [["Meowth", 27], ["Arbok", 27], ["Weezing", 27]]],
  ["Silph Co.", [["Weezing", 31], ["Arbok", 31], ["Meowth", 31]]],
])
  games.yellow.push({
    who: "Jessie & James",
    leader: false,
    rematch: false,
    location,
    path: [],
    stage: "",
    team,
  });
for (const game of ["gold", "silver", "crystal"])
  for (const f of games[game])
    if (f.who === "Silver" && f.location === "Victory Road" && f.choice === "Cyndaquil")
      f.team.find(([name]) => name === "Magneton")[1] = 34;

// Corrections from pokebw2/res/trainers/data. In Route 5's Memory Link
// teams (709–711), move the whole monkey slot, including its set.
for (const game of ["black-2", "white-2"]) {
  for (const hard of [false, true]) {
    const rematches = games[game].filter((f) => f.who === "Cheren" && f.location === "Route 5" && f.hard === hard);
    const monkeys = new Map(rematches.flatMap((f) => f.team.map((m) => [m[0], m])));
    for (const f of rematches) {
      const name = { Snivy: "Simipour", Tepig: "Simisage", Oshawott: "Simisear" }[f.choice];
      const i = f.team.findIndex(([species]) => species.startsWith("Simi"));
      if (i < 0 || !monkeys.has(name)) throw Error("Unknown Route 5 team for " + f.choice);
      f.team[i] = monkeys.get(name);
    }
  }
  for (const { who, team, hard } of games[game])
    for (const mon of team) {
      const [name] = mon;
      const set = sets.get(mon);
      if (who === "Colress" && name === "Rotom") set.forme = "Rotom-Wash";
      if (who === "Hugh" && name === "Unfezant") set.ability = "Big Pecks";
      if (who === "Cheren" && hard && ["Patrat", "Pidove", "Lillipup"].includes(name))
        set.moves = set.moves.filter((move) => !["Detect", "Growl", "Helping Hand"].includes(move));
      if (who === "Burgh" && name === "Swadloon") set.moves = set.moves.filter((move) => move !== "Protect");
    }
}

// Bosses without a trainer are standalone Pokémon on their location's page.
for (const title of pages) {
  const trial = places.test(title) && !/Titan|Rogue/.test(title);
  if (!trial && title !== "Titan Pokémon") continue;
  let unnamed = 0;
  for (const { caption = "", path, ...mon } of solos(source[title].text)) {
    if (trial && !/Totem /.test(plain(caption))) continue;
    if (!trial && !/Titan$/.test(path.at(-1)) && !/Titanic/.test(path.at(-1))) continue;
    const [[, team] = []] = stages([mon]);
    if (!team) continue;
    // The innermost heading that names a game wins.
    const heading = path.findLast((h) => /Sun|Moon/.test(plain(h))) ?? "";
    const versions = !trial
      ? "scarlet violet"
      : heading === ""
        ? // Poni Canyon lists Sun and Moon first. Mina's trial is only in the later pair.
          title.includes("Canyon") && !unnamed++
          ? "sun moon"
          : "ultra-sun ultra-moon"
        : /Ultra Sun and Ultra Moon/.test(plain(heading))
          ? "ultra-sun ultra-moon"
        : /Sun and Moon/.test(plain(heading))
          ? "sun moon"
          : plain(heading).toLowerCase().replace(" ", "-");
    const name = (trial ? "Totem " : "Titan ") + team[0][0].replace(/ \(.*/, "");
    for (const game of versions.split(" ")) {
      if (game === "scarlet" && team[0][0] === "Iron Treads") continue;
      if (game === "violet" && team[0][0] === "Great Tusk") continue;
      boss(game, name, trial ? title : "", team);
    }
  }
}
for (const game of ["ultra-sun", "ultra-moon"])
{
  const necrozma = ["Necrozma", 60];
  sets.set(necrozma, {
    moves: ["Dragon Pulse", "Power Gem", "Smart Strike", "Photon Geyser"],
    ability: "Neuroforce",
    forme: "Necrozma-Ultra",
  });
  boss(game, "Ultra Necrozma", "Ultra Megalopolis", [necrozma]);
}

// Rogue Mega Evolutions are rows of a table with shared, row-spanning cells.
const rogue = source["Rogue Mega Evolution"].text.replace(/<ref[^>]*\/>|<ref[\s\S]*?<\/ref>/g, "");
const spans = [];
for (const row of rogue.slice(rogue.indexOf("==List of Rogue"), rogue.indexOf("Other instances")).split("\n|-")) {
  const cells = row.split("\n|").slice(1);
  const full = [];
  for (let i = 0; cells.length || spans[i]?.left; i++) {
    if (!spans[i]?.left) {
      const [, attributes = "", text] = cells.shift().match(/^((?:[^|[{]*\|)?)([\s\S]*)$/);
      spans[i] = { text, left: Number(attributes.match(/rowspan="?(\d+)/)?.[1] ?? 1) };
    }
    spans[i].left--;
    full[i] = spans[i].text;
  }
  const [mission, location, sprite, , level] = full;
  const number = sprite?.match(/MSP\/ZA\|(\d+)\|/)?.[1];
  if (!/Mission/.test(mission) || !number) continue;
  const name = species[Number(number) - 1];
  boss("legends-za", "Rogue " + name, place(location), [[name, Number.parseInt(level)]]);
}

const peak = (f) => Math.max(...f.team.map((m) => m[1]));
const identity = (f) =>
  JSON.stringify(f.choices ? Object.entries(f.choices).sort(([a], [b]) => a.localeCompare(b)) : f.team);
// Blue and Green share Red's parties, including its step names.
delete games.blue;
delete games.green;
const red = await readFile("data/games/red/trainers.json", "utf8");
// A main fight often has only a name ("Misty") in the guide. Keep its original
// location too, without changing any of the step names stored in saves.
const byArea = {};
async function indexFights(game, fights) {
  const areas = Object.keys(JSON.parse(await readFile(`data/games/${game}/encounters.json`, "utf8")));
  const lookup = {
    "Professor Oak’s Laboratory": "Pallet Town", "Mt. Silver Cave": "Mt. Silver",
    "Mt. Battle Area 1": "Mt. Battle", "Realgam Colosseum": "Realgam Tower",
    "Paldea League": "Pokémon League", "Glaseado Gym": "Glaseado Mountain",
    "Training grounds": "Jubilife Village",
  };
  if (game === "colosseum") lookup["Cipher Lab"] = "Shadow Pokémon Lab";
  if (game === "violet") lookup["Naranja Academy"] = "Uva Academy";
  if (["gold", "silver", "crystal", "heartgold", "soulsilver"].includes(game))
    lookup["Cinnabar Gym"] = "Seafoam Islands";
  const rows = byArea[game] = {};
  for (const { label, location } of fights) {
    if (/^(Titan |Totem |Rogue |Ultra Necrozma)/.test(label)) continue;
    // Cheren stops you at the foot of the stairs. Saves still use the mountain as the fight key.
    const outside = (game === "black" || game === "white") && label === "Cheren · Twist Mountain";
    const place = outside ? "Route 7" : lookup[location] ?? location;
    const area = areas.find((name) => name === place ||
      (/ (Gym|Stadium)$/.test(place) && name.replace(/ (City|Town|Island)$/, "") === place.replace(/ (Gym|Stadium)$/, "")));
    if (area) (rows[area] ??= []).push(label);
  }
}
// Red's hand-kept table uses a few shorter location names.
const kanto = {
  Misty: "Cerulean Gym", "Lt. Surge": "Vermilion Gym", Erika: "Celadon Gym", Koga: "Fuchsia Gym",
  Blaine: "Cinnabar Gym", Giovanni: "Viridian Gym", "Rival · Lab": "Pallet Town",
  "Rival · Cerulean": "Cerulean City", "Rival · Tower": "Pokémon Tower",
};
for (const game of ["red", "blue", "green"]) {
  await indexFights(game, Object.keys(JSON.parse(red)).map((label) => ({
    label, location: kanto[label] ?? label.split(" · ")[1]?.replace(/ rematch$/, ""),
  })));
}
for (const game of ["blue", "green"]) {
  await mkdir("data/games/" + game, { recursive: true });
  await writeFile(`data/games/${game}/trainers.json`, red);
}
for (const [game, list] of Object.entries(games)) {
  // Parties for different starters are variants of one fight.
  const fights = [];
  for (const party of list) {
    const last = fights.findLast((f) => f.who === party.who && f.stage === party.stage && f.hard === party.hard);
    const same =
      last &&
      party.choice &&
      last.choices &&
      !Object.hasOwn(last.choices, party.choice) &&
      last.location === party.location &&
      last.stage === party.stage &&
      last.path.join() === party.path.join();
    if (same) last.choices[party.choice] = party.team;
    else
      fights.push({
        ...party,
        ...(party.choice && { choices: { [party.choice]: party.team } }),
      });
  }
  for (const f of fights)
    if (f.choices && new Set(Object.values(f.choices).map((t) => JSON.stringify(t))).size === 1)
      delete f.choices;
  // Both partners' pages list a double battle.
  const seen = new Set();
  const listed = fights.filter((f) => {
    const key = [f.who, f.location, f.rematch, identity(f)].join();
    return !seen.has(key) && seen.add(key);
  });
  const groups = Map.groupBy(listed, (f) => f.who);
  for (const [who, own] of groups) {
    const story = own.filter((f) => !f.rematch && !f.hard && !f.stage);
    const main = story.find((f) => f.leader) ?? (story.length === 1 ? story[0] : undefined);
    for (const f of own) {
      const mode = (f.stage && " · " + f.stage) + (f.hard ? " · Challenge Mode" : "");
      f.label =
        f === main || ((f.hard || f.stage) && !f.rematch && main?.location === f.location)
          ? who + mode
          : who + (f.location && " · " + f.location) + (f.rematch ? " rematch" : "") + mode;
    }
  }
  const taken = Map.groupBy(listed, (f) => f.label);
  const out = {};
  for (const same of taken.values()) {
    const unique = [];
    for (const f of same.sort((a, b) => peak(a) - peak(b))) {
      const key = identity(f);
      if (!unique.some((u) => identity(u) === key)) unique.push(f);
    }
    unique.forEach((f, i) => (f.label += i ? " " + (i + 1) : ""));
    for (const f of unique) out[f.label] = f;
  }
  const sorted = Object.values(out).sort((a, b) => peak(a) - peak(b));
  await indexFights(game, sorted);
  await mkdir("data/games/" + game, { recursive: true });
  await writeFile(
    `data/games/${game}/trainers.json`,
    table(sorted.map((f) => [f.label, f.choices ?? [f.team]])),
  );
  // sets.json repeats the parties' order: [moves, ability, item, battle forme] for each member.
  const row = (team) =>
    team.map((m) => {
      const { moves = [], ability = "", item = "", forme = "" } = sets.get(m) ?? {};
      const cells = [moves, ability, item, forme];
      while (cells.length > 1 && !cells.at(-1)) cells.pop();
      return cells;
    });
  await writeFile(
    `data/games/${game}/sets.json`,
    "{\n" +
      sorted
        .map((f) => {
          const value = f.choices
            ? Object.fromEntries(Object.entries(f.choices).map(([key, team]) => [key, row(team)]))
            : [row(f.team)];
          return `  ${JSON.stringify(f.label)}: ${JSON.stringify(value)}`;
        })
        .join(",\n") +
      "\n}\n",
  );
  console.log(game, sorted.length);
}
await writeFile("data/generated/fight-areas.json", table(Object.entries(byArea)));
if (skipped.length) console.log("Skipped incomplete parties:\n" + skipped.join("\n"));
