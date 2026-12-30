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

Paired versions can save alike. A game's name in the file name settles it, and you can change **Game** yourself. English saves are what this has been tested with. ROM hacks, Japanese Red and Green, and games after White 2 aren't supported.

## What comes over

Check the trainer, play time, badges and party at the top of the preview. Select a PC box to see every Pokémon inside, with nicknames, species and levels. You can still inspect boxes set to **Leave out**. The count at the top follows your choices.

- Party and boxed Pokémon: species, nickname, level, moves, item, ball, ability, nature, gender, shininess, friendship, stats, IVs and EVs, as far as each generation stores them
- Where and at what level each was met, from Crystal on. Those mark areas as used in the timeline.
- Trainer name, ID, money and time played
- Badges, as the win that awards each one

A save doesn't know what fainted for good. Send the box you keep them in to **Dead**. For example, if Box 1 holds catches and Box 2 holds fallen Pokémon, leave Box 1 on **Boxed** and set Box 2 to **Dead**.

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
| New badges and catches in the timeline | Everything already logged |

Pokémon that aren't in the save are kept and listed. If one is in the party here, it moves to a box. Empty details are filled in from the save. Custom games can't be updated this way.

## How it works

`src/game-save.ts` reads the file with the original generator's parsers, kept in [`vendor/game-saves`](../vendor/game-saves/README.md), then uses the same conversion as [v1 saves](v1-saves.md). It corrects these from the save itself:

- Trainer ID, money, play time and each Pokémon's DVs in generations I and II
- Badges, origin games and which game it is in generation III
- Levels of boxed Pokémon in generations III and IV
