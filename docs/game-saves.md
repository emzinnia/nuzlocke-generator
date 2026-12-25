# Saves from the games

Open **Menu → Import save…** and choose a save from an emulator or a cartridge dump. `.sav`, `.dsv`, `.srm` and `.sa1` files work. Check the game, choose where each PC box goes, and select **Import**. It becomes a run of its own. The file is only read, in your browser.

| Games | How the game is found |
| --- | --- |
| Red, Blue, Yellow | The save's own check |
| Gold, Silver, Crystal | The save's own check |
| Ruby, Sapphire, Emerald, FireRed, LeafGreen | A code in the save, then the version most Pokémon were met in |
| Diamond, Pearl, Platinum, HeartGold, SoulSilver | The save's layout |
| Black, White, Black 2, White 2 | The save's layout and version |

Paired versions can save alike. A game's name in the file name settles it, and you can change **Game** yourself. English saves are what this has been tested with. ROM hacks, Japanese Red and Green, and games after White 2 aren't supported.

## What comes over

- Party and boxed Pokémon: species, nickname, level, moves, item, ball, ability, nature, gender, shininess, friendship, stats, IVs and EVs, as far as each generation stores them
- Where and at what level each was met, from Crystal on. Those mark areas as used in the timeline.
- Trainer name, ID, money and time played
- Badges, as the win that awards each one

A save doesn't know what fainted for good. Send the box you keep them in to **Dead**.

## How it works

`src/game-save.ts` reads the file with the original generator's parsers, kept in [`vendor/game-saves`](../vendor/game-saves/README.md), then uses the same conversion as [v1 saves](v1-saves.md). It corrects these from the save itself:

- Trainer ID, money and play time in generations I and II
- Badges, origin games and which game it is in generation III
- Levels of boxed Pokémon in generations III and IV
