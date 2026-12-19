# Battle estimates

The selected game determines the battle generation and version group. A generation override uses the corresponding generation’s first main-series pair for estimated moves. Missing moves come from level-up tables for the current species, without assuming TMs or earlier evolutions. Recorded moves take precedence.

- Gen I uses the Red mechanics in src/red/battle.ts, including one Special stat. Yellow uses its own level-up moves.
- Gens II–IX use [Smogon's damage calculator](https://github.com/smogon/damage-calc/tree/master/calc) with standard singles rules. Recorded stats override computed values. Missing stats use 9 Attack DV and 8 other DVs for Gen II, or 15 IVs from Gen III, with zero EVs unless supplied. Gen II uses one Special DV and training value. Enter IVs on the 0–31 scale. A recorded ability, held item or nature is used when supported. No ability is assumed.
- Damage is for one hit from full health. The preview doesn't simulate battle history, weather, field effects, transformations, badge boosts, or custom ROM mechanics. Fixed damage and variable-power moves without a usable base power are unrated. The coverage grid shows type interactions separately from ability and item effects.

## Offline data

Run `node tools/learnsets.mjs` to regenerate the compact tables from [PokeAPI CSV data](https://github.com/PokeAPI/pokeapi/tree/b5b860c21d16c158c53cf5a26bc576fac17ea1e9/data/v2/csv). An optional directory argument reads previously downloaded CSVs. Identical move progressions share one entry across titles. Colosseum, XD, Let’s Go and Legends use standard generation approximations. Z-A uses Scarlet/Violet learnsets.
