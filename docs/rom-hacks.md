# ROM hacks

Choose **ROM hacks** in the game list or search for a hack, mode or author. Check its support for encounters, the timeline, battle analysis, Strict mode and game save import before you start. Partial coverage is marked on the game. A run keeps the exact mode and version you picked. Copies, collaborators and offline exports use the same game key.

The hack’s Pokémon and forms appear in Add Pokémon and the roster API even with Strict mode off. A local Pokédex number belongs only to that hack. A Pokémon without a number, such as Chillet, leaves it blank.

For other hacks, [open or make a game file](game-definitions.md). Choose **Build a game** in the picker to create a route, map and Pokédex without editing JSON. Two examples show how the data works. For English GBA hacks with the original Emerald, FireRed or LeafGreen layouts, try the experimental [local GBA reader](rom-data.md). A game file travels with your run. A simple **+ Custom game** also works when you just need a title and roster.

For a randomized English Gen III game, [read a ZX 4.6.1 log](randomizer-logs.md). Choose the sections and battles to keep, then edit the resulting game file. The browser leaves out the seed, settings and diagnostics.

For a save with documented, plain fixed-size records, see [custom party layouts](party-layouts.md). The **Save import** label in the picker describes built-in readers. To follow a live GBA party, [pair a custom mGBA window](party-layouts.md#follow-a-custom-gba-game). A community layout is a separate file and needs its own checks. English Radical Red 4.1 also has an experimental [built-in mGBA reader](tracking.md#radical-red-41) for Normal and Hardcore.

## Check compatibility

Open **Game → ROM hack support** to check the mode and revision in your current run. Manual tracking and a **.nuz** backup work for all of these. Export a game profile to share the setup and a game file to share a community definition. The readers below are experimental and use English in-game saves. Tests use synthetic records. No reader loads an emulator save state or writes a game save.

| Version | File and PC | Later saves | Live preset |
| --- | --- | --- | --- |
| Radical Red 4.1 | 128 KiB .sav or .srm · 25 boxes | Review each update, manual badges | mGBA 0.10.5 · party only, review each change |
| Odyssey 4.1.1 | 128 KiB .sav or .srm · 14 boxes | Review each update, manual stratum progress | None |
| Renegade Platinum 1.3.0 | 512 KiB .sav or .dsv · 18 boxes | Badges and optional automatic progress after review | None |
| Community game file | No built-in reader | Use a compatible custom layout | Custom layout only |

The GBA files can include a 16-byte clock. A Platinum file can have a footer under 4 KiB. The catalog lists the tested fields for each version. The [run API](api.md#rom-hack-support) includes the same information for imported game files.

## Supported

| Hack | Games | Covers |
| --- | --- | --- |
| Radical Red 4.1, by soupercell | `radical-red`, `radical-red-hardcore` | Encounters by place and time of day, leaders, rivals and bosses in both modes, level caps, learnsets, abilities, items, types, damage and experimental [save reading](game-saves.md#radical-red) |
| Odyssey 4.1.1, by PacoScarso_ | `odyssey` (Normal), `odyssey-hard`, `odyssey-picnic` | Starter pair, Aether, forms, trades, sea encounters, stratum caps, doubles, Hard boss teams and experimental [save reading](game-saves.md#odyssey) |
| Renegade Platinum 1.3.0, by Drayano | `renegade-platinum` (Complete), `renegade-platinum-classic` | Wild slots by time and floor, gifts, trades, bosses, League teams, changed evolutions, moves, abilities, stats and types |

### Pokémon Odyssey

[Odyssey 4.1.1](https://www.pokecommunity.com/threads/pokemon-odyssey-complete-v4-1-1.488536/) uses FireRed as its base. Choose Plusle or Minun to lead a guided run. Both join at level 5. The second goes into a box if your party size is one. The Game tab links to [DexDB’s Odyssey reference](https://dexdb.io/odyssey/). The guide and calculator work offline.

- **Normal and Hard** use level caps of 18, 30, 40, 50, 60, 65, 70 and 75 for the eight strata. **Picnic** has no caps. Stratum progress uses the existing crystal markers.
- **Encounters** cover 67 areas, including the second starter, F.O.E.s, naval exploration, Wonder Trade and five sidequest trades. Select the method to see levels and odds where known. The 102 percentage tables describe a single encounter before rules apply. For trades, enter the received level. The three maps are diagrams for tracking catches. The dotted trails show a suggested order through the dungeon.
- **Hard** includes 45 documented parties across the story, side quests, sea fights and postgame. Karin has five level 18 Pokémon, including Scyther. **Normal and Picnic** use estimated parties with known changes. Karin has Lileep and Jigglypuff at 16 and Illumise and Volbeat at 17. When only a range is known the guide uses the highest level. Outside sea fights, it estimates level moves and drops Hard-specific equipment, natures and EVs.
- **Battle analysis** uses doubles and Gen IV calculations with Odyssey’s stats, 443 moves and 18-type chart, including Aether in place of Fairy. Unlisted opponent IVs default to 31. Custom abilities, move effects, scripted battles and AI can differ. The 403 names and six additional forms include the five Battle Bond forms and Galarian Farfetch’d. Single Etrian variants use their species name. A species without matching art uses a placeholder. The editor accepts custom pictures.
- **Import and tracking** support experimental [English 4.1.1 in-game saves](game-saves.md#odyssey) in all three modes. Set gender and stratum progress manually.

To rebuild the data, use the [three original 4.1.1 workbooks and reference tables](https://github.com/nishxpatel/Pokemon-Odyssey-Docs-App/tree/31b1effbda21e23c706e6713cd8fec5cd989c89f) and the [Talrega Pokédex data](https://github.com/epieffe/talrega-dex/tree/7ebd84393565069684f0eb01f958d083a99d70e8). From the first checkout, copy `site/data/items.json` and `site/data/meta.json` into an empty tables directory. From the second use `data.json`. Only factual data is read. The extractor uses the Python standard library and does not run spreadsheet formulas.

```sh
python3 tools/odyssey-sheets.py /path/to/docs > /path/to/tables/sheets.json
node tools/odyssey.mjs /path/to/tables /path/to/talrega/data.json /path/to/PKMN_save_editor.html
npm run data:compile
```

For the optional third argument use the pinned [PKMN reference](https://github.com/ilpk94/PKMN-save-editor/blob/92ee9552cc1bbbdb6792c6ce7452c3a6ac927dc1/PKMN_save_editor.html). The tool reads only JSON rows for Odyssey’s plain records, species, growth rates, stats, abilities, moves, items and locations. It checks each matching stat line and joins 409 species and forms by name, with explicit aliases. The save’s species slot can differ from the Pokédex number. Yggdreon uses slot 350 and displays as #298. Two corrections to the companion dex agree with the cartridge tables and individual references for [Probopass](https://dexdb.io/odyssey/probopass/) (Sturdy and Levitate) and [Murkrow](https://dexdb.io/odyssey/murkrow/) (42 Special Defense). The save reader uses the [CFRU section layout](https://github.com/Skeli789/Complete-Fire-Red-Upgrade/blob/b637a27898b14e25dd24d0f69a3e302f0069deb8/src/save.c), 100-byte party records and 80-byte PC records. Its tests use synthetic data.

The importer verifies the chart against both sources. It repairs spreadsheet dates in level ranges and checks every published percentage table. The suggested order, maps and trade requests are maintained by hand. [Mode differences](https://dexdb.io/odyssey/modes/) and individual exceptions such as [Karin](https://dexdb.io/odyssey/trainers/karin/) were checked manually. No DexDB download or network call is needed.

### Renegade Platinum

[Save import and tracking](game-saves.md#renegade-platinum) support the two editions when chosen explicitly.

Select **Complete** for the custom type and stat changes or **Classic** for the more traditional roster. In Complete, Charizard is Fire/Dragon and can have Levitate. In Classic, it’s Fire/Flying. Both editions add Fairy, replace Brine with Scald and let Haunter evolve into Gengar at level 36.

- The route contains 81 locations plus the starter and 65 guided battles. Sections of a route and cave floors share an encounter. Change **Encounter method** for time, terrain and section. A percentage is the published chance per slot, before any dupes rule. Radar percentages apply to special slots. The min and max are area ranges, so confirm the level at capture. The rods have fixed levels 10, 25 and 50.
- The four Good Rod and Super Rod tables on Routes 203 and 230 do not add up to 100%. Their levels and species are listed without percentages. Choose the trade level manually. Phione requires breeding.
- Gym caps use the leader’s ace at levels 16, 26, 33, 39, 44, 53, 56 and 62. The rival’s team follows your starter. Each League member has four first-round variants and a separate rematch. Side opponents in a building or town without a catch are listed with a nearby stop. The guide treats multi-trainer battles as separate teams. The first [Distortion World fight](https://www.reddit.com/r/pchaltv/comments/1viy3qx/) against Cyrus opens as a double battle.
- The 493 species and 12 form rows use the published level moves. Machine, tutor and egg lists start with Platinum compatibility and incorporate the documented changes. Strict mode can miss combinations. Evolution hints identify changed requirements and do not force a particular level when recording your run.
- Battle estimates use Gen IV calculations with the hack’s stats, move power, categories, PP, accuracy and modern type matrix. Unlisted opponent IVs use 31. If a published opponent ability is unavailable in the selected edition the first slot is used. Move secondary effects, AI, abilities and special battle scripts can differ.

To rebuild, run `node tools/renegade-platinum.mjs /path/to/data/documentation`, then `npm run data:compile`. Use Drayano’s [plain text reference at 7e8956b](https://github.com/zhenga8533-archive/renegade-platinum-wiki/tree/7e8956b8f138deaece1ed9c3ee7be22dc1437438/data/documentation). It supplies the facts in Wild Pokémon, Special Events, Trade Changes, Trainer Pokémon, Pokémon Changes, Move Changes, Item Changes and Evolution Changes. The importer reads text without running any downloaded code. Baseline species and move numbers use the project’s existing `@smogon/calc` and Pokémon data. The type matrix was checked against the [community calculator at 8788389](https://github.com/lsaa/renplat-calc/tree/87883898fb9bc08173ed7101b334e283391faf42).

### Radical Red's sources

Radical Red's source code isn't public. It's built on the open [Complete Fire Red Upgrade](https://github.com/Skeli789/Complete-Fire-Red-Upgrade) engine, but the hack's own changes aren't published there.

- **Game data** comes from the community's [Radical Red Pokédex](https://github.com/JwowSquared/Radical-Red-Pokedex) at commit `488a091`. That repository has no license. Only facts are imported, such as names, numbers and teams. Its descriptions and images are not.
- **Damage** uses the MIT-licensed [Radical Red Showdown calculator](../vendor/radical-red-calc/README.md).

The two were made separately, so they check each other. Every imported opponent whose moves can be matched has the same nature, IVs and EVs in both.

The area trainer picker uses the Pokédex’s [location and team data](https://github.com/JwowSquared/Radical-Red-Pokedex/blob/488a091/data.js). The importer keeps Normal and Hardcore teams separate. It resolves scaling levels at the same stage cap as the guided fights.

Trade requests for both modes come from [Nuzlocke Atlas’s Radical Red 4.1 trade list](https://nuzlockeatlas.com/radical-red/gifts-and-statics/) and the [community’s Route 2 Chillet record](https://www.reddit.com/r/pokemonradicalred/comments/1bm5vwc/known_locations_for_pok%C3%A9mon_added_in_41_so_far/).

### Radical Red save data

The [4.1 save reader](game-saves.md#radical-red) targets the plain 100-byte party and compact 58-byte PC records described in the [PUSE 4.1 audit](https://github.com/Zannael/PUSE/blob/bbfc652d5e50530ec86cad2d3896c0df37448bfe/romre/CFRU_IMPLEMENTATION_PLAN.md) and its [section and box layout](https://github.com/Zannael/PUSE/blob/bbfc652d5e50530ec86cad2d3896c0df37448bfe/frontend/src/core/radicalRed41Profile.json). The [CFRU section sizes](https://github.com/Skeli789/Complete-Fire-Red-Upgrade/blob/b637a27898b14e25dd24d0f69a3e302f0069deb8/src/save.c) and [experience thresholds](https://github.com/pret/pokeemerald/blob/master/src/data/pokemon/experience_tables.h) describe the numeric checks. The reader was written for the Generator and uses synthetic tests. It never edits a save or runs third-party code.

Rebuild the separate cartridge lookup with the Radical Red Pokédex checkout above, the [4.1 growth, gender and ability slot data](https://github.com/Zannael/PUSE/blob/bbfc652d5e50530ec86cad2d3896c0df37448bfe/frontend/src/core/radicalRed41Data.json) and the `MLOC` row in the [PKMN save editor](https://github.com/ilpk94/PKMN-save-editor/blob/92ee9552cc1bbbdb6792c6ce7452c3a6ac927dc1/PKMN_save_editor.html). Keep the files outside this checkout. The tool reads the location list as JSON. It ignores code, artwork and patch data.

```sh
node tools/radical-red.mjs /path/to/Radical-Red-Pokedex --save-table /path/to/radicalRed41Data.json /path/to/PKMN_save_editor.html
node --test tests/cfru.test.mjs
```

### Radical Red live party

Use [the script for 4.1](tracking.md#radical-red-41) on desktop mGBA. The local reader checks two values from [the section and PC tables](https://github.com/Zannael/PUSE/blob/bbfc652d5e50530ec86cad2d3896c0df37448bfe/romre/CFRU_IMPLEMENTATION_PLAN.md) before each sample. The word at `0x080DA23C` must point to `0x09148BF0` and the table at `0x09148930` must start with `0x02029318`. These checks reduce the risk of interpreting another FireRed hack as Radical Red. They cannot prove the exact build or difficulty.

The [CFRU RAM symbols](https://github.com/Skeli789/Complete-Fire-Red-Upgrade/blob/b637a27898b14e25dd24d0f69a3e302f0069deb8/BPRE.ld), [party observations](https://github.com/Diving-Fish/pokemon-nuzlocke-tracker/blob/83ec319184676c156c66e8268a7a92ffadb71d56/adapters/radical-red/party_export.lua) and [independent save comparison](https://github.com/Zannael/PUSE/blob/bbfc652d5e50530ec86cad2d3896c0df37448bfe/backend/tools/radical_red_game_validation.py) document the party in memory. Read the count at `0x02024029`, up to six 100-byte records at `0x02024284` and the public trainer ID at offset 10 from the checked second save block pointer at `0x0300500C`. The browser uses the save reader’s species, form, move and item tables. Tests cover synthetic party records, including a local pairing with mGBA 0.10.5. A playthrough on a real patched game remains unverified.

### What to know

- Many opponents scale with the player's strongest Pokémon. They're listed as they'd be for a party at the level cap.
- The sources give no level for gifts, trades and stationary Pokémon, so the timeline asks for it.
- Raid dens aren't listed as encounters.
- Which rival team you meet is a choice in the timeline, because the sources don't say how the 27 starters map to them.
- The route has no forks or side trips marked yet.

## Adding a hack

1. Add an entry to `src/rom-hacks.ts` with a `hack` field. Modes with different teams or caps are separate games that share a hack `id`. IDs are permanent once a run uses them.
2. Write an importer like `tools/radical-red.mjs`. Read downloads as data and never run them. It writes:
   - `data/games/<game>/encounters.json` and `trainers.json`, as for any game. For each Trade encounter, add the matching request to [`data/trades.json`](../data/README.md).
   - `area-trainers.json` maps encounter areas to lists of guided fight keys or `[trainer name, [[species, level], …]]` rows. The compiler includes the table with the corresponding game.
   - `sets.json`, one row per Pokémon: `[moves, ability, item, battle forme, nature, IVs, EVs]`, leaving off empty ends.
   - `caps.json`, the level cap at each fight, if the hack sets its own.
   - `data/hacks/<id>.json`, with its moves, items and Pokémon. Forms are named `Vulpix (Alolan)`.
3. Add the step order to `data/journeys.json` and the game to `src/compatibility.ts`.
4. For a standard damage formula with changed stats, moves or types, use `tools/hack-tables.mjs` and `src/battle/local-generation.ts`. For a separate battle engine, bundle its calculator with `tools/bundle-calc.mjs` and register the loader in `src/battle/engine.ts` and the `engine` field in `src/rom-hacks.ts`. Check its license, and read what it does before including it.
5. Run `npm run data:compile` and add the hack to `tests/hacks.test.mjs`.

Use full names for moves, abilities and items. Games often shorten them, and a calculator ignores a name it doesn't know.
