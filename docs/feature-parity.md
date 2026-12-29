# Feature parity

**19 December 2026** · [Live generator](https://www.nuzlocke-generator.com/) **1.26.0 Dondozo** · v2 **2.0.0-beta.31** at `3ad50eb4`

**28 December 2026** · B02 checked on **2.0.0-beta.141**. B09 and Q04 checked on **2.0.0-beta.142**. Totals reflect the individual rows below, which were reviewed at different revisions.

**88 of 136 capabilities are complete (65%).** Another 40 have partial support and 8 are missing. This counts user workflows equally. Use this percentage for feature coverage only. Effort and release readiness depend on the gaps that affect each user.

**Can a current user switch today?** Someone starting a new run can choose any of the 41 named games, apply a ruleset, record catches and export a party image. Someone bringing a production save can import it, and take a run back. The image can add the trainer, badges, boxes, the fallen, a record and rules. Production’s templates and uploaded images still need 1.26.0.

## Where to start

| Suggested order | Workflows | Acceptance check |
| --- | --- | --- |
| 1. Bring existing runs across | D02–D04, T05–T09, P18–P20, I01–I04 | Import a Dondozo export into a nonempty library. Reopen it and compare member identities, order, links, custom boxes, art, trainer, badges, rules, locations, stats and style. Report unsupported fields before writing. |
| 2. Publish the whole run | R03–R14, Y01–Y11, N01–N07 | Compare the live preview and PNG of the same fixture, including custom boxes and a long Dead list. Verify full height, readable labels, hidden members, images and CSS. |
| 3. Manage a large roster | P02–P03, B07–B10, Q01–Q06 | Find, copy, edit, reorder and remove members in a 300-catch run. Verify undo, reload, CSV order and a second connected editor. |
| 4. Restore established tracking workflows | D05–D14, L01–L06, A01–A05 | Test a native save per generation, repeat the merge, check badges and encounter usage, then preview, cancel and confirm a team swap. |

These priorities are recommendations. A missing feature may warrant an explicit product decision, especially irreversible deletion on a shared server.

## Coverage

**Full** means the user can accomplish the stated task in the v2 editor. **Partial** means a related workflow exists with a specific limitation. **Missing** means no usable equivalent was found. Only Full counts toward the percentage. Editing, format compatibility and rendered output are separate tasks. An API, free-text field or CSS workaround alone cannot earn Full for a dedicated editor workflow.

| Area | Full | Partial | Missing | Total |
| --- | ---: | ---: | ---: | ---: |
| [S · Saves and recovery](#saves-and-recovery) | 4 | 3 | 2 | 9 |
| [D · Exchange and migration](#exchange-and-migration) | 12 | 2 | 0 | 14 |
| [G · Game and rules](#game-and-rules) | 6 | 1 | 1 | 8 |
| [T · Trainer and checkpoints](#trainer-and-checkpoints) | 6 | 3 | 0 | 9 |
| [B · Party and boxes](#party-and-boxes) | 9 | 1 | 0 | 10 |
| [P · Pokémon details](#pokémon-details) | 14 | 6 | 0 | 20 |
| [L · Encounter checklist](#encounter-checklist) | 5 | 1 | 0 | 6 |
| [Q · Roster search and bulk editing](#roster-search-and-bulk-editing) | 6 | 0 | 0 | 6 |
| [A · Type matchups and team planning](#type-matchups-and-team-planning) | 4 | 1 | 0 | 5 |
| [I · Images and uploads](#images-and-uploads) | 0 | 3 | 2 | 5 |
| [R · Result content and layout](#result-content-and-layout) | 7 | 7 | 1 | 15 |
| [Y · Templates and style controls](#templates-and-style-controls) | 2 | 8 | 1 | 11 |
| [N · Run statistics](#run-statistics) | 5 | 2 | 0 | 7 |
| [E · Editor, export and help](#editor-export-and-help) | 8 | 2 | 1 | 11 |
| **All areas** | 88 | 40 | 8 | 136 |

[Deployed flags](#what-production-actually-enables) · [v2 additions](#v2-additions-outside-the-score) · [Update instructions](#keeping-the-comparison-current)

## What production actually enables

I checked the version button, editor, result toolbar, expanded Pokémon fields, Red checklist and badges, checkpoint editor, rulesets, advanced import settings, Mass Editor and Type Matchups in a fresh Chromium profile. The [live site](https://www.nuzlocke-generator.com/) loaded `index-DyUjghTM.js` and [utils-TIS5Vzhp.js](https://www.nuzlocke-generator.com/assets/utils-TIS5Vzhp.js). The latter contains the complete flag object. Asset filenames can rotate.

The source comparison uses [Dondozo at 8f3a5fdd](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/docs/releases/dondozo/README.md) as the matching release reference. The site showed the version, with no verified deployment SHA. The [flag reader](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/utils/feature.ts) treats missing values as off. Only three of its thirteen keys resolved to true. The table records deployed values and the effects found in the UI or source.

| Key | Build variable | Live | Effect on this inventory |
| --- | --- | --- | --- |
| `themeEditing` | `VITE_THEME_EDITING` | Off | Exclude the theme drawer and CSS guide button. Templates and the CSS text area are live (Y01, Y11). |
| `temTemMode` | `VITE_TEM_TEM_SUPPORT` | Off | Exclude the Temtem switch. |
| `multipleNuzlockes` | `VITE_MULTIPLE_NUZLOCKES` | Off | No direct reader found. The Saves panel is live (S01–S04). |
| `fileUploads` | `VITE_FILE_UPLOADS` | Off | No direct reader found. JSON and game save inputs remain available (D02, D05). |
| `newHotkeys` | `VITE_NEW_HOTKEYS` | **On** | Adds Shift+I for the image library. Key rebinding is separate (I01, E07–E08). |
| `resultv2` | `VITE_RESULT_V2` | Off | Exclude the old app's alternate renderer and custom team HTML. This switch belongs to 1.x. |
| `hallOfFame` | `VITE_HALL_OF_FAME` | Off | Exclude public submission. Champs storage and rendering are live (B01, R09). |
| `locks` | `VITE_LOCKS` | Off | No direct reader or production control found. |
| `gen2saves` | `VITE_GEN2_SAVES` | Off | No direct reader found. Gold/Silver and Crystal are selectable (D07). |
| `imageUploads` | `VITE_IMAGE_UPLOADS` | **On** | Pokémon image selection and checkpoint upload controls (I01–I03, T08). |
| `emmaMode` | `VITE_EMMA_MODE` | Off | Exclude personal result variants, including the back-sprite montage. |
| `tcgImages` | `VITE_TCG_IMAGES` | **On** | No direct reader found. The team art selector includes TCG (Y07). |
| `rulesetSubmission` | `VITE_RULESET_SUBMISSION` | Off | Exclude community submission. Preset selection is live (G05). |

[Advanced Import Options](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Editors/DataEditor/AdvancedImportOptions.tsx#L52-L69) has three additional build checks. All three groups were visible. This verifies the effective settings, including cases where an unset variable enables a group by default.

| Build variable | Source condition | Observed choices |
| --- | --- | --- |
| `VITE_GEN3_SAVES` | Exactly `true` | RS, FRLG, Emerald |
| `VITE_GEN4_SAVES` | Anything except `false` | DP, Platinum, HGSS |
| `VITE_GEN5_SAVES` | Anything except `false` | BW, B2W2 |

The same picker always includes Auto, RBY, Red, Blue, Yellow, GS and Crystal. The parser debug switch, asset base and CORS URLs, local debug panel, telemetry, hosting and unmounted components are outside the user workflow count.

## Workflow inventory

The production links below point to the reviewed revision. v2 links follow this branch. The inventory combines live control checks with source inspection and the [v2 browser suite](../tests/team.browser.mjs). At `3ad50eb4`, type checking and the build passed, along with 73 unit tests and 89 browser tests. These suites cover v2 behavior and do not certify cross-version equivalence. The [Dondozo release review](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/docs/releases/dondozo/README.md) supplies additional fixture evidence for native saves, migrations and image downloads. This audit did not submit reports, clear production data, rerun every legacy parser, compare every sprite or test physical phones.

### Saves and recovery

Production · [NuzlockeSave.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Editors/SavesEditor/NuzlockeSave.tsx), [DataEditor.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Editors/DataEditor/DataEditor.tsx), [HistoryPanel.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Editors/Editor/HistoryPanel.tsx)

v2 · [manager.ts](../src/manager.ts), [edit-history.ts](../src/edit-history.ts), [sync.ts](../src/sync.ts)

| ID | Production workflow | Status | v2 behavior and remaining work |
| --- | --- | --- | --- |
| S01 | Create and switch between multiple runs | Full | The library keeps an active run per tab and shows a party preview. |
| S02 | Distinguish the current save, copies, game and storage size | Partial | Cards show game, title, current status and party size. No persistent Copy tag or byte count. |
| S03 | Duplicate the active run and its roster independently | Full | Copy creates another run with its own edits. Local style portability is covered in D03. |
| S04 | Permanently delete a saved run | Partial | Trash removes it from the library and allows recovery. No permanent removal control. |
| S05 | Save automatically, force a save and resume after reload | Full | Save commits the focused field. The offline queue survives reload. |
| S06 | Keep saves in the current browser without a shared server | Partial | Offline edits work after setup. The local server owns the shared library and every connected profile can see it. |
| S07 | Clear all local data with confirmation | Missing | No equivalent reset for the library and browser state. A shared server needs separate scopes for these actions. |
| S08 | Undo and redo editor changes | Full | Header arrows and keyboard commands cover run and style edits. Each tab retains up to 100 edits per run until reload. |
| S09 | Browse past and future states and jump to one | Missing | The gameplay timeline records events. It cannot select a historical editor state. |

### Exchange and migration

Production · [DataEditor.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Editors/DataEditor/DataEditor.tsx), [prepareImportedState.ts](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Editors/DataEditor/prepareImportedState.ts), [AdvancedImportOptions.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Editors/DataEditor/AdvancedImportOptions.tsx), [mergeImportedPokemon.ts](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Editors/DataEditor/mergeImportedPokemon.ts)

v2 · [save-format.md](../docs/save-format.md), [save.ts](../src/save.ts), [manager.ts](../src/manager.ts)

| ID | Production workflow | Status | v2 behavior and remaining work |
| --- | --- | --- | --- |
| D01 | Export one run and import it as an independent copy | Full | Portable `.nuz` files support a new title and leave the existing library intact. Format compatibility is tracked separately. |
| D02 | Open production JSON from a file or pasted text | Full | **Import save…** and **New Nuzlocke** read `nuzlocke.json` with every run in it, and **Paste a v1 save…** takes its text. See [v1 saves](v1-saves.md). |
| D03 | Preview and download a compatible JSON save with style settings | Partial | **Export for v1…** shows, copies and downloads one run. Only the background and accent colors go along from the style. |
| D04 | Send a self-contained editable run to another user | Partial | A `.nuz` snapshot works between v2 installations. It omits styling. A local run link shares future edits and requires the same server. |
| D05 | Detect native saves and choose a parser manually | Full | **Import save…** finds the game, and **Game** overrides it. |
| D06 | Import Gen I game saves | Full | Red, Blue and Yellow. Green counts as unsupported, as in v1. |
| D07 | Import Gen II game saves | Full | Gold, Silver and Crystal. |
| D08 | Import Gen III game saves | Full | Ruby, Sapphire, Emerald, FireRed and LeafGreen. |
| D09 | Import Gen IV game saves | Full | Diamond, Pearl, Platinum, HeartGold and SoulSilver. |
| D10 | Import Gen V game saves | Full | Black, White, Black 2 and White 2. |
| D11 | Merge a new save dump by identity or replace the roster | Full | **Changes to** the open run matches Pokémon, keeps manual edits and undoes in one step. Importing as a new run replaces nothing. See [game saves](game-saves.md#updating-a-run). |
| D12 | Assign party and PC boxes to statuses before import | Full | A menu for each PC box, or one for all: Boxed, Dead, Champs, its own box or left out. |
| D13 | Restore game, trainer, badges and extra Pokémon data from a game save | Full | Badges are logged as the wins that award them. See [game saves](game-saves.md). |
| D14 | Paste a Showdown team, pick Gen I–IX, preview and import | Full | Paste, preview and add, using the run's own generation. A full party spills into the first box. The party also copies back out as Showdown text. |

### Game and rules

Production · [GameEditor.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Editors/GameEditor/GameEditor.tsx), [RulesEditor.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Editors/RulesEditor/RulesEditor.tsx), [nuzlockeRulesets.ts](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/utils/data/nuzlockeRulesets.ts)

v2 · [games.ts](../src/games.ts), [game-panel.ts](../src/game-panel.ts), [rulesets.ts](../src/rulesets.ts), [nuzlockeRulesets.json](../data/nuzlocke/rulesets.json)

| ID | Production workflow | Status | v2 behavior and remaining work |
| --- | --- | --- | --- |
| G01 | Select a named version and change it mid-run | Full | All 41 named choices are represented, including Green, the Orre games and Legends Z-A. |
| G02 | Track a game with no base version | Missing | Production offers None. Every v2 run requires a base game. |
| G03 | Use a custom game name | Full | Choose a base, custom title and roster generation for a ROM hack. |
| G04 | Apply a version's visual defaults when switching games | Partial | The game selector and theme variable reflect the version color. The result background remains a separate style choice. |
| G05 | Preview and apply a packaged ruleset | Full | All 13 names match. Shared clauses use toggles and Classic enables duplicate skipping by default. |
| G06 | Add, edit and remove custom rules | Full | Each line is a separate editable checklist entry. |
| G07 | Rewrite or delete any individual preset rule | Full | Reword any standard or package clause in place. Uncheck one to leave it out of the run and its image. |
| G08 | Reset the entire rules list to defaults | Full | **Reset all rules** returns to Classic Nuzlocke and clears custom entries and wording. |

### Trainer and checkpoints

Production · [TrainerInfoEditor.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Editors/TrainerEditor/TrainerInfoEditor.tsx), [BadgeInput.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Editors/TrainerEditor/BadgeInput.tsx), [CheckpointsEditor.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Editors/TrainerEditor/CheckpointsEditor.tsx), [listOfTrainers.ts](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/utils/data/listOfTrainers.ts)

v2 · [trainer.ts](../src/trainer.ts), [trainer-panel.ts](../src/trainer-panel.ts), [journey.ts](../src/journey.ts)

| ID | Production workflow | Status | v2 behavior and remaining work |
| --- | --- | --- | --- |
| T01 | Enter trainer name, ID, title and notes | Full | Trainer preserves leading zeros and multiline notes. |
| T02 | Record play time and money | Full | Both live under Game alongside total time and Exp. Share. |
| T03 | Use an external trainer portrait | Full | URL entry and preview are available. Shared or imported external images require a load action. |
| T04 | Use built-in trainer portraits | Partial | Ten of eleven production keywords are available. Sun is missing. |
| T05 | Track the game's badges or other checkpoints | Full | Every built-in game awards its badges or Z-Crystals from guided fights. Custom games can start from their base region’s set. |
| T06 | Check and uncheck individual trainer milestones independently | Full | **Trainer → Checkpoints** checks or unchecks any badge without touching the log. |
| T07 | Create, rename and remove custom checkpoints | Full | Add, rename, reorder and remove checkpoints of your own. |
| T08 | Select checkpoint art from the badge library, URL or device | Partial | Choose from the badge, ribbon and Z-Crystal art, or upload an image. Web addresses are left out on purpose. |
| T09 | Award checkpoints to a particular Pokémon | Partial | A Pokémon’s Badges and Milestones suggest the run’s checkpoints, but store text. |

### Party and boxes

Production · [TypeMatchupDialog.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Editors/PokemonEditor/TypeMatchupDialog.tsx), [Box.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Pokemon/Box/Box.tsx), [BoxForm.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Pokemon/Box/BoxForm.tsx), [CurrentPokemonEdit.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Editors/PokemonEditor/CurrentPokemonEdit.tsx)

v2 · [locations.ts](../src/locations.ts), [box.ts](../src/box.ts), [roster-drag.ts](../src/roster-drag.ts), [pokemon.ts](../src/utils/pokemon.ts)

| ID | Production workflow | Status | v2 behavior and remaining work |
| --- | --- | --- | --- |
| B01 | Organize Team, Boxed, Dead and Champs | Full | One Party and named boxes support all four roles. Create Champs as needed. Export behavior is scored separately. |
| B02 | Allow team sizes beyond the usual six | Full | [Choose 1–30 slots](../README.md#roster) beside Party. Review overflow, choose a box and undo the whole move. [Browser checks](../tests/team-party-size.mjs) cover sync, offline reload and images. |
| B03 | Add named storage with an inherited role | Full | Create an empty box or create one while moving a Pokémon. Up to 250 boxes. |
| B04 | Choose a box wallpaper | Full | Ten built-in backgrounds and custom image URLs are available. |
| B05 | Collapse and expand individual roster groups | Full | Disclosure controls work on Party and named boxes. |
| B06 | Move Pokémon between party and storage by dragging or editing status | Full | Drag onto a group or choose Location. Empty boxes accept drops. |
| B07 | Reorder Pokémon or set an explicit position | Full | Drag between neighbors or press Alt with an arrow key. The party keeps the slots it fills. |
| B08 | Reorder whole boxes | Partial | Edit box has Move up and Move down. No drag handle, and the first box stays first. |
| B09 | Clear a box in one action | Full | **Edit box → Clear box…** lists the Pokémon in any box, including the first. One undo restores their order, catches and losses. [Shared tests](../tests/team-bulk.mjs) cover changes during confirmation and offline. |
| B10 | Delete a custom box after confirmation | Full | Edit box deletes after a confirmation. Its Pokémon move to the first box. |

### Pokémon details

Production · [Pokemon.ts](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/models/Pokemon.ts), [CurrentPokemonEdit.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Editors/PokemonEditor/CurrentPokemonEdit.tsx), [MoveEditor.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Editors/MoveEditor/MoveEditor.tsx), [TypesEditor.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Editors/MoveEditor/TypesEditor.tsx)

v2 · [add-pokemon.ts](../src/add-pokemon.ts), [profile.ts](../src/profile.ts), [pokemon-details.ts](../src/pokemon-details.ts), [evolutions.ts](../src/evolutions.ts), [move-input.ts](../src/move-input.ts), [appearance.ts](../src/appearance.ts)

| ID | Production workflow | Status | v2 behavior and remaining work |
| --- | --- | --- | --- |
| P01 | Add a catch and choose or change its species | Full | Catalog search, Dex number lookup, duplicate species and custom species work. The Dex number follows the species. |
| P02 | Copy an individual Pokémon | Full | Copy keeps every detail except the Soul Link. |
| P03 | Delete an arbitrary Pokémon | Full | Delete asks once, removes the Pokémon's log entries, and undoes exactly. |
| P04 | Set a nickname, gender and level, including one-step changes | Full | Supports male, female, neutral and unset, with levels 1–255. |
| P05 | Set form, primary and secondary types and Tera type | Full | Catalog defaults can be overridden. Forms and custom values are accepted. |
| P06 | Evolve directly or select a branch | Full | A sole evolution applies immediately. Multiple results open a chooser. |
| P07 | Evolve according to regional form | Full | A form entered on a Pokémon decides its evolutions. Without one, every branch is offered. |
| P08 | Record met location, met level and game of origin | Full | Editable encounter fields with location suggestions and origin stored separately from the current game. |
| P09 | Record nature and ability | Full | Suggested values and free text work for custom games. |
| P10 | Record a characteristic | Partial | Custom fields can retain the text. Production has no field for it either. |
| P11 | Record held item, capture ball and Wonder Trade counterpart | Full | Item, Ball and Traded for are editable. Artwork is tracked separately. |
| P12 | Edit the four move slots and use move suggestions | Full | Reorderable tags retain the first four slots and support extra moves. Names and types follow the selected generation. |
| P13 | Search the move catalog and add, retype or remove custom moves | Full | **Game → Types and moves** adds, retypes and removes moves for a run. They join the move suggestions and color the chips. |
| P14 | Define custom types with colors and reuse them | Full | **Game → Types and moves** adds types with colors, or recolors the game’s. They color the editor and join the type suggestions. The image names types without coloring them. |
| P15 | Mark shiny, egg, alpha, gift, MVP and hidden | Full | All six flags are stored. Hidden members stay in the roster and are omitted from the portrait. |
| P16 | Mark a static encounter separately | Partial | Static is available as a method. It cannot coexist as a separate flag with another method. |
| P17 | Record a cause of death and preserve death order | Partial | Fight deaths and Dead boxes support causes. Production also permits direct entry on other statuses and orders deaths for display. |
| P18 | Link a partner for Soul Link and similar runs | Partial | The picker stores a name. It cannot distinguish identical names reliably or follow a rename by member ID. |
| P19 | Keep notes and independent extra notes | Partial | Notes and Custom fields are available. Extra notes have no separate identity for import and export. |
| P20 | Inspect save-derived Pokémon metadata | Partial | Stats, IVs and EVs are editable. There is no read-only native save payload. |

### Encounter checklist

Production · [PokemonLocationChecklist.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Editors/PokemonEditor/PokemonLocationChecklist.tsx), [listOfLocations.ts](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/utils/data/listOfLocations.ts)

v2 · [guide.ts](../src/red/guide.ts), [journey.ts](../src/journey.ts), [pokemon-suggestions.ts](../src/pokemon-suggestions.ts)

| ID | Production workflow | Status | v2 behavior and remaining work |
| --- | --- | --- | --- |
| L01 | See occupied and unused areas for the selected game | Full | **Areas** lists every area for built-in and custom games. Catches in the timeline and Met at both count. |
| L02 | Keep a failed capture visible without showing a Pokémon in the result | Full | Missed encounters, and Pokémon hidden from the image, show as missed. |
| L03 | Filter locations by game and exclude gifts | Partial | **Ignore gifts** leaves gifts and trades out. The list always follows the run's own game, and Pokémon from another game don't count. |
| L04 | Switch between map order and alphabetical order | Full | Route order or A to Z. Every game also has region maps. |
| L05 | Hide areas and edit the exclusion list | Full | Hide or show any area. Hidden ones leave the counts. |
| L06 | Add custom encounter areas to the checklist | Full | Add areas by name. A Pokémon whose Met at matches fills one in. |

### Roster search and bulk editing

Production · [PokemonEditor.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Editors/PokemonEditor/PokemonEditor.tsx), [SearchHelpPopover.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Editors/PokemonEditor/SearchHelpPopover.tsx), [MassEditorTable.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Editors/PokemonEditor/MassEditorTable.tsx), [parse.ts](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/utils/search/parse.ts)

v2 · [locations.ts](../src/locations.ts), [add-pokemon.ts](../src/add-pokemon.ts), [pokemon-suggestions.ts](../src/pokemon-suggestions.ts)

| ID | Production workflow | Status | v2 behavior and remaining work |
| --- | --- | --- | --- |
| Q01 | Search the existing roster and see matches in boxes | Full | Matches stay lit in their boxes with a count, and Enter steps through them. The search isn't remembered after a reload. |
| Q02 | Filter by fields, flags and numerical ranges | Full | Fields cover identity, form, gender, types, Tera, moves, item, ability, nature, game, flags, status, notes, level and met level. v2 has no characteristic field. |
| Q03 | Combine search terms with logic, grouping and wildcards | Full | Adjacent terms, OR, NOT, parentheses, quotes, ranges and wildcards. Mistakes are explained and leave everyone visible. |
| Q04 | View a spreadsheet and edit cells across members | Full | [Bulk edit](testing/bulk-editing.md) supports direct cell edits, rectangular paste, Shift-click, applying changes to filtered rows and review before saving. Double-click a spreadsheet row or press F2. |
| Q05 | Sort the spreadsheet by field in either direction | Full | [Spreadsheet Mode](../README.md#roster) sorts by name, species or level within each group. [Browser tests](../tests/team.browser.mjs) cover 300 catches, offline and live edits, keyboard use, reset, reload and unchanged saves and PNGs. |
| Q06 | Download the roster as CSV | Full | **Menu → Download as CSV**, with a column for each detail in use. |

### Type matchups and team planning

Production · [TypeMatchupDialog.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Editors/PokemonEditor/TypeMatchupDialog.tsx), [TypeMatchupSummary.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Editors/PokemonEditor/TypeMatchupSummary.tsx), [typeMatchups.ts](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/utils/typeMatchups.ts)

v2 · [analysis.ts](../src/red/analysis.ts), [generations.ts](../src/battle/generations.ts), [scout.ts](../src/battle/scout.ts), [battle-analysis.md](../docs/battle-analysis.md)

| ID | Production workflow | Status | v2 behavior and remaining work |
| --- | --- | --- | --- |
| A01 | Use the game generation or choose Gen I–IX for matchups | Partial | The full chart follows the game and switches between the three sets of rules. Your team’s matchups follow the game, or a custom game’s generation. |
| A02 | Count party weaknesses, resistances and immunities by type | Full | The shield beside **Party** opens a chart with counts, colors and the biggest weak spots. |
| A03 | Include or exclude ability effects | Full | **Count abilities** turns recorded abilities on or off in the team chart. |
| A04 | Browse a complete attacking-type versus defending-type chart | Full | **Full chart** in Team types shows every attacking type against every defending type. |
| A05 | Preview swaps from storage, compare coverage changes and confirm the proposed team | Full | Take Pokémon out, bring in living ones from boxes, see each change, then confirm. Newcomers trade places with those leaving. |

### Images and uploads

Production · [ImagesDrawer.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Common/Shared/ImagesDrawer.tsx), [ImageUpload.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Common/Shared/ImageUpload.tsx), [CurrentPokemonEdit.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Editors/PokemonEditor/CurrentPokemonEdit.tsx)

v2 · [appearance.ts](../src/appearance.ts), [profile-sprites.ts](../src/profile-sprites.ts), [roster-assets.js](../src/roster-assets.js)

| ID | Production workflow | Status | v2 behavior and remaining work |
| --- | --- | --- | --- |
| I01 | Upload multiple device images and manage a local library | Missing | No reusable grid or list of uploaded images, name copying, deletion or file validation feedback. |
| I02 | Override an individual Pokémon's large illustration | Partial | Sprite can borrow another species' built-in art. No independent uploaded or remote illustration. |
| I03 | Override the small roster icon independently | Partial | Borrowed art also changes the icon. No separate icon URL or local image selection. |
| I04 | Override an item's image and percentage scale | Missing | Only built-in item previews are available in the editor. |
| I05 | Render shiny, egg and alternate form artwork | Partial | Egg and available variants resolve locally. Missing forms fall back to the base image. Full asset coverage remains unverified. |

### Result content and layout

Production · [Result.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Features/Result/Result.tsx), [TrainerResult.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Features/Result/TrainerResult.tsx), [TeamPokemon.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Pokemon/TeamPokemon/TeamPokemon.tsx), [StyleEditor.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Editors/StyleEditor/StyleEditor.tsx)

v2 · [result.ts](../src/result.ts), [portrait.ts](../src/themes/portrait.ts), [fields.ts](../src/themes/fields.ts), [theme.ts](../src/themes/theme.ts)

| ID | Production workflow | Status | v2 behavior and remaining work |
| --- | --- | --- | --- |
| R01 | Preview a live team, title and game while editing | Full | The portrait follows the active party and can show a run heading. |
| R02 | Show or hide detailed team fields and moves | Full | Card field groups, individual toggles, custom lines and Clear support compact or detailed cards. |
| R03 | Show the trainer's identity, portrait, notes and game data in their own section | Full | Trainer in Style adds the portrait, name, title, ID, times and money. Notes stay out, and web portraits aren't drawn. |
| R04 | Place the trainer section horizontally or vertically and size it manually or automatically | Partial | Style puts the trainer and badges above, left or right of the team. The column has a set width. |
| R05 | Render earned and unearned badges with custom checkpoint art | Partial | Badges in Style draws badges and your own checkpoints with their uploaded images, unearned ones faded. Art from web addresses is left out on purpose. |
| R06 | Display rules above, below or inside the trainer section | Full | Style puts the rules above or below the team, or with the trainer. |
| R07 | Show Boxed and custom storage sections in box order | Full | Boxes in Style draws each box in order, with names and levels. Otherwise a strip below the team shows up to 18 boxed Pokémon. |
| R08 | Show fallen Pokémon with causes, chronological sorting and optional grayscale | Partial | Fallen in Style lists the lost in order of death, with place and cause, in grayscale. No color option. |
| R09 | Show champions with their own sprite and layout options | Partial | Champs appear as their own box or strip group. No separate sprite or layout options. |
| R10 | Control density for each storage role and set boxed members per row | Partial | Choose the strip or full sections for storage and the fallen. Rows can be changed only with custom CSS. |
| R11 | Show linked partners with a configurable label | Partial | A custom line can show a stored name. No linked partner lookup or dedicated label setting. |
| R12 | Show game of origin as a badge or background separately on team and storage | Partial | Origin is a selectable text field. No independent badge and color treatments by section. |
| R13 | Select met location format and visibility of imported details | Missing | Field toggles and tokens cover manual details. Old location formatting and save metadata display are absent. |
| R14 | Set image width and height or let height grow with content | Full | Style has five sizes and takes others. The height is a minimum, and the image grows with its content. |
| R15 | Click a team image to select the corresponding Pokémon for editing | Full | Clicking or tapping a Pokémon, including those in the bench strip, selects it and scrolls the editor to it when needed. Works with custom CSS and in the Soul Link layout. |

### Templates and style controls

Production · [StyleEditor.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Editors/StyleEditor/StyleEditor.tsx), [Result.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Features/Result/Result.tsx)

v2 · [panel.ts](../src/themes/panel.ts), [theme.ts](../src/themes/theme.ts), [portrait.css](../src/themes/portrait.css)

| ID | Production workflow | Status | v2 behavior and remaining work |
| --- | --- | --- | --- |
| Y01 | Choose from the production template library | Partial | Blank, Cards, Compact, Compact with Icons, Default Dark, Default Light, Generations, Generations Classic and Hexagons have no verified equivalents. Classic is the only built-in v2 preset. Players can also save their own themes. |
| Y02 | Set background, accent and header colors | Full | Background, card, text, accent and header each have a color. |
| Y03 | Use and tile a background image | Partial | CSS can use embedded data and repeating backgrounds. No background picker, URL field or tile toggle. |
| Y04 | Choose fonts by family or use the GBA font | Partial | Four font presets and CSS system fonts. No dedicated GBA option or free-form font field. |
| Y05 | Choose round or square artwork and automatic or pixelated rendering | Partial | Card radius and art presets exist. Image clipping and smoothing lack independent controls. |
| Y06 | Style item and Poké Ball images separately as glow, round, square or text | Missing | Result fields are text. Editor icons do not supply the image treatments. |
| Y07 | Choose standard, Sugimori, Dream World, Shuffle or TCG art | Partial | Portrait, illustration and sprite modes exist. No direct source selector covering all five. |
| Y08 | Use sprite mode and scale sprites | Partial | The Sprites art setting is available. Size overrides require CSS. |
| Y09 | Switch gradient backgrounds and source colors from accent, game or typing | Partial | Accent colors, game variables and type selectors are available to CSS. No automatic type or origin mode. |
| Y10 | Choose horizontal or vertical move layout | Full | Moves can be one line, a list or type-colored pairs. |
| Y11 | Apply custom CSS to preview and PNG | Partial | Both support CSS. Existing selectors, external resources and layout-dependent styles need migration to the isolated v2 result. |

### Run statistics

Production · [StatsEditor.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Editors/StatsEditor/StatsEditor.tsx), [Stats.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Features/Result/Stats.tsx)

v2 · [theme.ts](../src/themes/theme.ts), [journey.ts](../src/journey.ts), [index.html](../src/index.html)

| ID | Production workflow | Status | v2 behavior and remaining work |
| --- | --- | --- | --- |
| N01 | Toggle run statistics on the image | Full | Record in Style counts Pokémon, fallen, fights, shinies and the party's average level. |
| N02 | Calculate average levels overall and per status | Full | **Trainer → Run stats** lists the overall, party and box averages. |
| N03 | Set a level cap and identify over-level Pokémon | Full | Any cap from 1 to 255, with living Pokémon over it listed. Guides show their own fight caps separately. |
| N04 | Rank common causes of death | Partial | Ranked in Run stats and the API. Not drawn on the image. |
| N05 | Rank common Pokémon types | Partial | Ranked in Run stats and the API. Not drawn on the image. |
| N06 | Count shinies caught | Full | Record counts visible shinies. |
| N07 | Add and remove custom statistic labels and values | Full | One **Label: value** on each line. They join Record on the image and import from v1. |

### Editor, export and help

Production · [TopBar.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Layout/TopBar/TopBar.tsx), [downloadImage.ts](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Features/Result/downloadImage.ts), [HotkeysEditor.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Editors/HotkeysEditor/HotkeysEditor.tsx), [listOfHotkeys.ts](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/utils/data/listOfHotkeys.ts), [BugReporter.tsx](https://github.com/emzinnia/nuzlocke-generator/blob/8f3a5fdd3c47aa674b9bb78c9785df73e3730d55/src/components/Features/BugReporter/BugReporter.tsx)

v2 · [index.html](../src/index.html), [sidebar.ts](../src/sidebar.ts), [navigation.ts](../src/navigation.ts), [result.ts](../src/result.ts), [releases.ts](../src/releases.ts), [team.browser.mjs](../tests/team.browser.mjs)

| ID | Production workflow | Status | v2 behavior and remaining work |
| --- | --- | --- | --- |
| E01 | Switch the editor between light and dark | Full | The editor also follows the system preference independently of the output style. |
| E02 | Minimize the editor to focus on the result | Full | Both sidebars collapse and reopen independently. |
| E03 | Collapse individual editor sections | Partial | Tabs and collapsible groups cover part of the workflow. No independently foldable stack of all editors. |
| E04 | Zoom, pan and reset the result | Full | Floating controls, drag, wheel, pinch, double-click and focused keyboard actions. |
| E05 | Download the entire current image at any preview zoom | Full | Browser tests cover complete PNG output, extended party fields, custom CSS and offline edits. Missing content is tracked in R and N. |
| E06 | Preview and save the result on a phone | Partial | Responsive panels and touch gestures exist. The dedicated mobile result view and Android download flow need device verification. |
| E07 | Use keyboard commands across the editor | Full | Production’s actions have the same keys, except Type Matchups opens Team types and Mass Editor opens Spreadsheet Mode. Areas, sidebars and Nuzlockes have keys too. |
| E08 | Inspect, rebind and reset keyboard shortcuts | Full | **Menu → Keyboard shortcuts**, or ?, lists every key. Change one, turn it off, or reset one or all. Kept on this device. |
| E09 | Read release notes from the version button | Full | The dialog lists v2 beta releases. |
| E10 | View credits and attribution | Full | The menu opens credits and the fan project disclaimer. |
| E11 | Submit a bug or feature request with an optional save attachment | Missing | No in-app report form or submission workflow. |

## v2 additions outside the score

- [Shared editing and recovery](../README.md#try-the-shared-team) include presence, offline queues, conflict review and server restart recovery on a trusted local server.
- [Strict mode](../README.md#strict-mode) filters new Pokémon edits to what each built-in game has. Supported [ROM hacks](rom-hacks.md) have it too. Custom games and rosters retain free editing.
- [Guided timelines](../README.md#guided-timeline) add starter selection, encounter methods, rival branches, fight logs, deaths and a journal. [Battle estimates](battle-analysis.md) compare both sides across generations.
- [Portable binary saves](save-format.md), the [HTTP and editor APIs](api.md), reusable local themes, custom roster generations and resizable sidebars have their own requirements. They do not cancel gaps above.

## Keeping the comparison current

1. On a production release, open the site in a clean profile, record its displayed version and script names, inspect the new flag object, and compare the controls with the matching release source. Check direct environment reads as well as `feature.*`. Move disabled features out of the count and record why.
2. On a v2 change, keep the workflow ID stable. Update the status, remaining limitation and evidence link in the same change. When a workflow reaches Full, verify it with a representative run, including reload and export where applicable. Add new workflows with unused IDs.
3. Recount the section and overall totals from the rows. Update the date, compared revisions and headline together. This command runs from the repository root.

```sh
awk -F' *[|] *' '
  $2 ~ /^[A-Z][0-9][0-9]$/ {
    area = substr($2, 1, 1)
    full[area] += ($4 == "Full")
    partial[area] += ($4 == "Partial")
    missing[area] += ($4 == "Missing")
    total[$4]++
    rows++
  }
  END {
    print "Area Full Partial Missing"
    for (area in full) print area, full[area], partial[area], missing[area]
    print "All", total["Full"], total["Partial"], total["Missing"], "of", rows
  }
' docs/feature-parity.md
```
