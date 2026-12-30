# Community game files

Use a **game file** to give a ROM hack its own guided route. You can build it locally and send it to a friend without including either player’s Nuzlocke.

1. In **New Nuzlocke**, choose **Open game file…**. While editing a run, open **Game**, choose the current game and then **Open game file…**.
2. Pick a `.game.json` file or **Try an example**. [Quartz Coast](../data/example.game.json) covers two starters, fishing, a trade and a double battle.
3. Check the base game, edition and version. Expand **Route** to see the order, wild Pokémon, team levels and badges. To change the file, open **Edit JSON** and then **Check and preview**.
4. Choose **Use game**. On a new run you can choose a starter or leave it open. On an existing run, switching games keeps the team and history. A completed step with the same name still counts. Use a new run for a fresh playthrough.
5. To share the game, choose **Game → Game file… → Download JSON**. This file contains the definition only. Export a `.nuz` file to include your playthrough.

The preview stays in this browser. Choosing the game stores the complete definition with the run. It travels to collaborators and works offline. No file path or server lookup is needed. Later edits only affect the selected run. Give a changed edition a new `version` before sharing it. Keep step names stable when updating a playthrough.

## File format

Use a UTF-8 JSON object, up to 1 MiB. Game files describe data. Omit images, URLs, scripts, saved games and ROMs. Unknown fields are rejected. Use plain text without leading or trailing spaces. Step and encounter names must be distinguishable in search, which ignores capitalization, accents and punctuation.

| Field | Meaning |
| --- | --- |
| `format`, `schema` | `"nuzlocke.game"` and `1` |
| `id` | A stable name up to 64 characters using lowercase ASCII letters, digits and single hyphens |
| `name`, `version` | Display title up to 48 characters and revision string up to 32 characters |
| `base` | A standard game key such as `emerald`. Supplies the mascot, color and battle generation |
| `by`, `region`, `mode`, `notes` | Optional author, region and mode up to 64 characters apiece and notes up to 480 characters |
| `starters` | 1–64 distinct `{species, level}` entries |
| `steps` | 1–768 encounters or trainer battles in play order. The editor adds the initial starter choice. Reserve the names Starter and Dead |
| `maps` | Optional list of up to twelve route diagrams |

Use English species names, including forms as in `Vulpix (Alolan)`. A species and its optional form together can use up to 32 characters. Use levels 1–100. A free edit can record a Pokémon the calculator doesn’t know. It may have no sprite, moves or damage estimate.

### Encounters

An area has one catch opportunity across all methods. Give each floor its own step if your rules count them separately. Set `optional: true` for a side trip. Choose from up to 512 encounter rows in one area.

```json
{
  "area": "Salt Marsh",
  "encounters": [
    { "method": "Grass", "species": "Lotad", "levels": [2, 3], "rate": 70 },
    { "method": "Grass", "species": "Wingull", "levels": [3, 4], "rate": 30 },
    { "method": "Trade", "species": "Spheal", "levels": [7], "give": ["Lotad"] }
  ]
}
```

Use a unique area name up to 80 characters. A method can use up to 60 characters. List each species once per method, with the exact levels in increasing order. Combine repeated slots into a single percentage. For each method, either give all percentages adding up to 100 or omit all of them. **Trade** can specify 1–8 alternatives under `give`. Omitting the request means any Pokémon. Gift, Trade, Egg and Fossil count as gifts in the area filter.

### Battles and caps

```json
{
  "trainer": "Marin",
  "area": "Salt Marsh",
  "badge": "Tide",
  "cap": 14,
  "double": true,
  "team": [
    { "species": "Staryu", "level": 12, "moves": ["Water Gun", "Recover"] },
    { "species": "Wingull", "level": 13, "item": "Oran Berry", "ability": "Keen Eye" }
  ]
}
```

Use a unique trainer name up to 60 characters. Add a location or rematch number to distinguish multiple fights. The optional `area` must refer to an encounter area. A win there does not consume its catch. The `team` lists one to six Pokémon, each with `species` and `level`. Optional fields are `moves` (one to four), `ability`, `item`, `nature`, `ivs` and `evs`. A spread is six integers in HP, Attack, Defense, Speed, Special Attack, Special Defense order. IVs are 0–31 and EVs 0–255. Estimates use the base generation’s mechanics. Unspecified moves may be estimated from that game.

Double battles require Gen III or later. The optional `badge` is a unique name up to 40 characters, such as `Tide` for Tide Badge. The editor uses a ribbon for unknown badge artwork. The cap is the highest team level by default. Set `cap` to an integer from 1 to 100 for a specific limit or `null` for no limit. A fight marked `optional: true` only appears as a cap milestone if it specifies a badge or cap.

### Maps

Each diagram has a `name`, integer `width` (4–48), integer `height` (4–40) and 1–100 `places`. List each area once across all maps. Coordinates start at (0, 0) at the top left. Use distinct points within the grid. A place can have `kind` of `town` or `spot` (default). Optional `trail: true` connects points in order.

```json
{
  "name": "Coast",
  "width": 14,
  "height": 8,
  "trail": true,
  "places": [
    { "area": "Salt Marsh", "x": 3, "y": 5 },
    { "area": "Quartz Pier", "x": 10, "y": 2, "kind": "town" }
  ]
}
```

## Compatibility

A game definition supplies the guide. It does not establish the layout of a cartridge save or live emulator memory. Strict mode, reading a game save and live tracking are unavailable for these files. Unverified moves and changes to the damage formula can give different results in game. Keep your own copies of published definitions.

The [API](api.md#community-game-files) accepts the same data. A portable save with a definition uses [NZLK schema 19](save-format.md). Earlier versions of the editor may ask you to update. The original generator’s `nuzlocke.json` can represent the custom game’s name and the tracker’s ordinary fields. Keep the game file and the `.nuz` archive to retain the custom route.

### Sharing a setup

Use **Menu → Game profiles → Open profile** to load a game file and add rules, party size or checkpoints. A profile from a run already using a game file includes that exact game file. Its base, name and generation stay locked together. Use **Start blank** for another game. A standalone game file contains the author's public notes. A profile adds your chosen setup. Both exclude your playthrough, private notes, portraits and captured Pokémon.
