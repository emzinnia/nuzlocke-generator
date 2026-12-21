# Editor data

Edit the catalogs here, not the archived `reference/` snapshot.

- `core/`: shared catalogs. Preserve `pokemon.json` order (Dex numbers) and existing species keys. Locations are shared by region.
- `battle/`: attack-first matchups. Unlisted targets take neutral damage. Ability effects are separate.
- `generations/`: sparse numeric replacements against the modern chart, not cumulative patches. Gen 2 covers 2–5; Gen 6–9 use the base. Types unavailable in an era are excluded.
- `games/`: game index and title-specific tables. Red keeps its ordered damage operations because intermediate rounding matters.
- `nuzlocke/`: preserve package names and clause positions used by saves.
- `generated/`: commit outputs, never edit directly. `npm run data:compile` validates species, Red encounters and parties, and compiles matchups before production builds. Run it manually during development. `tools/generation-data.mjs` produces move and species changes; `tools/learnsets.mjs` produces learnsets and Red machines.

Use the existing domain modules (`src/dex.ts`, `src/species-types.ts`, `src/move-catalog.ts`, `src/red/journey.ts`, and `src/red/battle.ts`) for lookups. Keep saved identifiers and API responses independent of file paths.
