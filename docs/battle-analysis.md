# Battle estimates

The selected game determines the battle generation and version group. A generation override uses the corresponding generation’s first main-series pair for estimated moves. Missing moves come from level-up tables for the current species, without assuming TMs or earlier evolutions. Recorded moves take precedence.

Trainers use the moves, abilities and held items they have in the game, from `data/games/*/sets.json`. A held Mega Stone puts the Mega Evolution in the fight. Their IVs come from `data/games/*/ivs.json` in Gens II–IV, taken from the [pret](https://github.com/pret) disassemblies by `node tools/trainer-ivs.mjs <cache folder>`. A few of Platinum's trainers have IVs the game rolls at random. Nothing open lists the later games' or the Orre games', so those count as 31, the most they could be. Analysis says when it's doing that. Trainers' natures aren't recorded either and count as neutral.

## Trying conditions

Analysis is a calculator. [`src/battle/conditions.ts`](../src/battle/conditions.ts) describes everything a run doesn't record: the field, each side of it, and changes to one Pokémon. It's plain data, shared by the editor and the API, and is never saved to the run.

| Part | What it holds |
| --- | --- |
| Field | Weather, terrain, Gravity, Trick Room, critical hits and double battles |
| Side | Stealth Rock, Spikes, Reflect, Light Screen, Aurora Veil, Tailwind and Helping Hand |
| Pokémon | HP, status, stat stages, Tera, level, moves, held item, ability, nature, IVs and EVs |

Only what a generation has is offered. Changing a nature, an IV, an EV or a level estimates all of that Pokémon's stats, because recorded ones belong to the old values. A damage range is one hit. The chance to KO also counts hazards, items, status and weather between hits. Changes to the opponents and the field last until you pick another fight, and changes to your party until you open another Nuzlocke.

- Gen I uses the Red mechanics in src/red/battle.ts, including one Special stat. Yellow uses its own level-up moves.
- ROM hacks can bring [their own calculator](rom-hacks.md). It loads the first time a run needs it.
- Gens II–IX use [Smogon's damage calculator](https://github.com/smogon/damage-calc/tree/master/calc) with standard singles rules. Recorded stats override computed values. Missing stats use 9 Attack DV and 8 other DVs for Gen II, or 15 IVs from Gen III, with zero EVs unless supplied. Gen II uses one Special DV and training value. Enter IVs on the 0–31 scale. A recorded ability, held item or nature is used when supported. No ability is assumed.
- Damage is for one use of a move. A move that hits 2–5 times counts as three hits, and Magnitude as its usual 70 power. The preview doesn't simulate battle history, transformations, badge boosts, or custom ROM mechanics. Counterattacks, one-hit KO moves and Shadow moves are unrated.

Moves that always change stats, listed in [`src/battle/stages.ts`](../src/battle/stages.ts), can be used from the move list to apply their stages. Contrary, Simple, Clear Body, White Smoke and Full Metal Body count. A chance to change a stat isn't applied.

Double battles weaken screens and moves that hit both foes, by half in Gen III and a quarter after. The fights in [`src/battle/doubles.ts`](../src/battle/doubles.ts) start that way.

[`src/battle/turn.ts`](../src/battle/turn.ts) plays one turn with two out on each side. Each Pokémon uses the move and target it's given, or its strongest move against the first target. Priority goes first, then Speed. The chance to faint combines every pair of damage rolls. A Pokémon that's certain to faint before its move doesn't make it. A partner's Lightning Rod, Storm Drain, Friend Guard, Battery, Power Spot, Steely Spirit, Flower Gift, auras and Ruin abilities count.

A turn assumes every move lands, and leaves out hazards, damage at the end of the turn, Protect, Follow Me, Wide Guard and berries used up between hits. Use stat stages for Intimidate. A move aimed at a foe that has already fainted isn't turned on the other one, and spread moves keep their reduced damage.

## The plan

The API also returns a plan. The editor leaves the conclusions to the player. `src/battle/plan.ts` races each party member against each opponent. Both start from the health they have and use their strongest hit. The player gets the lowest damage roll and the opponent the highest, and a Speed tie counts as slower.

| Result | Meaning |
| --- | --- |
| `safe` | Wins and keeps at least half its health |
| `wins` | Wins with less than half left |
| `risky` | Wins with average rolls but not the worst ones |
| `unknown` | Might win, but some of the opponent's damage can't be worked out, such as against a type the game doesn't have |
| `loses` | Doesn't win within 10 hits, or has no rated attack |

Sturdy and Focus Sash survive one hit. Items, paralysis, stat stages, Tailwind, Trick Room and weather abilities change who goes first. Hazards, damage between turns, accuracy, priority, switching and healing aren't modeled, so treat a safe result as advice.

Opponents nobody beats are threats. The plan then checks living Pokémon in boxes and suggests up to three that beat a threat, trained to the party's highest level. One with recorded stats stays at its own level.

## Move names and types

The editor and portrait use the selected game’s generation. Custom games use their roster generation for display. Analysis uses the battle generation, which can differ for a ROM hack. Searching for either spelling of a renamed move finds one suggestion. Changing games leaves the stored text intact. Moves from later games remain available for manual backports and use their earliest known type. Analysis needs data for the chosen battle generation to estimate damage.

Run `node tools/generation-data.mjs` to rebuild the offline move index and Pokémon type changes from the installed calculator and local reference tables. English move names and the Legends Z-A exception for Growth follow [Bulbapedia’s move change history](https://bulbapedia.bulbagarden.net/wiki/List_of_modified_moves#Name_changes). The index tracks type changes, not individual cartridge learnability.

## Offline data

Strict mode uses `data/generated/compatibility.json`, which records every move a Pokémon can have in each game across all levels. Run `node tools/compatibility.mjs` to rebuild it from the same [PokeAPI CSV data](https://github.com/PokeAPI/pokeapi/tree/b5b860c21d16c158c53cf5a26bc576fac17ea1e9/data/v2/csv), with abilities by generation and held items by game. From Gen VIII, [PKHeX’s item lists](https://github.com/kwsch/PKHeX/tree/393742353e7f679f5be8838b30acfd362e05bf98/PKHeX.Core/Items) decide the held items, because those games still describe ones they no longer have. `tools/special-moves.json` adds moves that only in-game gifts, trades and Shadow Pokémon know, checked against [PKHeX’s scripted encounters](https://github.com/kwsch/PKHeX/tree/393742353e7f679f5be8838b30acfd362e05bf98/PKHeX.Core/Legality/Encounters/Data). The battle estimator still predicts unrecorded moves from level alone.

Run `node tools/learnsets.mjs` to regenerate the compact tables from [PokeAPI CSV data](https://github.com/PokeAPI/pokeapi/tree/b5b860c21d16c158c53cf5a26bc576fac17ea1e9/data/v2/csv). An optional directory argument reads previously downloaded CSVs. Identical move progressions share one entry across titles. Colosseum, XD, Let’s Go and Legends use standard generation approximations. Z-A uses Scarlet/Violet learnsets.
