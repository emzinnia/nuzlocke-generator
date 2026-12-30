# Saves from the games

For ongoing progress, [connect the game](tracking.md) to watch a save file, compare a cartridge dump or follow a live party.

Open **Menu → Import save…**, or **New Nuzlocke → Upload a save…**, and choose a save from an emulator or a cartridge dump. `.sav`, `.dsv`, `.srm` and `.sa1` files work. Check the game, choose where each PC box goes, and select **Import**. It becomes a run of its own. The file is only read, in your browser.

| Games | How the game is found |
| --- | --- |
| Red, Blue, Yellow | The save's own check |
| Gold, Silver, Crystal | The save's own check |
| Ruby, Sapphire, Emerald, FireRed, LeafGreen | A code in the save, then the version most Pokémon were met in |
| Diamond, Pearl, Platinum, HeartGold, SoulSilver | The save's layout |
| Black, White, Black 2, White 2 | The save's layout and version |
| Odyssey 4.1.1 | Choose Odyssey Normal, Hard or Picnic for an English 128 KiB save |
| Radical Red 4.1 | Choose Radical Red Normal or Hardcore for an English 128 KiB save |
| Renegade Platinum 1.3.0 | Choose Complete or Classic under Game after the reader recognizes Platinum |

Paired versions can save alike. A game's name in the file name settles it, and you can change **Game** yourself. English saves are what this has been tested with. Japanese Red and Green and games after White 2 aren't supported. For ROM hacks, check **Save import** in the game list.

For a custom game with documented fixed-size records, see [party layouts](party-layouts.md). You can preview a sample and review changes in an existing run.

### Odyssey

Choose **Odyssey Normal**, **Odyssey Hard** or **Odyssey Picnic** for an English 4.1.1 save. The reader accepts the 128 KiB in-game file with an optional 16-byte clock trailer. The layout alone cannot establish your hack, version or mode. Check your trainer, level, abilities, party and boxes before importing. A file name never picks the mode for you.

The experimental reader checks all 14 sections in each copy. It reads up to six party members and 14 PC boxes, including records split between sections. It uses the game's species and move IDs, supports Galarian Farfetch’d and Battle Bond forms and derives box levels from experience. Plusle and Minun met at level 5 count as starter and partner in their imported order. Check the lead if you moved them. The partner leaves Fibernia available. **Set gender, stratum progress and boss victories manually.** Check location and method, especially if you caught a Pokémon on a different floor or received it in a trade.

If the latest copy is damaged, only a new run can use the earlier complete copy. Unknown species, including unsupported boss parts, stop import. A missing move or item adds a warning. Choose **Connect game** to review later saves in the selected mode. You decide whether a faint counts as a loss. The browser reads the file locally and never writes back. Tests cover all 420 PC positions in synthetic saves. A real patched save remains unverified.

### Radical Red

Choose **Radical Red Normal** or **Radical Red Hardcore** for English 4.1. Use the in-game save, exactly 128 KiB or with a 16-byte clock trailer. Check that the game name, moves, party, PC boxes and forms in the preview match your playthrough. A modified FireRed layout and a file name cannot prove the hack, version or mode. The file stays on your device when you use the browser importer.

The experimental reader covers the trainer name, ID and time, up to six party members, and 25 PC boxes. It uses Radical Red’s internal IDs for species, alternate forms, moves and items. It reads natures, standard and hidden abilities, friendship, IVs and EVs. Box levels come from each species’ growth curve. You can place or skip boxes separately. A supported met location and level can help fill a catch. Review the method. **Badges, Gym teams, custom flags and randomizer rules need manual entry.** A randomized ability can differ from the ordinary slot for that species.

The reader checks all 14 sections in each copy. It never joins part of an incomplete save with another copy. The records of boxes 20–22 are shared between the copies, with no independent integrity check. If there is a newer damaged save, the previous complete copy can open as a **new run only**, leaving out those shared boxes. Save again in the game to update an existing run. A file with no complete copy, an invalid party or an unknown species stops before import.

