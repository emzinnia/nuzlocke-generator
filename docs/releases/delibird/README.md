# Delibird 1.27.0 release review

Local candidate on `release/delibird`, based on Dondozo 1.26.0 at `8f3a5fdd`. The comparison covers the editor, sharing and type fixes through `303fc48a`.

## What changed

- **Data** keeps all six actions inside the panel. The buttons form two rows on desktop and three on narrow phones. Advanced Import Options remains available below them.
- **Share Run** creates a link to the active run. Recipients can preview the result, zoom in and choose **Save a Copy** to add it alongside their own runs. **Export Data** still downloads a JSON backup.
- **The editor** groups style settings, aligns the save, game, trainer and Pokémon fields, and gives moves, boxes and encounter controls room to wrap. Stats, keyboard shortcuts and support tools expand on demand. Leaving a field commits pending edits before sharing.
- **[Pokémon types and move colors](https://github.com/emzinnia/nuzlocke-generator/issues/1447)** follow the selected game. In Crystal, Snubbull is Normal and Marill is pure Water. In X, they are Fairy and Water/Fairy. On type-colored backgrounds, moves that match either end of the gradient get a thin inset outline. This keeps Mega Drain visible on Sunkern without changing the size of its move slots.
- **Release notes** use Delibird for 1.27 and retain Dondozo for 1.26. If the app updates before the new notes arrive, closing the older notes marks only that release as read.

## Editor measurements

The same six-Pokémon Crystal run was loaded in Chromium at a viewport height of 940 CSS pixels. Heights exclude the top bar. The expanded check opens Advanced Import Options, More, Stats, Hotkeys and the report form.

| Panel width | Default height, before → after | Expanded height, before → after | Data overflow, before → after |
| --- | --- | --- | --- |
| 480 px | 4,912 → 2,729 px (44% less) | 5,692 → 4,624 px (19% less) | 75 → 0 px |
| 390 px | 5,084 → 2,894 px (43% less) | 6,004 → 4,907 px (18% less) | 163 → 0 px |
| 320 px | 5,325 → 3,106 px (42% less) | 6,337 → 5,160 px (19% less) | 231 → 0 px |

## Game-specific types

Changing games updates the team and every box. The same rules apply when editing a species or form, evolving a Pokémon, using Mass Editor, loading an older run or opening a shared link. Move fields, Edit Moves and exported results use the selected generation for moves such as Charm and Bite.

The [historical type records](https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/pokemon_types_past.csv) cover 24 species and five appliance forms. Remakes use their own generation.

| Last generation with the earlier type | Pokémon | Earlier type | Later type |
| --- | --- | --- | --- |
| I | Magnemite, Magneton | Electric | Electric/Steel |
| IV | Heat, Wash, Frost, Fan and Mow Rotom | Electric/Ghost | Electric plus Fire, Water, Ice, Flying or Grass, respectively |
| V | Cleffa, Clefairy, Clefable, Togepi, Snubbull, Granbull | Normal | Fairy |
| V | Igglybuff, Jigglypuff, Wigglytuff, Azurill | Normal | Normal/Fairy |
| V | Togetic, Togekiss | Normal/Flying | Fairy/Flying |
| V | Marill, Azumarill | Water | Water/Fairy |
| V | Mr. Mime, Mime Jr., Ralts, Kirlia, Gardevoir | Psychic | Psychic/Fairy |
| V | Mawile | Steel | Steel/Fairy |
| V | Cottonee, Whimsicott | Grass | Grass/Fairy |

**Older saves and randomizers** — Delibird corrects missing types and recognized defaults from another generation. It preserves other custom pairs. An older save cannot tell us whether the user deliberately chose another generation’s exact defaults. Reapply that choice once in Delibird to keep it across game changes. Selecting the current game’s default pair restores automatic updates.

## Sharing limits

A link carries a compressed snapshot in its URL fragment. Anyone who has it can read the shared data. A full link includes notes and hidden Pokémon. It excludes other saves, edit history, custom CSS and custom HTML. The preview uses built-in artwork. Edits made after sharing stay on each person's device.

Above 2,000 characters, the dialog warns that chat apps may truncate the URL and offers a shorter link for the visible team and trainer. That option omits boxes, extra Pokémon notes and raw save stats. Embedded images can exceed the size limit even with compression. A link generated on localhost only works on the same machine while that server is available.

## Verification

- Type checking, lint, the standard production build and a separate CDN-mode production build passed. Vitest passed 982 tests with six skipped. All 31 Chromium end-to-end tests passed.
- **Upgrade from 1.26.0** — Saving and reloading Dondozo’s six-Pokémon Crystal run in Delibird kept the active run ID and all six Pokémon. Default Dark, Default Light, Cards, Generations, Generations Classic, Hexagons and Blank produced byte-for-byte identical PNGs. Compact and Compact with Icons use type backgrounds by default. Disabling only the new move outlines in the test browser restored byte-for-byte matches for those two templates.
- **Issue #1447** — A second run with five teammates, one boxed Pokémon and one fallen Pokémon produced 36 PNGs across both builds, Crystal and X, and all nine templates. Each pair kept its dimensions. In every template, 11 of 20 moves received outlines in Crystal and nine in X. No move text overflowed its slot.
- **Save data** — Checked 5,294 Pokémon across 15 Generation II–V save fixtures. A separate Dondozo JSON import into Delibird corrected the Crystal defaults and preserved a custom Fire/Dark Granbull through a switch to X and back, including after reload. The Mass Editor CSV retained its original columns.
- **Shared types** — Chromium, Firefox and WebKit each opened the seven-Pokémon Crystal link over an existing X run at 390 px. The preview showed Normal Charm and outlined Mega Drain. Save a Copy and reload preserved both saves and the corrected types across all seven Pokémon.
- **JSON import** — Chromium, Firefox and WebKit each imported a backup exported from Dondozo, kept the recipient's original run and restored both saves after reload. No editor section overflowed at 1,366, 390 or 320 px viewport widths with More and Advanced Import Options open.
- **Sharing** — Each of the three browser engines opened links from both others. In all six directions, the read-only preview fit a 390 px viewport, displayed Cyndaquil, Pidgey and Poliwag, and restored all six Pokémon after Save a Copy and reload. The HeartGold fixture also verified that only the shorter option drops boxed Pokémon.
- **Release dialog** — Simulated release responses exercised the gap between app deployment and publication of the notes. Both mascots decoded from a separate local asset origin in the CDN-mode build.

Phone checks used emulated viewport sizes. The checks did not involve a public deployment, a production CDN change or delivery through a third-party chat service.
