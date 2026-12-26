# Delibird 1.27.0 release review

Local candidate on `release/delibird`, based on Dondozo 1.26.0 at `8f3a5fdd`. The editor comparison uses the first Delibird layout at `6eb52358` as an additional reference.

## What changed

- **Data** keeps all six actions inside the panel. The buttons form two rows on desktop and three on narrow phones. Advanced Import Options remains available below them.
- **Share Run** creates one link for your trainer, team, every box and any custom CSS or team HTML. Recipients can preview the result, zoom in and choose **Save a Copy** to add it alongside their own runs. **Export Data** still downloads a JSON backup.
- **The editor** keeps the right-hand carets, centered team sprites and compact Trainer and Style rows. The save title stays visible, the green Add Box button sits below the last box, and long game names have room on small screens. Stats, keyboard shortcuts and support tools expand on demand. Leaving a field commits pending edits before sharing.
- **[Pokémon types and move colors](https://github.com/emzinnia/nuzlocke-generator/issues/1447)** follow the selected game. In Crystal, Snubbull is Normal and Marill is pure Water. In X, they are Fairy and Water/Fairy. On type-colored backgrounds, moves that match either end of the gradient get a thin inset outline. This keeps Mega Drain visible on Sunkern without changing the size of its move slots.
- **Locations** use the correct spelling of [Sevault Canyon](https://github.com/emzinnia/nuzlocke-generator/issues/1355). FireRed and LeafGreen checklists still recognize catches and exclusions saved as “Seavault Canyon”. [Battle Frontier](https://github.com/emzinnia/nuzlocke-generator/issues/1446) appears in Met Location suggestions across games. Only Emerald includes it on the checklist for the [level 40 Sudowoodo encounter](https://www.serebii.net/pokearth/hoenn/3rd/battlefrontier.shtml).
- **Generation III save imports** read the game of origin for each Pokémon, including trades, so encounters count toward the right game's checklist. Existing JSON runs keep their saved game labels.
- **Release notes** use Delibird for 1.27 and retain Dondozo for 1.26. If the app updates before the new notes arrive, closing the older notes marks only that release as read. Pixel-art snow falls behind the 1.27 notes and clears when the dialog closes. It stays off for people who prefer reduced motion.

## Editor measurements

The same six-Pokémon Crystal run was loaded in Chromium in dark mode at a viewport height of 940 CSS pixels. Heights exclude the top bar. The expanded check opens Advanced Import Options, More, Stats, Hotkeys and the report form.

| Panel width | View | Dondozo | First pass | Revised Delibird |
| --- | --- | ---: | ---: | ---: |
| 480 px | Default | 4,912 px | 2,729 px | 3,021 px |
| 480 px | Expanded | 5,692 px | 4,624 px | 4,898 px |
| 390 px | Default | 5,076 px | 2,894 px | 3,163 px |
| 390 px | Expanded | 5,990 px | 4,907 px | 5,215 px |
| 320 px | Default | 5,325 px | 3,106 px | 3,355 px |
| 320 px | Expanded | 6,337 px | 5,160 px | 5,444 px |

The revised panel is 37–39% shorter than Dondozo with the default sections open. Dondozo's Data controls extended past the panel by 75, 163 and 231 px at the three widths above. Both Delibird layouts kept all six controls inside the panel.

## Game-specific types

Changing games updates the team and every box. The same rules apply when editing a species or form, evolving a Pokémon, using Mass Editor, loading an older run or opening a shared link. Move fields, Edit Moves and exported results use the selected generation for moves such as Charm and Bite. Both [AncientPower and Ancient Power](https://github.com/emzinnia/nuzlocke-generator/issues/1432) use the Rock color and keep the spelling in your save.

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

A link carries a compressed snapshot of the active run in its URL fragment. Anyone with the link can save every Pokémon, including hidden ones, along with notes, imported stats and custom boxes. Other saves and edit history stay on your device. The preview uses built-in artwork. Later edits stay on each person's device.

**Custom layouts** travel with the run. Anyone with the link can read the original CSS and team HTML and edit their copy under **Style**. In both the preview and the saved copy, styles apply only to the result. Team cards support text, built-in images, formatted fields and sections such as `{{#moves}}{{.}}{{/moves}}`. The renderer filters scripts, forms, event handlers and external resources. Invalid or excessively complex templates fall back to standard cards while the source stays editable.

Above 2,000 characters, the dialog shows the link length and warns that some chat apps may cut it short. Send the entire URL through a service that accepts long messages. Share Run stops if the snapshot exceeds 2 MiB before compression or 524,288 encoded characters afterward. It keeps every box and the complete layout intact. Shortening the CSS or HTML or replacing embedded images with image URLs can help. A localhost link works only on the same machine while that server is running.

## Verification

- Type checking, lint and the production build passed. Vitest passed 1,004 tests, including checks that opening or copying an older slot preserves later saves. Six tests were skipped. All 41 Chromium end-to-end tests passed.
- **Move and location fixes** — Both spellings of Ancient Power matched Rock Slide in the editor and exported PNG. A FireRed JSON test run with the old spelling “Seavault Canyon” showed one checked row for Sevault Canyon. Across 1,128 Pokémon in four Generation III save files, only game-of-origin fields and three Emerald Battle Frontier locations changed. Chromium showed Sudowoodo at Battle Frontier and Skarmory at Sevault Canyon after import.
- **Editor revision** — At 410 viewport widths in Chromium, the expanded editor and its sections fit horizontally. Firefox, WebKit and Chromium displayed the full game name and background setting at 320 px. The two Delibird builds kept the same active save and all six Pokémon after reload and produced byte-for-byte identical PNGs for all nine templates.
- **Upgrade from 1.26.0** — Saving and reloading Dondozo’s six-Pokémon Crystal run in Delibird kept the active run ID and all six Pokémon. Default Dark, Default Light, Cards, Generations, Generations Classic, Hexagons and Blank produced byte-for-byte identical PNGs. Compact and Compact with Icons use type backgrounds by default. Disabling only the new move outlines in the test browser restored byte-for-byte matches for those two templates.
- **Issue #1447** — A second run with five teammates, one boxed Pokémon and one fallen Pokémon produced 36 PNGs across both builds, Crystal and X, and all nine templates. Each pair kept its dimensions. In every template, 11 of 20 moves received outlines in Crystal and nine in X. No move text overflowed its slot.
- **Save data** — Checked 5,294 Pokémon across 15 Generation II–V save fixtures. A separate Dondozo JSON import into Delibird corrected the Crystal defaults and preserved a custom Fire/Dark Granbull through a switch to X and back, including after reload. The Mass Editor CSV retained its original columns.
- **Shared types** — Chromium, Firefox and WebKit each opened the seven-Pokémon Crystal link over an existing X run at 390 px. The preview showed Normal Charm and outlined Mega Drain. Save a Copy and reload preserved both saves and the corrected types across all seven Pokémon.
- **JSON import** — Chromium, Firefox and WebKit each imported a backup exported from Dondozo, kept the recipient's original run and restored both saves after reload. No editor section overflowed at 1,366, 390 or 320 px viewport widths with More and Advanced Import Options open.
- **Sharing** — Each of the three browser engines opened links from both others. In all six directions, the read-only preview fit a 390 px viewport, displayed Cyndaquil, Pidgey and Poliwag, and restored all six Pokémon after Save a Copy and reload. In Chromium, a single HeartGold link restored all 47 Pokémon (6 on the team, 30 boxed and 11 fallen). Every box and all 47 Pokémon records, including imported stats, matched the original after reload.
- **Custom layouts** — Chromium, Firefox and WebKit opened the same 2,395-character Crystal link at 390 px. All three restored the custom cards, boxed and fallen Pokémon and preserved the exact CSS and HTML after saving, reloading and sharing again. Chromium also exported the styled result as a PNG. A 2 MiB stylesheet triggered a size warning and left the original code intact.
- **Release dialog** — Simulated release responses exercised the gap between app deployment and publication of the notes. Both mascots decoded from a separate local asset origin in the CDN-mode build.

Phone checks used emulated viewport sizes. The checks did not involve a public deployment, a production CDN change or delivery through a third-party chat service.
