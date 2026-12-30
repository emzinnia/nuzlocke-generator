# Community game files

Use a **game file** to give a ROM hack its own guided route. You can build it locally and send it to a friend without including either player’s Nuzlocke.

1. In **New Nuzlocke**, choose **Open game file…**. While editing a run, open **Game**, choose the current game and then **Open game file…**.
2. Choose **Build a game** or pick a `.game.json` file. **Example route** opens [Quartz Coast](../data/example.game.json), with two starters, fishing, a trade and a double battle. **Example Pokédex** opens [Prism Isles](../data/example.dex.game.json) with two new species, a new form and a type chart.
3. Check the base game, edition and version. Expand **Route** to see the order, wild Pokémon, team levels and badges. To change it, choose **Edit game**, or open **Edit JSON** and then **Check and preview**.
4. Choose **Use game**. On a new run you can choose a starter or leave it open. On an existing run, switching games keeps the team and history. A completed step with the same name still counts. Use a new run for a fresh playthrough.
5. To share the game, choose **Game → Game file… → Download JSON**. This file contains the definition only. Export a `.nuz` file to include your playthrough.

The preview stays in this browser. Choosing the game stores the complete definition with the run. It travels to collaborators and works offline. No file path or server lookup is needed. Later edits only affect the selected run. Give a changed edition a new `version` before sharing it. Keep step names stable when updating a playthrough.

For a hack that keeps the English Emerald, FireRed or LeafGreen tables, you can also [read a local GBA file](rom-data.md) to start with the species, abilities and moves in your game.

## Build a game

The editor works offline. A draft stays in this window. Download a copy after a successful preview to keep a work in progress. You can also open a published file or an example and change its version. **Cancel** takes you back to the last preview. If you have made edits, choose **Keep editing** or **Discard draft**.

1. Under **Game**, enter a name, version and base game. Check the suggested ID. Keep that ID between releases. Add starters with their starting levels. For manual tracking with a custom Pokédex, leave the starters and route empty.
2. Under **Route**, use **+ Area** and **+ Trainer** to build the walkthrough. Select a stop to edit it, move it up or down or remove it. Each encounter has a method, Pokémon and levels like `2–5` or `2, 4, 6`. The running percentage for each method should be 100% or blank. Choose Trade to show what the NPC requests.
3. Enter the trainer's badge, cap, party and battle format. A blank cap uses the strongest opponent's level. Choose **No cap** to remove that limit. To set a lead, move that Pokémon to the top of the team. Enter moves separated by commas. Open the details below the moves for IVs, EVs, nature, ability and item.
4. Under **Maps**, choose **+ Map** and name the region. Set the width and height. **+ Pin** places the next unmapped area. Choose a pin, then tap a square to move it or use X and Y below the map. A trail follows pin order. Renaming a route area also updates its pins and trainer locations.
5. To change game data, open **Pokédex**, **Moves** and **Types**. Use comma-separated names for types, abilities, moves and held items. Use **Replace inherited list** for level moves or evolutions when you want to supply the full list. Leave it checked with zero rows to remove the inherited entries.
6. Choose **Preview game**. The editor checks the full file so you can fix rates, invalid names or missing references before sharing. **Download JSON** saves just this game. **Use game** returns the selection to the tracker.

## File format

Use a UTF-8 JSON object, up to 1 MiB. Game files describe data. Omit images, URLs, scripts, saved games and ROMs. Unknown fields are rejected. Use plain text without leading or trailing spaces. Step and encounter names must be distinguishable in search, which ignores capitalization, accents and punctuation.

| Field | Meaning |
| --- | --- |
| `format`, `schema` | `"nuzlocke.game"` and `1` for a route or `2` for a Pokédex with an optional route |
| `id` | A stable name up to 64 characters using lowercase ASCII letters, digits and single hyphens |
| `name`, `version` | Display title up to 48 characters and revision string up to 32 characters |
| `base` | A standard game key such as `emerald`. Supplies the mascot, color and battle generation |
| `by`, `region`, `mode`, `notes` | Optional author, region and mode up to 64 characters apiece and notes up to 480 characters |
| `starters` | 1–64 distinct `{species, level}` entries |
| `steps` | 1–768 encounters or trainer battles in play order. The editor adds the initial starter choice. Reserve the names Starter and Dead |
| `maps` | Optional list of up to twelve route diagrams |
| `dex` | Required in schema 2. Use empty `starters` and `steps` lists together for manual tracking |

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

