# Saves from the original generator

In the original generator, select **Export Data** and download `nuzlocke.json`. Here, open **New Nuzlocke** and drop it in, or use **Upload a save…** there or **Menu → Import save…**. You'll see every run in the file and what changes in each. Pick the ones you want. Each becomes a run of its own, and nothing you already have is touched.

`src/v1-save.ts` does the conversion. The file is only read, in your browser.

| From v1 | Here |
| --- | --- |
| Game and custom name | The same game, or a custom game based on it. **None** and unknown games become a custom game with every Pokémon. |
| Team, Boxed, Dead, Champs and other boxes | Party and boxes in the same order, with backgrounds. Parties above six expand to fit up to 30. The preview lists any additional teammates who move to the first box. A status without a box gets one. |
| Pokémon | Level, nickname, form, gender, ability, nature, item, ball, moves, met details, notes, flags, stats, IVs and EVs. Types are recorded only where you changed them. |
| Links | The partner's name, in **Linked to** |
| Causes of death | The log, in the order they died |
| Met locations | The timeline, for catches in this game with a met level. An area counts once, as in the guide. |
| Badges and checkpoints | The win that awards each badge. Your own checkpoints, and badges from other games, go in **Trainer → Checkpoints**. Small PNG and WebP pictures come with them. |
| Rules | v1's three standard rules turn on the built-in ones. Others become custom rules. |
| Trainer | Name, ID, title, notes, money, times and portrait |
| Run statistics | **Trainer → Your stats** |

These have no place here yet, and the import lists them when a run has any: uploaded images, templates and CSS. Custom images on the web keep their address in **Custom fields**.

You can also copy the text there and use **Menu → Paste a v1 save…** here.

## Going back

**Menu → Export for v1…** writes the open run as `nuzlocke.json`, to download or copy. In the original generator, select **Import Data**. It opens as a new run. `src/v1-write.ts` does the conversion, and the dialog lists what stays behind in your run:

- The log. Met places, causes of death, their order and the badges you earned go along.
- Unchecked rules, and the image style apart from its background and accent colors.
- Links to a partner in another run.
- ROM hacks become a custom game based on theirs.

## Damaged files

Backups hold each run separately, so one damaged run is skipped and named while the rest import. Within a run, a missing or malformed part falls back to its default and is listed. Text that is too long is shortened, reused IDs get new ones, and blank entries are left out. A file cut off partway isn't readable JSON, so nothing imports.
