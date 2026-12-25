# Editor data

Edit the catalogs here, not the archived `reference/` snapshot.

- `core/`: shared catalogs. Preserve `pokemon.json` order (Dex numbers) and existing species keys. Locations are shared by region.
- `battle/`: attack-first matchups. Unlisted targets take neutral damage. Ability effects are separate.
- `generations/`: sparse numeric replacements against the modern chart, not cumulative patches. Gen 2 covers 2–5; Gen 6–9 use the base. Types unavailable in an era are excluded.
- `games/`: game index and title-specific tables. Red keeps its ordered damage operations because intermediate rounding matters.
  - `encounters.json` maps area → method → species → possible levels. It lists Pokémon that can appear, not their odds. `Starter` comes first. Traded Pokémon that keep the level of the one given list every level they can have.
  - `trainers.json` maps each notable fight to its parties, each a list of `[species, level]`. A name on its own is that trainer's main fight. Others add a place, and `rematch` or `Challenge Mode` where needed. When a party depends on the player's starter, the value is an object keyed by starter instead of a list.
  - `sets.json` repeats the parties in `trainers.json` with what each Pokémon brings: `[moves, ability, held item, battle forme]`, leaving off empty ends. It comes from the same Bulbapedia pages and is compiled into `generated/sets.json`. Red, Blue and Green keep theirs in `src/red/battle.ts`.
  - Regional forms follow the name, as in `Vulpix (Alolan)`. Other forms use the species name.
  - Colosseum and XD list Shadow Pokémon under each place where their holder can be fought, at the level they are caught. Colosseum’s second starter has its own entry because players receive both. Japan-only e-Reader Pokémon are left out.
  - Battle facilities, tournaments, partners and Legends: Arceus's Clover, whose levels scale, are left out.
- `journeys.json`: a suggested step order for each group of games, with badges and League fights. `" | "` joins alternatives, where one player only meets one of them. `(*)` ends a name to include every area it begins. Compilation fails on an unknown name, adds unlisted fights and places at the end, and puts each Challenge Mode fight with its normal one.
  - `optional` lists places the story never requires. `forks` lists branches as `{kind, paths, names?}`: `any` paths can be done in any order, `either` paths each lead on, and `tracks` run side by side. A path holds steps, or `"A > B"` for every step from A to B. Leave out anything uncertain, since an unmarked step simply stays on the main line.
- `nuzlocke/`: preserve package names and clause positions used by saves.
- `generated/`: commit outputs, never edit directly. `npm run data:compile` validates species and every game's encounters and parties, and compiles matchups and `journeys.json` before production builds. Run it manually during development. `tools/generation-data.mjs` produces move and species changes; `tools/learnsets.mjs` produces level-up learnsets for battle estimates; `tools/compatibility.mjs` produces every legal move, ability and held item per game for Strict mode. In that file, each species has one entry per game group listing only the moves that change from the group before, at two characters per move, and omitting moves its earlier stages already have. `0` means it isn’t in those games.

`node tools/radical-red.mjs <Radical-Red-Pokedex checkout>` rebuilds `hacks/radical-red.json` and both Radical Red games. See [ROM hacks](../docs/rom-hacks.md).

`node tools/encounters.mjs [cache directory]` rebuilds every `encounters.json` except Red's. Wild Pokémon come from PokeAPI through Sword and Shield, with gaps filled from PKHeX, and from PKHeX and Bulbapedia after that. `tools/encounter-fixes.json` corrects Gold, Silver and Crystal against the pret disassemblies. `node tools/trainers.mjs [cache.json]` rebuilds every `trainers.json` and `sets.json` except Red's from Bulbapedia. Blue and Green copy Red's. Edits to the generated files are lost on the next rebuild, so correct the tools instead. PokeAPI and PKHeX are pinned to a commit. Bulbapedia is read live unless a cache is given.

Use the existing domain modules (`src/dex.ts`, `src/species-types.ts`, `src/move-catalog.ts`, `src/journey.ts`, and `src/red/battle.ts`) for lookups. Keep saved identifiers and API responses independent of file paths.
