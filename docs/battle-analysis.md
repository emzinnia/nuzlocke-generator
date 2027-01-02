# Battle estimates

Eggs keep their party slots. Battle analysis and Team types leave them out of matchups, available switches and box recommendations until they hatch. Swapping teammates in Team types keeps eggs in place.

The selected game determines the battle generation and version group. A generation override uses the corresponding generation’s first main-series pair for estimated moves. Missing moves come from level-up tables for the current species, without assuming TMs or earlier evolutions. Recorded moves take precedence.

Trainers use the moves, abilities and held items they have in the game, from `data/games/*/sets.json`. A held Mega Stone puts the Mega Evolution in the fight. For Gens II–IV except HeartGold and SoulSilver, `node tools/trainer-ivs.mjs <cache folder>` builds `data/games/*/ivs.json` from the [pret](https://github.com/pret) disassemblies. A few of Platinum's trainers have IVs the game rolls at random. Analysis uses 31 where trainer IVs are unknown and says when it does so. A missing nature counts as neutral.

## HeartGold and SoulSilver

Each game has 74 guided team variants, including starter choices and rematches. The [game's party routine](https://github.com/pret/pokeheartgold/blob/29190e5fb7238c424ea97075e711f58cde55c5d8/src/trainer_data.c#L271-L455) derives each Pokémon's nature from the trainer ID, class, species, level, difficulty and the current gender and ability settings. A forced ability can carry over to the next party member. Each IV is `floor(difficulty × 31 / 255)` and all EVs are zero. The first rival battle uses [Passerby Boy](https://github.com/pret/pokeheartgold/blob/29190e5fb7238c424ea97075e711f58cde55c5d8/files/fielddata/script/scr_seq/scr_seq_0850_T21.s#L551-L561).

In a live HeartGold battle against Will, all five opponents matched Analysis in party order, nature and all six stats. His first Xatu has a Relaxed nature and 30 IVs. At level 40 it has 80 Defense and 83 Speed. The game sent it out first, followed in the party list by Jynx, Exeggutor, Slowbro and the level 42 Xatu. The order of replacements during a fight can vary.

After rebuilding the trainer lists, run the following using [pret/pokeheartgold at 29190e5](https://github.com/pret/pokeheartgold/tree/29190e5fb7238c424ea97075e711f58cde55c5d8). This updates both games' party order, specified moves, abilities, IVs and natures. It retains the listed moves when the trainer file leaves moves to the game's level-up routine.

```sh
node tools/johto-trainers.mjs /path/to/pokeheartgold
npm run data:compile
node --test tests/johto-trainers.test.mjs
```

## Black and White

The 68 team variants in each game include all three starter choices, version differences and rematches. Each Pokémon has a pair `[IV, nature]` in the game's `ivs.json`. The IV applies to all six stats. Lenora's Herdier is Adamant with 6 IVs in each stat. Her Watchog is Modest with 12.

To regenerate the pairs, use a local checkout of [squiddonaut/pokeblack at 67d91a7](https://github.com/squiddonaut/pokeblack/tree/67d91a78b16caccbd4fbecdddf8a74c823d208a6). Normal builds use the checked-in pairs.

```sh
node tools/black-white-trainers.mjs /path/to/pokeblack
npm run data:compile
node --test tests/black-white-trainers.test.mjs
```

The [Black](https://github.com/squiddonaut/pokeblack/blob/67d91a78b16caccbd4fbecdddf8a74c823d208a6/black.us/files.sha1#L98-L99) and [White](https://github.com/squiddonaut/pokeblack/blob/67d91a78b16caccbd4fbecdddf8a74c823d208a6/white.us/files.sha1#L98-L99) manifests identify the same two archives. The importer verifies them and matches teams by species, level and, where needed, trainer class. A missing or ambiguous match stops generation.

The [party creation routine](https://github.com/squiddonaut/pokeblack/blob/67d91a78b16caccbd4fbecdddf8a74c823d208a6/asm/unk_0201FC1C.s#L13198-L13993) scales each difficulty byte to `floor(difficulty × 31 / 255)`. It seeds a new sequence with trainer ID, species number, level and difficulty, then advances it once per trainer class number. The upper 16 bits modulo 25 give the nature. The last step assigns Jolly to N's Reshiram and Timid to his Zekrom explicitly.

## Black 2 and White 2

Each game has 134 guided team variants covering 562 Pokémon slots, including starter choices, Multi Battles and rematches. Analysis uses the [trainer parties](https://github.com/fuddlesworth/pokebw2/tree/0d9be105b563c48dbff260a1e8d2e127f91ae35b/res/trainers/data) and [field scripts](https://github.com/fuddlesworth/pokebw2/tree/0d9be105b563c48dbff260a1e8d2e127f91ae35b/res/field/scripts) from [fuddlesworth/pokebw2 at 0d9be10](https://github.com/fuddlesworth/pokebw2/tree/0d9be105b563c48dbff260a1e8d2e127f91ae35b). To rebuild the checked-in tables, use that checkout. No ROM is needed.

```sh
node tools/black-white-2-trainers.mjs /path/to/pokebw2
npm run data:compile
node --test tests/black-white-trainers.test.mjs
```

[TrainerUtil_LoadParty and TrainerUtil_SetupPkm](https://github.com/fuddlesworth/pokebw2/blob/0d9be105b563c48dbff260a1e8d2e127f91ae35b/src/pml/pml_trainer_tool.c#L618-L805) use the same IV formula and [random sequence](https://github.com/fuddlesworth/pokebw2/blob/0d9be105b563c48dbff260a1e8d2e127f91ae35b/lib/nitro/include/nitro/math.h#L24-L39) as the first pair. In the sequels N's dragons follow the ordinary nature calculation. Each side of a trainer pair has its own trainer ID. The importer checks species and level for every slot, including repeated species, and writes the results in guide order. The Route 1 and Route 5 Memory Link variants refer to the starter from the linked Black or White run.

Challenge Mode can select a different team. The game [adds the area's level boost](https://github.com/fuddlesworth/pokebw2/blob/0d9be105b563c48dbff260a1e8d2e127f91ae35b/src/system/battle/battle_setup.c#L463-L493) after [creating the party](https://github.com/fuddlesworth/pokebw2/blob/0d9be105b563c48dbff260a1e8d2e127f91ae35b/src/field/event/event_battle.c#L284-L286). Changing the [level field](https://github.com/fuddlesworth/pokebw2/blob/0d9be105b563c48dbff260a1e8d2e127f91ae35b/src/pml/pml_pokemon_tool.c#L1876-L1904) leaves the calculated stats intact. Those entries in `ivs.json` store `[IV, nature, statLevel]`. The battle level still determines level-based damage. For example, [Cheren's Challenge Mode Patrat](https://github.com/fuddlesworth/pokebw2/blob/0d9be105b563c48dbff260a1e8d2e127f91ae35b/res/trainers/data/leader_cheren_2.json) has 30 IVs, a Bold nature and 34 HP at its original Lv. 11. It battles at Lv. 12.

## Trying conditions

Analysis is a calculator. [`src/battle/conditions.ts`](../src/battle/conditions.ts) describes everything a run doesn't record: the field, each side of it, and changes to one Pokémon. It's plain data, shared by the editor and the API, and is never saved to the run.

| Part | What it holds |
| --- | --- |
| Field | Weather, terrain, Gravity, Trick Room, critical hits and double battles |
| Side | Stealth Rock, Spikes, Reflect, Light Screen, Aurora Veil, Tailwind and Helping Hand |
| Pokémon | HP, status, stat stages, Tera, level, moves, hit counts, held item, ability, nature, stats, IVs and EVs |

In **Matchups**, copy any stats you know from your Pokémon's summary screen into **Value**. Use maximum HP and adjust the HP slider for damage already taken. Press Enter to move down the column. The ≈ symbol marks estimates. A number after an arrow includes battle effects.

Each value you enter overrides the estimate for that stat, even when you try a different nature. Clear it to go back to the recorded value or estimate. Editing an IV or EV also returns that row to the calculator. Changing nature, training or level sets aside stats saved on the run because those numbers belong to the old values. **Reset** clears all trials and restores the run's values.

Only what a generation has is offered. A damage range covers one use of a move. The chance to KO also counts hazards, items, status and weather between uses. Changes to the opponents and the field last until you pick another fight. Party changes last until you change the battle rules or open another Nuzlocke.

- Gen I uses the Red mechanics in src/red/battle.ts, including one Special stat. Yellow uses its own level-up moves.
- ROM hacks can bring [their own calculator](rom-hacks.md). It loads the first time a run needs it.
- Gens II–IX use [Smogon's damage calculator](https://github.com/smogon/damage-calc/tree/master/calc) with standard singles rules. Recorded stats override computed values. Missing stats use 9 Attack DV and 8 other DVs for Gen II, or 15 IVs from Gen III, with zero EVs unless supplied. Gen II uses one Special DV and training value. Enter IVs on the 0–31 scale. A recorded ability, held item or nature is used when supported. No ability is assumed.
- Magnitude counts as its usual 70 power. The preview doesn't simulate battle history, transformations, badge boosts, or custom ROM mechanics. Counterattacks, one-hit KO moves and Shadow moves are unrated.

To see if your Pokémon can survive a critical hit, select **Crit** beside the opponent’s move. You can also open **Field conditions** and pick moves under **Your crits** or **Their crits**. Each selection follows one Pokémon and move across matchups, including doubles. A multi-hit move previews all hits as critical. Toggle the move again to return to its normal damage range. The **Critical hits** switch under **Everyone** temporarily overrides individual choices, and **Reset** clears them.

These move previews stay in **Matchups**. **Turn by turn** has its own critical-hit choice for each action. **Find Optimal Strategy** still rolls for critical hits.

In **Matchups**, use the count below a move's type to choose how many times it hits. Rock Blast starts at three hits and lets you try two through five. The setting applies to that Pokémon and move against every target, including in doubles. **Reset** restores the usual counts. In **Turn by turn**, choose a different count beside the action to override it for that turn. The browser keeps turn overrides with the plan.

The calculator uses the move's range for that generation. [Skill Link](https://bulbapedia.bulbagarden.net/wiki/Skill_Link) and [Loaded Dice](https://bulbapedia.bulbagarden.net/wiki/Loaded_Dice) can narrow the choices. A fixed count such as Double Kick's two hits appears with the move's power. [Generation I repeats the same damage roll](https://bulbapedia.bulbagarden.net/wiki/Multiple_Hit_Moves) on each strike. From Gen III, [Triple Kick](https://bulbapedia.bulbagarden.net/wiki/Triple_Kick_%28move%29) uses 10, 20 and 30 power in order. The odds use the chosen count whenever the move lands.

Moves that always change stats, listed in [`src/battle/stages.ts`](../src/battle/stages.ts), can be used from the move list to apply their stages. Contrary, Simple, Clear Body, White Smoke and Full Metal Body count. A chance to change a stat isn't applied.

Double battles weaken screens and moves that hit both foes, by half in Gen III and a quarter after. The fights in [`src/battle/doubles.ts`](../src/battle/doubles.ts) start that way.

[`src/battle/turn.ts`](../src/battle/turn.ts) plays one turn with two out on each side. Each Pokémon uses the move and target it's given, or its strongest move against the first target. Priority goes first, then Speed. The chance to faint combines every pair of damage rolls. A Pokémon that's certain to faint before its move doesn't make it. A partner's Lightning Rod, Storm Drain, Friend Guard, Battery, Power Spot, Steely Spirit, Flower Gift, auras and Ruin abilities count.

A turn assumes every move lands, and leaves out hazards, damage at the end of the turn, Protect, Follow Me, Wide Guard and berries used up between hits. Use stat stages for Intimidate. A move aimed at a foe that has already fainted isn't turned on the other one, and spread moves keep their reduced damage.

## Find Optimal Strategy

In **Settings**, turn on **Show Find Optimal Strategy** and save. This adds a view in **Battle analysis** for this browser. The default is off. Opening the view does no simulations until you click **Run simulations**.

1. Check moves, HP, stats, held items and field conditions in **Matchups**. If moves are missing, Analysis can use estimated level-up moves. Correct those before trusting a plan.
2. Leave **Best lead** or **Best pair** selected to compare openings. You can also fix a lead. In doubles the search then chooses its partner. Story battles use the game's trainer AI when available. The fallback picks the strongest damaging attack. Check the label above the results.
3. Your **Bag** starts empty. Add the quantities you can use for this fight. Both partners draw from the same supply. Enabling **No bag items in battle** removes this choice and leaves held items in play. Custom rules written in notes are for you to interpret.
4. Run the search. Plans rank first by the fraction of trials that end in a win with **zero party deaths**, then by the fraction won with any survivors. A team that stalls through the last turn hasn't won. You can compare the chance of each Pokémon fainting and see the expected actions and HP for each turn.
5. If a move misses, Rock Blast hits twice instead of three times, a foe gets a critical hit or a trainer picks a different move, use **What changed?** on that turn and **Replan**. The planner fixes the previous turns including that change and tests new follow-ups. Everything else in those turns follows the displayed prediction. **Previous plan** returns to the earlier suggestion.
6. **Open in Turn by turn** keeps an editable plan in this browser. It preserves the earlier turns and the simulation limit. You can reroll from the first turn or stop trials at the last listed action. No party, bag, run history or save file is edited.

### How to read the odds

The [search](../src/battle/strategy.ts) compares possible leads, moves, targets, switches, replacement Pokémon and allowed item uses. It uses the normal fight simulator to expand promising plans. At each depth it retains up to eight plans, including several different openings. It stops expanding after the turn limit or two turns past the first predicted deathless win. If those plans do not predict a deathless win and at least three turns remain to search, it also tests direct attacks from up to six openings. This helps when repeated switches keep everyone alive but run out the clock. It screens up to sixteen candidate plans on a small sample and checks up to five finalists with fresh, repeatable rolls. The three highest ranked finalists are shown when available.

When a trainer brings two of the same Pokémon, the plan numbers them in team order. For example, **Emolga 1 · Volt Switch → Emolga 2** shows who made the attack and who came in. The HP beside that switch belongs to the incoming Pokémon. If that Pokémon faints on the same turn, **Next up** names its replacement. Slower plans include their follow-up attacks through the expected finish or the turn limit.

Every finalist gets the same simulation horizon. The defaults are 250 trials per finalist and 16 turns. If a miss or a low roll leaves the battle going after the listed actions, the trials use the player's strongest available attacks for the remaining turns. A double knockout of both teams counts as a loss. Unfinished battles count separately. The displayed HP follows the average preview, while the rates come from the trials. A 0% faint rate only means that no faint occurred in the sample.

This is a bounded search. It can miss better sequences, especially in doubles or fights involving long setup. All of the game's normal Analysis approximations apply. More trials reduce sampling noise for the finalists. They do not test every possible strategy.

## Turn by turn

[`src/battle/fight.ts`](../src/battle/fight.ts) plays a whole fight from a plan. The plan says what each Pokémon does in each turn. HP, status, stat stages, used items, weather, screens and hazards carry over. It starts from whatever is set under Matchups.

**Your rolls** sets the player’s luck for the whole fight. Choosing **Worst** gives the player low damage rolls and the opponent high ones. **Best** reverses those rolls. The default is **Average**. Luck also affects sleep duration and Speed ties.

Choose an outcome beside a move, then use **+** to add another. For example, choose **Highest roll** for Crunch, add **Critical hit**, then add **−1 Def to foe (20%)**. In Generations II and III, Crunch offers **−1 SpD** instead, as in [Crystal](https://github.com/pret/pokecrystal/blob/cd787f948bdf0d9b3ecf63912e98511fe5c96d66/data/moves/moves.asm#L258) and [Emerald](https://github.com/pret/pokeemerald/blob/d2e25d26edb99e4341377c8c42af1c41e452a635/src/data/battle_moves.h#L3149-L3161). The damage comes from the top of the critical range. If the target survives and the drop succeeds, the next turn starts with its lower Defense. Change the roll in the first menu or remove an extra choice with **×**. A miss or an inability to move replaces all hit outcomes. **Plan** follows the fight’s roll setting, while **Average roll** fixes that one attack to the average.

The odds play the same plan many times with random rolls, accuracy, critical hits, full paralysis, sleep and extra effects. Results set in the plan stay fixed. A Pokémon that wasn't meant to be there uses its strongest attack.

| Played out | Examples |
| --- | --- |
| Moves | Stat changes, status, healing, drain, recoil, weather, terrain, screens, hazards, Trick Room, Protect, Substitute, Leech Seed, confusion, Attract, Taunt, Encore, Disable, Torment, Yawn, Perish Song, Mean Look, Wrap, Bide, Rage, Thrash, Outrage, Rollout, Uproar, Fury Cutter, accuracy and evasion, Focus Energy, Safeguard, Mist, Counter, Mirror Coat, Focus Punch, Future Sight, Wish, Curse, Destiny Bond, Pain Split, Mirror Move, Copycat, Me First, Sleep Talk, Assist, Metronome, Mimic, Skill Swap, Foresight, Follow Me, Helping Hand, U-turn, Roar, two-turn moves, recharging |
| Abilities | Shadow Tag, Arena Trap, Magnet Pull, Static, Flame Body, Poison Point, Intimidate, weather and terrain setters, Download, absorbing a type, Speed Boost, Moxie, Regenerator, Natural Cure, Sturdy, Magic Guard, Poison Heal |
| Items | Leftovers, Life Orb, Choice items, Focus Sash, berries, White Herb, Rocky Helmet, Heavy-Duty Boots, and medicine from the bag |

### Move effects by generation

The outcome picker and the odds use the **battle generation**, including when you change it in a custom game. They start with the recent move data in `data/generated/move-effects.json` (rebuilt with `node tools/move-effects.mjs`). [Move effects](../src/battle/effects.ts), [marks](../src/battle/marks.ts) and [guaranteed stat changes](../src/battle/stages.ts) supply the differences. A saved plan can still show **Effect unavailable** after a change of rules. Remove that choice with **×** or reset the outcome to **Plan**.

| Move | Earlier games | What changed |
| --- | --- | --- |
| Acid | Gen I lowers Defense about 33.2% of the time. Gens II–III lower it 10% of the time | Gen IV switched the drop to Special Defense, still 10% |
| Crunch | Gens II–III lower Special Defense 20% of the time | Gen IV switched the drop to Defense, still 20% |
| Psychic | Gen I lowers Special (Spc), about 33.2%. The target deals less damage with special attacks and takes more from them | From Gen II it lowers Special Defense, 10% |
| Aurora Beam, Bubble, Bubble Beam, Constrict | About 33.2% in Gen I. Aurora Beam lowers Attack and the others lower Speed | 10% from Gen II |
| [Growth](https://bulbapedia.bulbagarden.net/wiki/Growth_%28move%29#Effect) | +1 Special in Gen I, then +1 Special Attack through Gen IV | From Gen V, +1 Attack and Special Attack, or +2 each in sun. Cloud Nine, Air Lock and a held [Utility Umbrella](https://bulbapedia.bulbagarden.net/wiki/Utility_Umbrella#Effect) suppress the sunlight bonus |
| Poison Sting, Sludge | 20% and 40% to poison in Gen I | Both 30% from Gen II |
| Thunder, Fire Blast | 10% to paralyze and 30% to burn in Gen I | 30% and 10% from Gen II |
| Bite, Rock Slide, Dizzy Punch | Bite could flinch at 10% in Gen I. The other two had no extra effect | From Gen II the first two flinch at 30% and Dizzy Punch confuses at 20% |
| Low Kick, Sky Attack | Through Gen II, Low Kick could flinch at 30% and Sky Attack could not | From Gen III, Low Kick no longer flinches and Sky Attack can flinch at 30% |
| Skull Bash | Charges without raising Defense in Gen I | Raises Defense one stage on the charging turn from Gen II |
| Waterfall, Volt Tackle | No flinch or paralysis through Gen III | From Gen IV, 20% to flinch and 10% to paralyze respectively |
| [Twineedle](https://bulbapedia.bulbagarden.net/wiki/Twineedle_%28move%29#Effect) | One 20% poison check through Gen III. It can poison Steel types only in Gen II | From Gen IV each strike checks separately, giving 36% across both hits |
| [Poison Fang](https://bulbapedia.bulbagarden.net/wiki/Poison_Fang_%28move%29#Effect) | 30% to badly poison through Gen V | 50% from Gen VI |
| [Chatter](https://bulbapedia.bulbagarden.net/wiki/Chatter_%28move%29#Effect) | For Chatot the planner assumes the strongest recording, giving 31% confusion in Gen IV and 10% in Gen V. Other users cannot confuse in those games | Confusion is automatic from Gen VI |
| [Diamond Storm](https://bulbapedia.bulbagarden.net/wiki/Diamond_Storm_%28move%29#Effect) | In Gen VI, a separate 50% chance of +1 Defense per target hit | From Gen VII, one 50% chance of +2 Defense for the whole move |

Rates are conditional on hitting. The planner uses nominal percentages for most effects. In Gen I the six damaging moves that lower a stat use [85 chances in 256](https://github.com/pret/pokered/blob/fb444ff0ae97dd6f020243b053e8ac42eb5878a5/engine/battle/effects.asm#L539-L567). In ordinary Gen I and [Gen II trainer battles](https://github.com/pret/pokecrystal/blob/cd787f948bdf0d9b3ecf63912e98511fe5c96d66/engine/battle/effect_commands.asm#L4351-L4383), opponents have a further 25% chance to fail that stat drop. A damaging move in Gen I cannot [paralyze a target that shares the move’s type](https://github.com/pret/pokered/blob/fb444ff0ae97dd6f020243b053e8ac42eb5878a5/engine/battle/effects.asm#L202-L218). Thunder Wave is a status move, so that restriction does not apply.

[Tri Attack](https://bulbapedia.bulbagarden.net/wiki/Tri_Attack_%28move%29#Effect) only deals damage in Gen I. From Gen II, pick one of paralysis, freeze or burn, optionally alongside a roll and a critical hit. Each has one third of the 20% chance. An immunity removes that choice without increasing the others. In [Gen II](https://github.com/pret/pokecrystal/blob/cd787f948bdf0d9b3ecf63912e98511fe5c96d66/engine/battle/effect_commands.asm#L4730-L4747), Tri Attack can burn a Fire type or freeze an Ice type. Against a frozen target it has a [one-in-three chance to thaw it](https://github.com/pret/pokecrystal/blob/cd787f948bdf0d9b3ecf63912e98511fe5c96d66/engine/battle/effect_commands.asm#L3930-L3950).

[Sunlight prevents a new freeze](https://bulbapedia.bulbagarden.net/wiki/Freeze_%28status_condition%29#Effect), including from Tri Attack. Cloud Nine, Air Lock and a Utility Umbrella on the target remove that protection. Fire Spin starts thawing its target in Gen III, Hidden Power Fire in Gen IV and [Scald](https://bulbapedia.bulbagarden.net/wiki/Scald_%28move%29#Effect) in Gen VI. Scald already thaws its user in Gen V. Steam Eruption, Scorching Sands and [Matcha Gotcha](https://bulbapedia.bulbagarden.net/wiki/Matcha_Gotcha_%28move%29#Effect) thaw both Pokémon.

[Secret Power](https://bulbapedia.bulbagarden.net/wiki/Secret_Power_%28move%29#Effect) assumes an indoor battle, like Nature Power. It has a 30% chance to paralyze, including on Electric Terrain. Grassy Terrain changes the effect to sleep, Misty Terrain to −1 Special Attack and Psychic Terrain to −1 Speed. The planner has no map tile or recording data. Some later moves, especially Gen IX moves missing from the source data, still lack extra effects.

Critical hits in the odds follow the handheld games. [Gen I Focus Energy](https://github.com/pret/pokered/blob/fb444ff0ae97dd6f020243b053e8ac42eb5878a5/engine/battle/core.asm#L4497-L4536) reduces the chance. [Gen II](https://github.com/pret/pokecrystal/blob/cd787f948bdf0d9b3ecf63912e98511fe5c96d66/engine/battle/effect_commands.asm#L1163-L1205) gives high-critical moves two stages and Focus Energy one. In later games those bonuses are one and two respectively. Sky Attack gains its bonus in Gen III. Razor Wind gets it in Gen II and from Gen IV, with a gap in [Gen III](https://github.com/pret/pokeemerald/blob/d2e25d26edb99e4341377c8c42af1c41e452a635/src/battle_script_commands.c#L1267-L1282).

The historical checks use the [Red](https://github.com/pret/pokered/blob/fb444ff0ae97dd6f020243b053e8ac42eb5878a5/data/moves/moves.asm), [Crystal](https://github.com/pret/pokecrystal/blob/cd787f948bdf0d9b3ecf63912e98511fe5c96d66/data/moves/moves.asm) and [Emerald](https://github.com/pret/pokeemerald/blob/d2e25d26edb99e4341377c8c42af1c41e452a635/src/data/battle_moves.h) move tables, the [PokéAPI change log](https://github.com/PokeAPI/pokeapi/blob/b5b860c21d16c158c53cf5a26bc576fac17ea1e9/data/v2/csv/move_changelog.csv) and [Pokémon Showdown’s generation overrides](https://github.com/smogon/pokemon-showdown/blob/3d04c821e98f0eb57591433cd517e0a25963319e/data/mods/gen6/moves.ts#L25-L39). [Regression tests](../tests/move-effects.test.mjs) exercise both sides of each change.

### Effects that last more than one turn

Confusion, full paralysis and being in love never cost a turn in the plan by themselves. Set that turn's result to say so, and the odds count them at their real rates. Attract works in a plan unless both genders are recorded and match, since trainers' genders mostly aren't. Lasting effects live in [`src/battle/marks.ts`](../src/battle/marks.ts).

Moves that go on by themselves follow each generation's rules, taken from the Red, Crystal and Emerald disassemblies. How long one lasts comes from the plan's luck, and the odds draw it.

| Move | Gen I | Gen II | Later |
| --- | --- | --- | --- |
| Wrap, Bind, Clamp, Fire Spin | Repeats its first hit for 2 to 5 turns, and its target can't move, only switch or use an item. A Ghost takes no damage but is held | Hurts at the end of each turn and stops a switch | The same |
| Thrash, Petal Dance, Outrage | 3 or 4 turns, then confusion | 2 or 3 turns, then confusion | 2 or 3 turns, then confusion. A miss ends it from Gen V |
| Bide | Sends back double what it took over 2 or 3 turns, even to a Ghost | The same, but not to a Ghost | Always 2 turns |
| Rage | Can't stop. Each hit raises Attack | Each hit adds to its damage while it's repeated | Each hit raises Attack while it's repeated |
| Rollout, Ice Ball, Fury Cutter | | Damage doubles with each hit | Power doubles with each hit |
| Uproar | | | 2 to 5 turns, or 3 from Gen V. Nobody sleeps |

Losing a turn ends any of these, except that in Gen I only paralysis and confusion do, and nothing ends Rage. Until Gen III, you can still switch or use an item partway through Bide, and through Wrap in Gen I.

Sleep Talk and Assist use their strongest attack in a plan unless it picks another, and Metronome does nothing until it picks one. The odds draw at random. Nature Power counts as being indoors: Swift in Gen III and Tri Attack after.

Left out: PP, Pursuit on a switch, Transform, Snatch, Disguise, Effect Spore, Quick Claw, badge boosts, and Mega Evolving, Terastallizing or Dynamaxing partway through. The turn says when a move isn't played out.

### How opponents choose

Opponents use their strongest attack unless the plan says otherwise. A plan can ask for the game's AI instead, in story fights from Gen I to IV. It's off by default because it gives away what a trainer is likely to do.

Gens III and IV score every move with a script. Each move starts at 100 points, the script adds and takes away, and the highest score wins. Flags on each trainer say which parts of the script it uses: every trainer in Diamond and Pearl only rules out moves that would do nothing, while a Gym Leader in Emerald also looks for knockouts and weighs up each move's effect. Before that, a trainer considers switching and then its bag. `node tools/trainer-ai.mjs <cache folder>` compiles the scripts, flags and items from the [pret](https://github.com/pret) disassemblies into `data/ai`, and [`src/battle/ai.ts`](../src/battle/ai.ts) plays them, bugs included. Each file loads the first time a plan needs it.

Gens I and II keep their rules in code, so [`src/battle/early-ai.ts`](../src/battle/early-ai.ts) writes them out one by one. `node tools/early-ai.mjs <cache folder>` gathers what those rules look up, along with each trainer's settings and items. In both generations the lowest score wins, and you switch or use an item before anything else happens.

- **Gen I** scores moves on three things: whether you already have a status, whether this is its second turn since the last one fell, and the first line of the type chart that fits. It picks once it has seen who you switched to. A trainer's item or switch comes when its turn does, so a slower one heals after your hit. Each Pokémon only gets so many.
- **Gen II** picks a move before it sees your switch, then considers switching or using an item instead, which happens before any attack. Its checks for a bad matchup use the type of its own move rather than yours, which is a bug in the games.

The rules were checked against the original assembly on random battles. In Gen II, a trainer always takes your moves to have full PP.

In Gens III and IV a trainer only knows what it has seen: moves used against it, and abilities and items that have shown themselves. Much of the script is random, so the planner asks 300 times and shows how often each choice came up. The plan goes with the likeliest. The odds draw a new one in every play.

Where the planner leaves something out, so does the trainer's view of it. It never counts itself as running out of PP. It remembers using moves such as Imprison and Lock-On, so it doesn't repeat them, but they still do nothing in the fight. In a double battle it won't aim an attack at its own partner. Green, Colosseum, XD and Gen V onwards aren't covered.

A plan can fork at any turn. Forks share the turns before them and have their own after, and a fork can fork again. [`src/battle/forks.ts`](../src/battle/forks.ts) turns each way through into a plan of its own, so the fight engine never sees them.

Plans are kept in the browser by [`src/battle/kept-plans.ts`](../src/battle/kept-plans.ts), not in the run.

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

## Checking Analysis with real saves

Run `node --test tests/save-analysis.test.mjs` for the nine existing Gen I–V saves in the repository. To check your own retail saves locally with Node 24, pass one or more `game=path` arguments directly to the script. Use the game IDs from [the game list](../src/games.ts).

```sh
node tests/save-analysis.test.mjs "heartgold=/path/to/league.sav" "white=/path/to/gym.sav"
```

Use in-game saves with at least one hatched party member. The script reads the supplied files into memory without starting a server or saving a run. Keep personal saves outside the repository. Failure messages can include file paths or details of the party.

Each case uses the next unearned badge fight if available, with the last listed fight as a fallback. It checks stats, move order, Team types, HP, Matchups, turn plans, seeded trials, branches, damage rolls and custom opponents. The script exercises doubles and trainer AI where supported. A battle that ends before a split must keep its winner on both branches.

The test previews every PC box as Dead to check that eggs stay out of loss suggestions. It never applies a loss. A party with a fainted member gets a review and skips the HP forecast.

For Gen IV and V, the test also replays the party and trainer records through the [melonDS reader](tracking.md#melonds). This compares saved data with the importer. Checking live battle HP, trainer choices or actual damage still takes gameplay in the emulator.

## Offline data

Strict mode uses `data/generated/compatibility.json`, which records every move a Pokémon can have in each game across all levels. Run `node tools/compatibility.mjs` to rebuild it from the same [PokeAPI CSV data](https://github.com/PokeAPI/pokeapi/tree/b5b860c21d16c158c53cf5a26bc576fac17ea1e9/data/v2/csv), with abilities by generation and held items by game. From Gen VIII, [PKHeX’s item lists](https://github.com/kwsch/PKHeX/tree/393742353e7f679f5be8838b30acfd362e05bf98/PKHeX.Core/Items) decide the held items, because those games still describe ones they no longer have. `tools/special-moves.json` adds moves that only in-game gifts, trades and Shadow Pokémon know, checked against [PKHeX’s scripted encounters](https://github.com/kwsch/PKHeX/tree/393742353e7f679f5be8838b30acfd362e05bf98/PKHeX.Core/Legality/Encounters/Data). The battle estimator still predicts unrecorded moves from level alone.

Run `node tools/learnsets.mjs` to regenerate the compact tables from [PokeAPI CSV data](https://github.com/PokeAPI/pokeapi/tree/b5b860c21d16c158c53cf5a26bc576fac17ea1e9/data/v2/csv). An optional directory argument reads previously downloaded CSVs. Identical move progressions share one entry across titles. Colosseum, XD, Let’s Go and Legends use standard generation approximations. Z-A uses Scarlet/Violet learnsets.
