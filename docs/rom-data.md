# Read a local GBA file

**Experimental.** Use a game you have on this device. This reads tables from a patched or randomized `.gba` into a new [game definition](game-definitions.md). You can review, change or discard it before creating a run. For Radical Red, Odyssey or Renegade Platinum choose the [built-in edition](rom-hacks.md) instead. Those hacks need their own tables and rules.

1. Choose **Open game file… → Read a local GBA file → Choose GBA file…**. Pick the game itself. For player progress use the separate game save import.
2. Check the base layout, revision and warnings. **Local file details** shows the SHA-256 fingerprint and the file offsets of accepted tables. The fingerprint identifies those exact bytes. A matching header alone cannot identify a hack.
3. Click **Edit game**. Enter the hack name, a unique ID and its version. Compare a few changed species, moves and evolutions with your game. Fill in any custom types or forms. You can add starters, areas, encounters, maps and trainers.
4. **Preview game** and choose **Download JSON** to keep a separate copy. **Use game** applies the reviewed definition. Turn on Strict mode in **Game** to limit catches to the listed Pokémon.

The browser reads the file locally, even offline once the app has loaded. The file is never executed, uploaded or modified. Its name, path, offsets and fingerprint stay out of the run and the JSON. A run shares the reviewed definition with people who can see the run. Only share tables you have permission to share.

If you have the [randomizer log](randomizer-logs.md), you can also use the log to make a separate game file with wild encounters and selected trainer teams.

## Match a ROM or patch

Choose **Open game file… → Match a ROM or patch → Check a file…** to identify a build from its exact bytes. This also works with a patch by itself. A patch and the game made from it have different fingerprints. The browser checks up to 256 MiB locally. It never executes the file, applies the patch, uploads a fingerprint or searches for a ROM.

- A published SHA-256 match for English Radical Red 4.1 offers both **Normal** and **Hardcore**. Choose the mode you played. This fingerprint comes from the [PUSE Radical Red 4.1 data record](https://github.com/Zannael/PUSE/blob/bbfc652d5e50530ec86cad2d3896c0df37448bfe/frontend/src/core/radicalRed41Data.json). The GBA table reader also offers these choices when the exact build matches.
- For an unknown file, choose a listed game, an existing custom game or the game currently in the preview. Select **Remember on this device**. To match a new community definition, open its JSON first. You can check the file again after renaming it. Changing even a single byte requires a new match. A remembered game is your own choice and does not verify its compatibility.
- **Remembered files** lets you start a run with a saved choice or **Forget** it without reopening the file. The browser stores the fingerprint and a separate copy of that game choice, including its definition, in IndexedDB. No file name, path, player details, run ID or file bytes are stored with the match. Forgetting it leaves every run intact. Everyone using this browser profile on this site can access the choices.

For script examples see [build matching](api.md#game-build-matching).

## Layouts and limits

The table reader checks the English cartridge code, revision, fixed header byte and header sum of a 16–32 MiB file. It follows the file’s own table pointers for the core data. It refuses unknown pointers, layouts, characters, duplicate names, invalid stats and unsupported type or ability slots. Some hacks change just enough to pass these checks and still need corrections. Tests use synthetic non-playable buffers. Support for real patched files remains unverified.

| Base | Code | Revision | Level moves | Evolutions |
| --- | --- | --- | --- | --- |
| Emerald | BPEE | 0 | 0x32937C | 0x32531C |
| FireRed | BPRE | 0 | 0x25D7B4 | 0x259754 |
| FireRed | BPRE | 1 | 0x25D824 | 0x2597C4 |
| LeafGreen | BPGE | 0 | 0x25D794 | 0x259734 |
| LeafGreen | BPGE | 1 | 0x25D804 | 0x2597A4 |

- **Pokédex** reads 386 species in the original slots, each with six stats, one or two types and up to two abilities. It skips the unused letter slots. Display numbers for recognized species come from their names. A custom name can use a number you supply.
- **Moves** reads 354 slots for name, type, power, accuracy and PP. Physical and special follow the Gen III type split. The original typeless Curse uses the editor’s existing entry. Effects, custom mechanics, TMs, tutors, items and learnable move restrictions can differ from the game.
- **Level moves and evolutions** use the offsets above. A bad row drops its whole optional table and gives a warning. Omitted fields on a known species can inherit base data. If you know a relocated table, open **Optional table offsets** and enter a decimal or hex byte offset from the start of the file, aligned to four bytes. Use `off` to skip a table. Choose the file again. Invalid explicit offsets stop the preview. Evolution items appear as slot numbers.
- **Manual tracking** starts with no route and no starter. The reader omits images, music, text descriptions, scripts, trainers, maps and encounter locations. It does not parse patches, zip files, expanded data layouts, emulator states or player saves. For those layouts, start with a blank game or an existing community file.

For local scripting see [the ROM reader API](api.md#local-gba-reader).

## Layout references

The reader uses the table descriptions in the [Emerald header](https://github.com/pret/pokeemerald/blob/master/src/rom_header_gf.c) and [FireRed header](https://github.com/pret/pokefirered/blob/master/src/rom_header_gf.c), [record fields](https://github.com/pret/pokeemerald/blob/master/include/pokemon.h), [type and evolution IDs](https://github.com/pret/pokeemerald/blob/master/include/constants/pokemon.h), [character values](https://github.com/pret/pokeemerald/blob/master/charmap.txt), and the Universal Pokémon Randomizer ZX [header offsets](https://github.com/Ajarmar/universal-pokemon-randomizer-zx/blob/master/src/com/dabomstew/pkrandom/constants/Gen3Constants.java) and [edition offsets](https://github.com/Ajarmar/universal-pokemon-randomizer-zx/blob/master/src/com/dabomstew/pkrandom/config/gen3_offsets.ini). The reader and test buffers were written for this editor. No game images, ROMs or patches are included.
