# ROM hacks

Choose **ROM hacks** in the game list or search for a hack, mode or author. Check its support for encounters, the timeline, battle analysis, Strict mode and game save import before you start. Partial coverage is marked on the game. A run keeps the exact mode and version you picked. Copies, collaborators and offline exports use the same game key.

The hack’s Pokémon and forms appear in Add Pokémon and the roster API even with Strict mode off. A local Pokédex number belongs only to that hack. A Pokémon without a number, such as Chillet, leaves it blank.

## Supported

| Hack | Games | Covers |
| --- | --- | --- |
| Radical Red 4.1, by soupercell | `radical-red`, `radical-red-hardcore` | Encounters by place and time of day, leaders, rivals and bosses in both modes, level caps, learnsets, abilities, items, types and damage |
| Renegade Platinum 1.3.0, by Drayano | `renegade-platinum` (Complete), `renegade-platinum-classic` | Wild slots by time and floor, gifts, trades, bosses, League teams, changed evolutions, moves, abilities, stats and types |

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
