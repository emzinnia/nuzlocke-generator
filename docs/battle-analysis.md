# Battle estimates

The selected game determines the battle generation and version group. A generation override uses the corresponding generation’s first main-series pair for estimated moves. Missing moves come from level-up tables for the current species, without assuming TMs or earlier evolutions. Recorded moves take precedence.

Trainers use the moves, abilities and held items they have in the game, from `data/games/*/sets.json`. A held Mega Stone puts the Mega Evolution in the fight. Their IVs aren't recorded, so from Gen III they count as 31. That can overstate them slightly.

- Gen I uses the Red mechanics in src/red/battle.ts, including one Special stat. Yellow uses its own level-up moves.
- ROM hacks can bring [their own calculator](rom-hacks.md). It loads the first time a run needs it.
- Gens II–IX use [Smogon's damage calculator](https://github.com/smogon/damage-calc/tree/master/calc) with standard singles rules. Recorded stats override computed values. Missing stats use 9 Attack DV and 8 other DVs for Gen II, or 15 IVs from Gen III, with zero EVs unless supplied. Gen II uses one Special DV and training value. Enter IVs on the 0–31 scale. A recorded ability, held item or nature is used when supported. No ability is assumed.
- Damage is for one use of a move from full health. A move that hits 2–5 times counts as three hits, and Magnitude as its usual 70 power. The preview doesn't simulate battle history, weather, field effects, transformations, badge boosts, or custom ROM mechanics. Counterattacks, one-hit KO moves and Shadow moves are unrated. The coverage grid shows type interactions separately from ability and item effects.

## The plan

`src/battle/plan.ts` races each party member against each opponent. Both start at full health and use their strongest hit. The player gets the lowest damage roll and the opponent the highest, and a Speed tie counts as slower.

| Result | Meaning |
| --- | --- |
| `safe` | Wins and keeps at least half its health |
| `wins` | Wins with less than half left |
| `risky` | Wins with average rolls but not the worst ones |
| `unknown` | Might win, but some of the opponent's damage can't be worked out, such as against a type the game doesn't have |
| `loses` | Doesn't win within 10 hits, or has no rated attack |

Sturdy and Focus Sash survive one hit. Choice Scarf and Iron Ball change Speed. Critical hits, status, stat changes, weather, accuracy, priority, switching and healing aren't modeled, so treat a safe result as advice.

Opponents nobody beats are threats. The plan then checks living Pokémon in boxes and suggests up to three that beat a threat, trained to the party's highest level. One with recorded stats stays at its own level.

## Move names and types

The editor and portrait use the selected game’s generation. Custom games use their roster generation for display. Analysis uses the battle generation, which can differ for a ROM hack. Searching for either spelling of a renamed move finds one suggestion. Changing games leaves the stored text intact. Moves from later games remain available for manual backports and use their earliest known type. Analysis needs data for the chosen battle generation to estimate damage.

Run `node tools/generation-data.mjs` to rebuild the offline move index and Pokémon type changes from the installed calculator and local reference tables. English move names and the Legends Z-A exception for Growth follow [Bulbapedia’s move change history](https://bulbapedia.bulbagarden.net/wiki/List_of_modified_moves#Name_changes). The index tracks type changes, not individual cartridge learnability.

## Offline data

Strict mode uses `data/generated/compatibility.json`, which records every move a Pokémon can have in each game across all levels. Run `node tools/compatibility.mjs` to rebuild it from the same [PokeAPI CSV data](https://github.com/PokeAPI/pokeapi/tree/b5b860c21d16c158c53cf5a26bc576fac17ea1e9/data/v2/csv), with abilities by generation and held items by game. From Gen VIII, [PKHeX’s item lists](https://github.com/kwsch/PKHeX/tree/393742353e7f679f5be8838b30acfd362e05bf98/PKHeX.Core/Items) decide the held items, because those games still describe ones they no longer have. `tools/special-moves.json` adds moves that only in-game gifts, trades and Shadow Pokémon know, checked against [PKHeX’s scripted encounters](https://github.com/kwsch/PKHeX/tree/393742353e7f679f5be8838b30acfd362e05bf98/PKHeX.Core/Legality/Encounters/Data). The battle estimator still predicts unrecorded moves from level alone.

Run `node tools/learnsets.mjs` to regenerate the compact tables from [PokeAPI CSV data](https://github.com/PokeAPI/pokeapi/tree/b5b860c21d16c158c53cf5a26bc576fac17ea1e9/data/v2/csv). An optional directory argument reads previously downloaded CSVs. Identical move progressions share one entry across titles. Colosseum, XD, Let’s Go and Legends use standard generation approximations. Z-A uses Scarlet/Violet learnsets.