## Pokédex

Choose a Gen II or later base. Use schema 2 and add `dex` with a `mode` of `"extend"` to change selected rows or `"only"` for a closed roster. Open **Game → Strict mode** to limit the species list and check moves and abilities. Free editing keeps the extra species and data but also accepts other names. You can switch modes without clearing Pokémon. A route must reference Pokémon and forms in its effective roster.

A minimal file for an altered starter in manual tracking looks like this.

```json
{
  "format": "nuzlocke.game", "schema": 2, "id": "lake", "name": "Lake",
  "version": "1.0", "base": "platinum", "starters": [], "steps": [],
  "dex": {
    "mode": "extend",
    "species": [{ "name": "Piplup", "types": ["Water", "Ice"] }]
  }
}
```

[Prism Isles](../data/example.dex.game.json) shows a complete small roster with a guide. Each section below is optional except for `species` in a closed roster. Supply at least one section.

| Section | Entries and limits |
| --- | --- |
| `species` | Up to 2,400 Pokémon or forms. Use `name`, an optional separate `form` and optional local `number` (1–99,999). Include the base species for every form. The local number is for display and search. Artwork uses the species name. |
| `moves` | Up to 1,500 entries with `name`, `type`, `category` (Physical, Special or Status), `power` (0–999, zero for Status), `accuracy` (0–100, zero for always hits) and `pp` (1–64). |
| `types` | Up to 20 entries with `name` and a six-digit hex `color`, such as `#a065bd`. New types start neutral. |
| `matchups` | Up to 1,600 unique pairs with `attack`, `defense` and numeric `factor` (0, 0.5, 1 or 2). Each affects just one direction. Existing pairs inherit the generation chart. |
| `items` | Up to 2,000 extra held item names. |

### Pokémon rows

- Use the normal English spelling for known Pokémon. New species need `types` (one or two type names) and `baseStats` with `hp`, `atk`, `def`, `spa`, `spd` and `spe`, each 1–255. Supply both for backports whose original types or stats differ from your game. Types that are missing from the base chart need an entry in `dex.types`.
- `abilities` supplies up to eight choices where the game has abilities. `moves` lists up to 1,000 learnable moves. `levelMoves` holds up to 512 `{level, move}` rows in level order (0–100). They count in addition to `moves`. Level zero can offer a move on evolution. Catch suggestions take the last four distinct moves available at that level.
- `evolutions` has up to 32 `{species, method?}` entries. Give a short requirement such as “Level 16” or “Trade holding a Metal Coat”. The method is a hint. Evolution loops and references to missing species are rejected.
- Known species inherit omitted fields from the base game. A declared form inherits omitted overrides from its species. A supplied list replaces the matching list. Use empty lists to drop inherited entries. Specify every form in a closed roster and reference it in a route as `Eevee (Reef)`.
- The battle calculator uses the chosen generation’s mechanics. A custom name by itself cannot implement a new ability, item effect, secondary effect or damage formula. Use the type chart, stats and powers as estimates. Species with no known sprite can use the editor’s normal artwork options.

## Compatibility

Game files describe world and battle data. Choose a separate [custom layout](party-layouts.md) to review compatible fixed-size records from a save or a paired mGBA game. A definition by itself cannot identify a cartridge save or live emulator memory. Unverified moves and changes to the damage formula can give different results in game. Keep your own copies of published definitions.

The [API](api.md#community-game-files) accepts the same data. A portable save with a definition uses [NZLK schema 19 for routes or 20 for Pokédex files](save-format.md). Earlier versions of the editor may ask you to update. The original generator’s `nuzlocke.json` can represent the custom game’s name and the tracker’s ordinary fields. Keep the game file and the `.nuz` archive to retain the custom route.

### Sharing a setup

Use **Menu → Game profiles → Open profile** to load a game file and add rules, party size or checkpoints. A profile from a run already using a game file includes that exact game file. Its base, name and generation stay locked together. Use **Start blank** for another game. A standalone game file contains the author's public notes. A profile adds your chosen setup. Both exclude your playthrough, private notes, portraits and captured Pokémon.