[Connect game](tracking.md) compares later saves for the selected mode. Check the review before applying any changes. A faint or a box mapped to Dead is a possible loss. You decide which Pokémon died. The reader never writes back to the game. It has been tested with synthetic records in every PC slot, including records crossing sector boundaries. A real patched save remains unverified. The separate [mGBA reader](tracking.md#radical-red-41) covers the party while the game is running.

### Renegade Platinum

Use the normal in-game save. An English 512 KiB Platinum save and an emulator file with a short footer are supported. The layout does not identify the patch. The reader defaults to Platinum even if the filename mentions a hack. Select **Renegade Platinum Complete** or **Renegade Platinum Classic** to apply the edition to your preview. Check your party and PC boxes before importing.

The reader recognizes the eleven replacement moves (including Scald in Brine’s slot), renamed items and the Galactic building. Pokémon caught in Platinum count as local. Other origins are preserved. The tracker uses the edition of the open run and checks for a Platinum layout on every read. A file with the same layout from the wrong edition cannot be distinguished. As with stock saves, a met level and place can match several encounter methods. Check time of day manually.

Coverage is partial. Tests use a Platinum container with existing Gen IV records and separate checks of the replacement tables. A real patched save has yet to be verified.

## Hidden stats

**Show hidden stats** is on by default. Select a Pokémon and open **Stats** to see its IVs, EVs and friendship where available. Red through Crystal use DVs and stat experience. Both Special stats share a DV and stat experience in Gold, Silver and Crystal.

Uncheck the box before importing to hide those numbers. The choice applies to all runs in this browser. You can change it in **Menu → Settings** or **Game → Connect game → Save file**. It also appears when importing a v1 or v2 backup that contains hidden stats. Canceling an import leaves your choice alone. If a save already matches the open run, use **Save preferences**.

Your usual battle stats stay visible. Hidden values stay out of the Stats tab, Bulk edit, Battle analysis, team images and the v1 text preview. The editor still uses them to match Pokémon and calculate battles. Backups, data exports and shared runs keep the numbers, so other players can choose for themselves.

## What comes over

Check the trainer, play time, badges and party at the top of the preview. Select a PC box to see every Pokémon inside, with nicknames, species and levels. You can still inspect boxes set to **Leave out**. The count at the top follows your choices.

- Party and boxed Pokémon: species, nickname, level, moves, item, ball, ability, nature, gender, shininess, friendship, stats, IVs and EVs, as far as each generation stores them
- Where and at what level each was met, from Crystal on. Those mark areas as used in the timeline.
- Trainer name, ID, money and time played
- Badges, as the win that awards each one

A save doesn't know what fainted for good. Send the box you keep them in to **Dead**. For example, if Box 1 holds catches and Box 2 holds fallen Pokémon, leave Box 1 on **Boxed** and set Box 2 to **Dead**.

### Gym teams on the timeline

Save inside the Gym after earning the badge. When you import that save or connect it with **Game tracking**, the timeline shows the party in save order beside that Gym Leader. For example, a save inside Icirrus Gym with the Freeze Badge records the party against Brycen. A save in Icirrus City outside the Gym leaves the team blank.

The preview names the leader. An update can fill an empty team on an existing win. Later saves, evolutions and trips to the PC leave recorded teams alone. The game can’t tell the importer whether you returned to a Gym later, so use a save from the battle for the most accurate result.

### Remembering PC boxes

After **Import** or **Update**, this browser remembers your choices by game, trainer name and trainer ID. A different file name works too. Each PC box keeps its destination by number, even if it’s empty for a while. New boxes start on **Boxed**.

Change any dropdown to replace a choice. For a one-time change, uncheck **Remember box choices** before you submit. Canceling leaves your choices alone. If the run already matches, **Save box choices** stores the new defaults without editing the run. To reset the boxes shown, choose **Put every box in → Boxed** and save.

## Updating a run

Open the run, then import a newer save from the same game. Choose **Changes to** the run, check the list, and select **Update**. It's already chosen when the trainer's name and ID match. The whole update is one step to undo.

On small screens, select **Review** to jump to **What changes**, then **Back** to return to the box choices. The list shows new Pokémon, evolutions, level changes and moves between the party and boxes. A single move replacement appears as **Brick Break → Retaliate**. When several moves change, the list separates learned and forgotten moves. Reordering moves or using a different spelling still updates the run without counting as a learned move.

Pokémon are matched within their evolution family by IVs, then nickname, then where and at what level they were met, then species and level, and last by being the only one of their family on both sides. Two with different IVs or different nicknames never match, unless the IVs agree.

| Follows the save | Stays as it is here |
| --- | --- |
| Species, level, moves, item, ability, friendship, stats and EVs | Nicknames, notes and every other detail you filled in |
| Who is in the party | Fallen Pokémon, wherever the save keeps them |
| Boxes you send to Dead, Champs or their own box | How boxed Pokémon are arranged otherwise |
| Money and time played | The trainer's other details |
| New badges, catches and a missing Gym team | Existing teams, battle notes and losses |

Pokémon that aren't in the save are kept and listed. If one is in the party here, it moves to a box. Empty details are filled in from the save. Custom games can't be updated this way.

## How it works

`src/game-save.ts` reads the file with the original generator's parsers, kept in [`vendor/game-saves`](../vendor/game-saves/README.md), then uses the same conversion as [v1 saves](v1-saves.md). It corrects these from the save itself:

- Trainer ID, money, play time, DVs and stat experience in generations I and II
- Badges, origin games and which game it is in generation III
- Levels of boxed Pokémon in generations III and IV

For a Gym team, the importer reads the player's map from the same save slot as the party. [The map table](../src/save-gyms.ts) associates each interior with a badge. The game’s guide supplies the leader, including version and starter differences.

The position fields follow the save layouts for [Generation I](https://bulbapedia.bulbagarden.net/wiki/Save_data_structure_in_Generation_I) and [Generation II](https://bulbapedia.bulbagarden.net/wiki/Save_data_structure_(Generation_II)), [the Generation III map groups](https://github.com/pret/pokeruby/blob/master/data/maps/map_groups.json), and the [Generation IV](https://github.com/kwsch/PKHeX/blob/master/PKHeX.Core/Saves/SAV4DP.cs) and [Generation V](https://github.com/kwsch/PKHeX/blob/master/PKHeX.Core/Saves/Substructures/Gen5/PlayerPosition5.cs) position records. Check the [Black 2 and White 2 zones](https://github.com/fuddlesworth/pokebw2/blob/0d9be105b563c48dbff260a1e8d2e127f91ae35b/generated/zones.txt) separately from Black and White. Icirrus Gym no longer awards a badge in the sequels.
