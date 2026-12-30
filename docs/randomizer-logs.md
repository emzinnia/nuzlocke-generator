# Read a randomizer log

Use a complete UTF-8 text log from [Universal Pokémon Randomizer ZX 4.6.1](https://github.com/Ajarmar/universal-pokemon-randomizer-zx/releases/tag/v4.6.1). The experimental reader supports English Ruby, Sapphire, Emerald, FireRed and LeafGreen. The log is optional. You can also [build a game](game-definitions.md) by hand or [read compatible GBA tables](rom-data.md).

## Start a run

1. In the game picker, choose **Open game file… → Read a randomizer log · Gen III → Choose log…**. Choose the `.log` or `.txt` created by the randomizer. Keep its version line and the final game summary. The file can be up to 4 MiB.
2. Check the detected game and counts. Select the changes to keep. You can leave out a section if your game uses unfamiliar names. **Trainer teams** lets you search by name or number. Add each battle you want. No team is selected by default. The preview will reveal spoilers.
3. Select **Preview randomizer game**. Open the import notes, route and Pokédex. Check the starter, a few encounters, an evolution and a trainer against the game.
4. Choose **Edit game** to give the file a useful name, ID and version. Put the areas and fights in play order. Set badges, level caps and doubles where needed. Choose **Preview game** when done.
5. **Download JSON** saves the game file for reuse. **Use game** returns to run setup. You can still cancel before creating a run. Keep a `.nuz` backup to preserve the definition and your progress together.

## What changes

| Section | Imported | Review |
| --- | --- | --- |
| Pokémon base stats and types | Types, six stats and ability choices | Missing ability slots are ignored. Held item odds are omitted. |
| Randomized evolutions | One or several targets per species | Set the requirements yourself. The reader skips separate method changes such as easier evolutions. |
| Pokémon movesets | Moves and learn levels | Egg moves, tutors, TM lists, power and effect changes are omitted. |
| Wild Pokémon | Areas, methods, species and exact levels available in the listed slots | Repeated tables of one method keep their set numbers. Floors can share an area. Fishing may group several rods. The set rate does not specify each species’ probability, so percentages stay blank. |
| Trainer teams | Your chosen teams, levels, held items, and listed abilities and moves | The number distinguishes rivals, rematches and different teams under a shared name. Fights start without caps. Check repeated trainers and optional battles. |
| Starters | The logged choices on a route, or the base choices if changes are absent | Check the initial level, which defaults to 5. A Pokédex by itself opens in manual mode. |

This produces a new, editable [game definition](game-definitions.md). The order of areas in a log can differ from play order. Added teams follow the areas in the order you selected them. A route needs encounters or a battle. A log with only starter changes needs a hand-built route. Ordinary Gen III mechanics still apply to estimates. Unknown Pokémon or moves in a selected section, invalid levels, impossible evolution loops and oversized definitions stop the preview. You can turn off the affected section and try again.

## Privacy and verification

The browser reads the text on your device. It does not send the log file to the server. Your approved game data, including selected trainer names, travels with a saved run or an exported game profile. The file name, random seed, settings string, original trainer names before renaming and ROM diagnostics are excluded. A game file can still reveal the randomization to anyone you share it with.

A log supplies game data. It cannot establish compatibility with a player save or a live emulator layout. For a documented custom format, see [Connect game → Layout](party-layouts.md). See the [API examples](api.md#randomizer-logs) for offline readers and game-file validation.

The reader was written for the Generator using the published [ZX log fields](https://github.com/Ajarmar/universal-pokemon-randomizer-zx/blob/v4.6.1/src/com/dabomstew/pkrandom/Randomizer.java), [trainer row format](https://github.com/Ajarmar/universal-pokemon-randomizer-zx/blob/v4.6.1/src/com/dabomstew/pkrandom/pokemon/TrainerPokemon.java), [game names](https://github.com/Ajarmar/universal-pokemon-randomizer-zx/blob/v4.6.1/src/com/dabomstew/pkrandom/config/gen3_offsets.ini) and [Gen III encounter methods](https://github.com/Ajarmar/universal-pokemon-randomizer-zx/blob/v4.6.1/src/com/dabomstew/pkrandom/romhandlers/Gen3RomHandler.java). Local checks used the [KaizoCore Emerald test fixture](https://github.com/blakeportable7-del/KaizoCore/blob/1c66bbb34c9f800b4fbc388ec51b77fc53edc86f/app/src/test/resources/logs/emerald.log) and generated records. The repository includes synthetic tests only. No ROM or patch is required.
