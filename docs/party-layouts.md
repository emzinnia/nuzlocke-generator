# Custom party layouts

A [game definition](game-definitions.md) describes the world and the Pokédex. A layout tells the tracker where to read the party in a file or in [mGBA](#follow-a-custom-gba-game) for one specific build. Keep them as separate files. Check the version on each before you start.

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

## Follow a custom GBA game

Use **Game → Connect game → Layout** on the same computer as mGBA. The **mGBA** tab has separate presets for the original English games. A hack can share its base game's four-letter code while moving every field. Check the hack's exact revision, its documented addresses and the first reading. A game file and a ROM fingerprint do not supply a memory layout.

1. Open the author's JSON or choose **mGBA example** to explore the synthetic `TEST` layout. Use **Duplicate** to edit a copy. The example is for testing and does not identify a published hack.
2. Choose **mGBA · EWRAM** or **mGBA · IWRAM** under **Data source**. Enter the four-character game code, the start address and the size of a single range of up to 4,096 bytes. Keep it as small as possible. Every header, party and PC offset starts at zero within that range. In the example, the first level is 11 bytes into the sample at address `0x0200010B`.
3. If you have a local dump of just those bytes, use **Choose sample…** to see the decoded fields before pairing. Use **Download layout** to save your profile. Sharing the JSON file shares your mapping and labels.
4. Choose **Set up mGBA**. Check the displayed game code, memory region, first and last address and byte count before continuing. Choose a local port, then **Download mGBA script**. Keep this Lua file and the console private. The pairing code is for this site and this local reader.
5. Load `nuzlocke-layout.lua` in mGBA under **Tools → Scripting → File → Load script**. Keep the game running. Choose **Connect mGBA**, allow local network access if prompted and check the first party. Accept only verified updates. Use **Pause**, **Resume** or **Disconnect** to control browser reads. To stop the listener, close the script or exit mGBA.
6. Disconnect in the Layout tab to return to the layout. Fix a field, duplicate the profile or save a new version. For a new code, address, size or port, close the old script and download a new one. After reloading the page, open the saved layout and enter the matching console code or pair again.

The [mGBA script](https://mgba.io/docs/scripting.html) checks the GBA game code and reads the approved range on the emulated bus. It has no writes, host memory reads or remote address selection. It listens on `127.0.0.1` for this page's origin and a private pairing code. The browser waits for two matching decoded observations. Bytes outside the mapped fields can change between observations. A new trainer ID requires a fresh connection. If the profile omits the trainer ID, verify the player manually.

**Last good party** means a reading failed or the connection was interrupted. Check the message and the game before accepting anything. An unmapped ID, wrong game, bad address or invalid party cannot update the run. Transient events can be missed. Custom layouts require manual review even if automatic updates or automatic deaths are on.

Tested with the [mGBA 0.10.5 core](https://github.com/mgba-emu/mgba/tree/0.10.5), Lua 5.4.8 and synthetic GBA records. The example uses one 72-byte EWRAM window. A 4,096-byte window was also tested. This verifies the reader and connection. Each hack needs an independently verified layout. See the [programmatic interface](api.md#custom-mgba-windows).

## File format

Download the example from the editor or generate it with the [layout reader API](api.md#custom-party-layouts). Decimal integers and strings like `"0x10"` are accepted. Every offset starts at zero. The exported JSON uses decimal numbers. The limit is 512 KiB. Unknown fields are rejected.

| Property | Meaning |
| --- | --- |
| `format`, `schema` | `"nuzlocke.layout"`, `1` |
| `name`, `version` | Game label up to 64 characters and build label up to 32. These are for you to check. |
| `source`, `platform` | `"file"` and one of `GB`, `GBC`, `GBA`, `DS`, `Other`. For live reads use `"ewram"` or `"iwram"` with `GBA`. |
| `code`, `address` | Required for live layouts only. Use four capital letters or digits and an absolute start address. The entire window must fit inside the selected [GBA memory region](https://gbadev.net/gbadoc/memory.html). EWRAM is `0x02000000`–`0x0203FFFF` and IWRAM is `0x03000000`–`0x03007FFF`. |
| `bytes`, `order` | Exact file length up to 16 MiB or memory window size up to 4,096 bytes. Choose `le` or `be`. |
| `count` | Field for the number of occupied party slots, from 1 to `limit` |
| `trainer`, `badges` | Optional trainer ID field and badge flags field. Bit 0 is the first badge. |
| `check` | Optional field with an extra `value`. Use a known constant to reject another build. This only checks that value. |
| `start`, `stride`, `limit` | First party record offset, bytes per slot (1–4,096) and number of reserved slots (1–6) |
| `boxes` | Optional `{start, slots}` for up to 1,024 PC records with the same field positions and stride. Species 0 is empty. Occupied slots enter the bench. |
| `fields` | Required `id`, `species`, `level`. Optional `owner`, `hp` and `maxHp` together, `item`, `move1` through `move4` |
| `species`, `items`, `moves` | Up to 4,096 entries per lookup. IDs 1–65,535 map to names of up to 32 characters. Supply item and move tables only with their fields. Zero skips an item or move. |

A field looks like `{"at": 2, "width": 2, "mask": "0x03FF"}`. The offset is relative to the file or window for header fields and to the current record for Pokémon fields. Each field reads 1, 2 or 4 unsigned bytes. A mask is optional. If present it must be contiguous, and the result is shifted down to bit zero. Two fields can share a byte when their masks use separate bits. The reader checks the full reserved party range and PC range before reading a slot.

Supply the game's own ID map. In the editor use one line per entry like `14 = Eevee | Reef`. In JSON this becomes `{"14": {"name": "Eevee", "form": "Reef"}}`. An ID can be unrelated to the displayed Pokédex number. Use a nonzero unique Pokémon ID that stays with the individual. Include the original owner if needed. The reader rejects duplicate identities, unknown IDs, invalid levels and impossible HP. It skips HP in PC records. It does not guess natures, stats, nicknames, encounter locations, party history or custom flags.
