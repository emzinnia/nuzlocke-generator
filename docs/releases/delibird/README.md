# Delibird 1.27.0 release review

Local candidate on `release/delibird`, based on Dondozo 1.26.0 at `8f3a5fdd`. The comparison covers the editor and sharing changes through `004473b2`.

## What changed

- **Data** keeps all six actions inside the panel. The buttons form two rows on desktop and three on narrow phones. Advanced Import Options remains available below them.
- **Share Run** creates a link to the active run. Recipients can preview the result, zoom in and choose **Save a Copy** to add it alongside their own runs. **Export Data** still downloads a JSON backup.
- **The editor** groups style settings, aligns the save, game, trainer and Pokémon fields, and gives moves, boxes and encounter controls room to wrap. Stats, keyboard shortcuts and support tools expand on demand. Leaving a field commits pending edits before sharing.
- **Release notes** use Delibird for 1.27 and retain Dondozo for 1.26. If the app updates before the new notes arrive, closing the older notes marks only that release as read.

## Editor measurements

The same six-Pokémon Crystal run was loaded in Chromium at a viewport height of 940 CSS pixels. Heights exclude the top bar. The expanded check opens Advanced Import Options, More, Stats, Hotkeys and the report form.

| Panel width | Default height, before → after | Expanded height, before → after | Data overflow, before → after |
| --- | --- | --- | --- |
| 480 px | 4,912 → 2,729 px (44% less) | 5,692 → 4,624 px (19% less) | 75 → 0 px |
| 390 px | 5,084 → 2,894 px (43% less) | 6,004 → 4,907 px (18% less) | 163 → 0 px |
| 320 px | 5,325 → 3,106 px (42% less) | 6,337 → 5,160 px (19% less) | 231 → 0 px |

## Sharing limits

A link carries a compressed snapshot in its URL fragment. Anyone who has it can read the shared data. A full link includes notes and hidden Pokémon. It excludes other saves, edit history, custom CSS and custom HTML. The preview uses built-in artwork. Edits made after sharing stay on each person's device.

Above 2,000 characters, the dialog warns that chat apps may truncate the URL and offers a shorter link for the visible team and trainer. That option omits boxes, extra Pokémon notes and raw save stats. Embedded images can exceed the size limit even with compression. A link generated on localhost only works on the same machine while that server is available.

## Verification

- Type checking, lint, the standard production build and a separate CDN-mode production build passed. Vitest passed 925 tests with six skipped. All 31 Chromium end-to-end tests passed.
- **Upgrade from 1.26.0** — After loading Dondozo's persisted Crystal run into Delibird, saving and reloading kept the active run ID and all six Pokémon. Chromium downloaded byte-for-byte identical images for all nine templates tested with that run. These were Default Dark, Default Light, Cards, Generations, Generations Classic, Hexagons, Compact, Compact with Icons and Blank.
- **JSON import** — Chromium, Firefox and WebKit each imported a backup exported from Dondozo, kept the recipient's original run and restored both saves after reload. No editor section overflowed at 1,366, 390 or 320 px viewport widths with More and Advanced Import Options open.
- **Sharing** — Each of the three browser engines opened links from both others. In all six directions, the read-only preview fit a 390 px viewport, displayed Cyndaquil, Pidgey and Poliwag, and restored all six Pokémon after Save a Copy and reload. The HeartGold fixture also verified that only the shorter option drops boxed Pokémon.
- **Release dialog** — Simulated release responses exercised the gap between app deployment and publication of the notes. Both mascots decoded from a separate local asset origin in the CDN-mode build.

Phone checks used emulated viewport sizes. The checks did not involve a public deployment, a production CDN change or delivery through a third-party chat service.
