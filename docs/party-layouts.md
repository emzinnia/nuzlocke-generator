# Custom save layouts

A [game definition](game-definitions.md) describes the world and the Pokédex. A layout tells the tracker where to read the party in one specific build. Keep them as separate files. Check the version on each before you start.

Use **Game → Connect game → Layout** in an existing run. This reader works with plain, fixed-size records and explicit numeric IDs. If the game has a [tested reader](game-saves.md), use **Save file** for its section checks, version-specific data and other features. A save state, compressed data, encrypted records, changing pointers or rotating save sections need a different reader.

## Try the example

1. Choose **Example**. It shows a made-up 72-byte sample with Mudkip at level 8, Lotad at level 6 and Wingull in the PC. This built-in sample cannot update your run.
2. Expand **Decoded bytes**. The first ID occupies two bytes at file offset `0x08`. The bytes `16 01` read as 278 in little-endian order. The level is at `0x0B`, three bytes into that record.
3. In **Pokémon fields**, change the level offset to 9. **Preview bytes** reports that the offset must fit in the eight-byte slot. Restore it to 3 or `0x03` to see the party again.
4. Use **Duplicate** for a working copy, or **Start blank** for another game. Set a clear game name and revision. **Download layout** saves a checked JSON file. **Open layout…** restores it. The layout contains the field locations and ID tables you supplied. It omits the sample, player, run and credentials. Keep the JSON before closing the editor or switching tabs.

## Read your own sample

Choose a backup of the in-game file or an export with a documented fixed layout. Check the party, record boundaries and numbers against the game before choosing **Review changes**. The bytes stay on this device and the reader never writes to the file. Only edits you accept sync with the run.

Review possible duplicate matches with **Match Pokémon**. The layout uses a stable numeric identity to keep track of teammates through level changes and swaps. Keep that connection while using **Choose next sample…**. A mismatched trainer ID or invalid read leaves the last good party in place. **Disconnect** clears the association. Check the first match again after a reload.

The layout reader holds changes for review even when automatic progress is on. With loss suggestions enabled, zero HP is an unchecked possibility. Check a death only if it counts in your run. An absent party member never establishes a death. For badge flags, check both the positions and the proposed wins against the game. Use **Undo** to reverse a reviewed update.

## File format

Download the example from the editor or generate it with the [layout reader API](api.md#custom-party-layouts). Decimal integers and strings like `"0x10"` are accepted. Every offset starts at zero. The exported JSON uses decimal numbers. The limit is 512 KiB. Unknown fields are rejected.

| Property | Meaning |
| --- | --- |
| `format`, `schema` | `"nuzlocke.layout"`, `1` |
| `name`, `version` | Game label up to 64 characters and build label up to 32. These are for you to check. |
| `source`, `platform` | `"file"` and one of `GB`, `GBC`, `GBA`, `DS`, `Other` |
| `bytes`, `order` | Exact file length up to 16 MiB and `le` or `be` |
| `count` | Field for the number of occupied party slots, from 1 to `limit` |
| `trainer`, `badges` | Optional trainer ID field and badge flags field. Bit 0 is the first badge. |
| `check` | Optional field with an extra `value`. Use a known constant to reject another build. This only checks that value. |
| `start`, `stride`, `limit` | First party record offset, bytes per slot (1–4,096) and number of reserved slots (1–6) |
| `boxes` | Optional `{start, slots}` for up to 1,024 PC records with the same field positions and stride. Species 0 is empty. Occupied slots enter the bench. |
| `fields` | Required `id`, `species`, `level`. Optional `owner`, `hp` and `maxHp` together, `item`, `move1` through `move4` |
| `species`, `items`, `moves` | Up to 4,096 entries per lookup. IDs 1–65,535 map to names of up to 32 characters. Supply item and move tables only with their fields. Zero skips an item or move. |

A field looks like `{"at": 2, "width": 2, "mask": "0x03FF"}`. The offset is relative to the file for header fields and to the current record for Pokémon fields. Each field reads 1, 2 or 4 unsigned bytes. A mask is optional. If present it must be contiguous, and the result is shifted down to bit zero. Two fields can share a byte when their masks use separate bits. The reader checks the full reserved party range and PC range before reading a slot.

Supply the game's own ID map. In the editor use one line per entry like `14 = Eevee | Reef`. In JSON this becomes `{"14": {"name": "Eevee", "form": "Reef"}}`. An ID can be unrelated to the displayed Pokédex number. Use a nonzero unique Pokémon ID that stays with the individual. Include the original owner if needed. The reader rejects duplicate identities, unknown IDs, invalid levels and impossible HP. It skips HP in PC records. It does not guess natures, stats, nicknames, encounter locations, party history or custom flags.
