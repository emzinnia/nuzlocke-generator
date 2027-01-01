# Nuzlocke Generator v2

Use Node.js 24 and npm 11. Run `npm ci` and `npm start`, then open [v2.nuzlocke-generator.localhost](https://v2.nuzlocke-generator.localhost).

See [Feature parity](docs/feature-parity.md) for the comparison with the live generator, including deployed flags, migration gaps and workflow coverage.

## API

See the [v1 API guide](docs/api.md) to build a local app or agent. Use HTTP for shared data or `window.nuzlocke.v1` in the editor for offline edits, local themes and rendering. The [JavaScript client](api/client.mjs) uses standard fetch. Get the live route and command index at [GET /api/v1](https://v2.nuzlocke-generator.localhost/api/v1). This is a trusted local workspace with access to every run. Keep the server on loopback.

## Nuzlockes

Click the centered run title to open the library. Click the link beside the Poké Ball menu to copy a direct address for this run on the same local server. Choose **New Nuzlocke** and pick a game. Filter by generation, search by game, region or mascot, or sort alphabetically. The suggested title follows the game until you rename the run. Use **Game Version** on the left to switch games later. Older runs open as Red.

Choose one of the game’s starters, or start empty and pick later in **Timeline**. Existing rosters stay intact.

The Nuzlockes screen shows your party against each game’s mascot, with earned badges in color and a count of fallen Pokémon. Folders show up to three game mascots. A list with more than eight runs switches to compact cards with a badge progress bar. Use **…** on a compact card to rename, move, copy or delete it.

### Randomize a Nuzlocke

Choose **New Nuzlocke → Randomize** to preview a game and rules together. Search for a region, mascot or game, or choose a generation first to narrow the draw. For example, search for **Johto** to roll among games set there. The default draw includes all 41 original games. To include ROM hacks, pick individual modes in **Options → Games** or search for a hack by name before rolling.

Every roll starts with the first encounter per area and retirement on fainting. By default, the picker adds **2–5 extra rules**. In **Options → Rules**, drag the slider handles or type a minimum and maximum from 0 to 24. Set both to the same number for an exact count. Setting both to zero gives you just the two core rules.

Mark a rule **Always** to reserve one of those spots, **Never** to exclude it, or **Random** to leave it up to chance. Try limiting yourself to one ball per encounter, earning a shopping trip after each boss win, or predicting which teammate will land the last hit. The picker skips rules your game can’t use, such as duplicate held item restrictions in Gen I.

**Reroll rules** draws a fresh count and set of rules for the same game. **Reroll game** keeps the entire list. **Reroll both** changes both. You can still name the run, pick a folder and choose a starter. **Create** saves what you see, including any house rules as editable rows under **Game**. You track these challenges yourself. Canceling leaves your runs untouched. Randomize sets up the tracker and leaves game files alone.

### Folders

Open the run title and select the folder with a plus to create a folder. Choose **Move** on a run to file it, create a folder with it, or return it to the main list with **No folder**. Inside a folder, use the back arrow to see the main list. New runs and copies default to the open folder. If folders exist, you can also pick one when creating, copying or importing a run.

Folders have one level and stay in this browser profile, including offline. Tabs share the same organization. Direct links, collaborators’ libraries and exported saves are unaffected. Trash remembers the folder when you restore a run. Deleting a folder returns its runs to the main list, including any restored later.

### Trainer

Open **Trainer** for your name, ID, title, portrait and notes. Choose one of ten bundled portraits or paste an image URL. Click **Load image** to preview an external portrait from a shared run or import. Press Enter or leave a field to save. Notes accept line breaks and save when you leave the field. Fields sync individually and travel with copies and .nuz files.

Use **Game** for play time, total time, money and Exp. Share. Times are entered manually and can exceed 24 hours. Track badges through **Timeline**.

### Game and rules

Use **Game → Connect game → [melonDS](docs/tracking.md#melonds)** to follow party changes, badges and possible deaths in English Gen IV and V games. Read the debugger precautions first. The save file option also works with the debugger off.

Open **Game** in the left sidebar to set up a run. Use **+ Custom game** here or in the new-run picker. Enter a name, choose a base game for the region, color and mascot, then choose the roster generation independently. For [supported ROM hacks](docs/rom-hacks.md) like Radical Red, Renegade Platinum and Odyssey, choose the exact version under **ROM hacks** to get its own encounters and battle rules. Use **Open game file… → [Match a ROM or patch](docs/rom-data.md#match-a-rom-or-patch)** to check an exact file locally or remember your own choice. For another hack, choose **Open game file…** to import or edit a [community definition](docs/game-definitions.md). Choose **Build a game** to create starters, encounters, trainer teams, maps and a Pokédex without writing JSON. You can also [read species and moves from a local GBA file](docs/rom-data.md) for compatible English hacks. The picker lists these under **ROM hacks** and lists simple custom games under their roster generation. Editing a game affects only the current run.

For a randomized Gen III game, use **Open game file… → [Read a randomizer log](docs/randomizer-logs.md)**. Choose whether to include wild encounters and Pokédex changes, then pick battles from a ZX 4.6.1 log. Review the order and set any caps before you start.

Open **Game → [ROM hack support](docs/rom-hacks.md#check-compatibility)** to check your version’s save formats, PC boxes, live tracking and limits. For English Radical Red 4.1, choose Normal or Hardcore and use **Game → Connect game → [mGBA](docs/tracking.md#radical-red-41)** to review the party as you play. The experimental reader leaves badges to you. Use a [game save](docs/game-saves.md#radical-red) for PC boxes.

To read your own plain, fixed-size party records in an existing run, use **Game → Connect game → Layout**. [Test and share a layout](docs/party-layouts.md) separately from the player’s save. For a custom GBA memory layout, [pair mGBA](docs/party-layouts.md#follow-a-custom-gba-game) and review each update as you play.

A new custom run without a game file starts empty. **Add New Pokémon** defaults to species through the chosen generation. Check **Include Pokémon after …** to search newer generations. Gen IX+ includes the full catalog. Custom species are always allowed. Changing games preserves the roster and journal. Custom games use a guided timeline when their game file includes a route.

Choose a **Ruleset** package to preview it, then click **Apply ruleset**. Applying a package updates the standard rules and keeps your custom checklist. Classic Nuzlocke skips duplicate species by default. Tribelocke leaves duplicates available so you can form a tribe. Optional clauses start unchecked.

Type in **Add a rule** and press Enter or paste several lines. Each nonblank line starts checked. Edit a rule in place, press Escape to cancel an edit, or use × to remove it. Point at a built-in rule and select the pencil to put it in your own words, or leave it blank for the usual wording. **Reset all rules** returns to Classic Nuzlocke and clears your own rules. Rules are for reference and do not enforce gameplay restrictions. Rules sync with collaborators and travel with copies and .nuz files.

### Strict mode

Check **Game → Strict mode** in a built-in game or a game file with a Pokédex to see only what that game has. This setting belongs to the run. It starts off, syncs with collaborators and turns off when you change games. Built-in ROM hacks list their coverage in the game picker. Custom games without a Pokédex keep all editing options.

Pick any species in the game’s data, including those you can only get by trading. **Battle** suggests up to four distinct moves from level-up lists, TMs, HMs, tutors, eggs and earlier evolutions, plus moves only in-game gifts and Shadow Pokémon know. Regional and other forms use their own lists, so set the **Form** first. Abilities follow the species and generation. **Stats** uses the game’s own limits: DVs and stat experience in Gens I–II, AVs in Let’s Go, effort levels in Legends: Arceus, and IVs and EVs (up to 510 in total) elsewhere. In Gens I–II, HP DV follows the other four. **Met** offers the game’s locations, encounter methods and balls. Fields a game lacks are hidden, such as held items in Let’s Go.

Strict mode guides new edits. It preserves earlier entries, including hidden fields, so turning it off restores your customizations. It checks move compatibility across all levels. It does not simulate progression, check combinations of moves or enforce Nuzlocke rules. Moves from events or brought over from another generation aren’t offered. Neither are a few rules, such as gender ratios. Any Shadow Pokémon in XD can be given any Shadow move.

### Guided timeline

Every built-in game has a guide with its own encounters, notable fights and badges, including Colosseum and XD. Alola shows Z-Crystals from trials and grand trials instead of badges. Orre, Hisui and Lumiose City have none, so their guides show level caps only.

Use the step menu to preview any area or fight. The guide suggests an order and advances after each encounter or victory. Later fights and leftover places come at the end. Click a badge to preview its fight. Rival teams follow your original starter, even after evolution. Where a fight depends on something else, such as Eevee’s evolution in Yellow, pick the version you’re facing. Beating one of two alternatives, such as May or Brendan, passes both. In Red, Blue and Green, battle previews and logged matchups use local [Red trainer sprites](https://github.com/pret/pokered/tree/1982c0c7c5fee5ce28c6e3406cca1f4dc6b2b9c7/gfx/trainers). The rival changes pose on the S.S. Anne and again as Champion. The next level cap is the highest level on the upcoming leader or League team. You can level past it.

- Choose an encounter method and level, then click a species to add it to the party or the first box if the party is full. **Missed encounter** uses the area's encounter. **Skip** leaves it open for later. Each location has one guided encounter across all methods and floors. You can add extra catches manually.
- In an area, open **Log fight → Opponent** to find a trainer by name or by their Pokémon. Repeated species show a count, such as **Magikarp ×6**. Pick a trainer to see each Pokémon’s level. Choose **Other trainer…** to enter a name. Areas without a trainer list open the name field directly. These side fights leave the encounter and badge progress alone. To record a story victory, use **Log fight** on the trainer’s own step.
- In **Log fight**, select any party members who died to move them to **Dead**. Each checked Pokémon gets an optional **Cause of death** field. To add or correct a cause later, select that Pokémon and edit its details. This also works for Pokémon you manually move to a box named **Dead**. Fight notes stay separate. A win against a featured leader awards the badge. Existing timeline notes stay visible.
- Click an entry to revisit its step. The shared journal holds up to 2,048 entries per run and travels with copies and exported saves. Switching games keeps the journal and shows the new game’s guide. A custom game hides the guide until you switch back.

### Battle analysis

Analysis uses the selected game’s generation. Game files use the base game’s mechanics, with any supplied stats, moves and type chart. For a custom game without a file, the base game sets the initial mechanics. The **Battle generation** selector in Analysis overrides that choice locally per run, independently of the roster. Spin-offs use standard generation approximations. ROM hacks such as Radical Red use their own data and calculator. See [battle rules and data](docs/battle-analysis.md) and [ROM hacks](docs/rom-hacks.md).

Pick **Story fight** to scout any trainer from the game’s guide. Pick **Single opponent** to enter a species, level and optional comma-separated moves, or choose a box of one to six Pokémon as an opposing team. The guide uses documented teams where available, including Odyssey Hard and Renegade Platinum. Where a moveset is missing, it estimates moves from level-up lists. Scouting never changes the save.

- Open **Analysis** for a side-by-side comparison. Scout any listed trainer or preview a rival team without changing your journey. Select a sprite or grid cell to compare a pair. Switch attack direction to see each pair’s highest type multiplier among ordinary damaging moves.
- **Against** ranks party members by their strongest single hit. **Deal** and **Take** estimate each side’s strongest hit as a percentage of full HP, capped at 100%. Hover or focus a move’s damage to see the raw HP range. A dash means there’s no rated attack. The [Red damage calculation](https://github.com/pret/pokered/blob/1982c0c7c5fee5ce28c6e3406cca1f4dc6b2b9c7/engine/battle/core.asm) assumes a successful, non-critical hit, unmodified stats and no badge boosts. It omits counters, fixed damage and one-hit KO effects. Speed compares stats only. Expand **Defensive type matchups** to see every type.
- Enter moves in **Battle** and actual stats in **Stats**. With no moves entered, the guide estimates a level-up set for the current species. In Red, missing stats use trainer DVs and zero stat experience, marked ≈. Red uses one Special stat (SpA, falling back to SpD). Unknown custom moves are shown without multipliers. The local [Red tables](data/games/red/battle-data.json) use [pret/pokered](https://github.com/pret/pokered/tree/1982c0c7c5fee5ce28c6e3406cca1f4dc6b2b9c7/data) base stats, level-up moves, move parameters, type matchups and trainer overrides.

### Undo and redo

Use the arrows beside the menu, **Ctrl/⌘ + Z** to undo, or **Ctrl/⌘ + Shift + Z** to redo. **Ctrl + Y** also redoes an edit. Text fields keep native undo while you type. Hover over either arrow to see which change it will affect.

Each run keeps up to 100 edits made in this tab. Switching runs preserves each stack until reload. A fresh edit clears redo. The history covers Pokémon and moves, boxes, trainer details, game settings, rules, timeline events, titles, run creation and Trash, plus result styling and saved themes. Undoing a new run moves it to Trash. A battle, its deaths and badge are one edit. Navigation, zoom and interface preferences stay outside this history.

Run edits and their reversals sync through the same offline queue. Undo skips changes that would overwrite someone else’s work. If a change collides during reconnection, review it before continuing. Theme changes stay local. Reloading clears the arrows but preserves queued changes.

### Roster

Widen the sidebar to see two boxes side by side and paired stat columns. Party and spreadsheet rows always use the full width.

Click the count beside **Party** to change the limit for this run. Choose 1–30 Pokémon, with six as the default. The preview lists anyone who would move to storage in party order. Choose a box and select **Move and save**. Undo restores their exact slots and the old limit together. Making room leaves boxed Pokémon where they are. The party size travels with shared runs, copies and [.nuz saves](docs/save-format.md).

The shield beside **Party** opens **Team types**: how much each type hurts every party member, and your best hit back. Take someone out and bring in a boxed Pokémon to see what changes. Nothing moves until you select **Use this team**.

**Areas**, beside the Timeline heading, lists every encounter area in your game with what you caught or missed there. Hide places you won’t use, or add your own. It works for custom games too.

**Trainer → Checkpoints** shows your badges. Select **Edit** to correct one or add goals of your own, with a built-in icon or your own image. Drag to reorder. Custom games can start from their base region’s badges.

**Trainer → Run stats** shows average levels, common causes of death and common types. Set a level cap to see who is over it, and add your own stats, one on each line, such as `Wipes: 2`. Your own stats join **Record** in the image.

**Search your Pokémon** finds names, species and details such as `type:water` or `level>=30`. Select **?** beside it for more. Press Enter to go through the matches and Escape to clear. **Menu → Download as CSV** saves the whole roster for a spreadsheet app. **Menu → Export for v1…** writes a save the original generator can open.

Select the grid button beside **Add box** to open **Spreadsheet Mode**. Select **Name**, **Species** or **Level** to sort the party and each box separately. Select the same column again to reverse it. The curved arrow restores the original order. You can also focus a column and press Enter or Space.

Ties keep their party slot or box order. Rows follow edits, including offline changes and updates from other editors. The sort lasts until you reset it or reload the tab. Switch to **Box Mode** to see the original order at any time. Sorting leaves party slots, undo history, saves and the result image unchanged.

Select **Bulk edit** beside search to edit several Pokémon together. Your current search and spreadsheet sort carry over. In Spreadsheet Mode, double-click a row or focus it and press F2 to start at that Pokémon.

- Edit a cell directly, press Enter to move down a row, or paste a rectangle of tab-separated values. Switch **Basics** to **Moves**, **Stats**, **Encounter** or another group to edit more columns. The grid keeps your drafts when you switch groups, filters or pages.
- Tick individual rows, Shift-click a range, or use **All** for every match across pages. The selection count includes rows hidden by a new filter. Choose a field and **Apply**. For **Level**, enter `20` to set everyone to level 20, `+2` to raise each by two or `-1` to lower each by one. Choose **Move to** to change locations.
- **Review** shows the old and new values. **Save changes** commits the whole draft as one edit. A full party or an invalid value blocks the entire save. The draft stays open for corrections. Saved edits also work offline.
- Use **Delete…** for selected Pokémon. To empty a box and keep its name, position and wallpaper, open its pencil and choose **Clear box…**. Review the list before confirming. Deleting Pokémon removes their catches and losses. Undo brings them back together. **Delete box** moves the Pokémon into the first box instead.

The [spreadsheet testing guide](docs/testing/spreadsheet-sorting.md) includes a sample run, expected row orders and desktop and mobile screenshots. See [bulk editing checks](docs/testing/bulk-editing.md) for selection, paste, undo and shared changes.

When someone edits a name, level or sprite, only the affected roster buttons refresh. Each editor keeps their own selection. A change to the party, box layout or species rebuilds those groups.

Select a Pokémon to edit its nickname, level (1–255) and location. Use **Info** for identity and appearance, **Battle** for traits and moves, **Stats** for stats, IVs and EVs, **Met** for encounter details and **Run** for tracking and notes. Use the arrow keys on a tab to switch pages. Press Enter or leave a field to commit it. Escape cancels an edit when suggestions are closed. Multiline notes use Enter for a new line. Changes sync independently down to each move, stat, IV and EV.

In **Info**, choose ♂, ♀, **Neutral** or **None**. Neutral records a genderless Pokémon. None clears the field.

Type a name or Dex number to find a species. Suggestions work offline and include the current run’s custom values. Move suggestions show types and encounter suggestions prioritize the game’s region. Choose with a click, a tap or the arrow keys followed by Enter or Tab. With no suggestion highlighted, Enter saves your own text. Escape closes suggestions first. Separate badges with commas.

In **Battle → Moves**, press Enter to add a move or paste a list separated by commas, semicolons or line breaks. Click a tag to edit its name, use × to remove it, or drag to reorder. With the field empty, press ← to focus the last move. Use the arrow keys to navigate, Alt + ← or → to reorder and Delete to remove. The first four moves keep their individual save slots. Additional moves share a 120-character field, including separators.

For a hack you don’t see in the list, type a custom species in **Add New Pokémon** or **Info**. Suggestions are optional. Use **Sprite** to borrow a catalog species’ artwork, select **None** to suppress a default second type, and use extra moves or **Custom fields** for house rules. Encounter hints come from the original catch. Overriding them keeps that event intact.

Shiny and form sprites appear where available. **Egg** displays an egg, **MVP** stars the name in the portrait and **Hide in result** omits that member from the preview and PNG while preserving its slot. Other details stay with the save.

Choose **Add New Pokémon** above the roster. Search by name or National Pokédex number, pick a destination and select a species. New catches start at level 1 and open for editing. The destination defaults to Party unless all its slots are full, then it defaults to the first box. Each catch keeps its own nickname, level and location, even for repeated species.

**Evolve** appears beside the level controls only when the species has a known evolution. A single evolution happens immediately. For branching evolutions, pick a sprite from the dropdown. You can always use **Info → Species** to enter a different evolution. Nicknames, levels and locations carry over.

Choose **Add box** above the party to create an empty box, even before your first catch. The inline form lets you name the box, choose a wallpaper or image URL, and inherit a style. Team enlarges sprites, Boxed keeps the compact grid, Champs highlights champions and Dead marks fallen Pokémon and enables cause of death. Custom images load from their host. Box styles affect the roster. The portrait still shows only the active party.

To add a whole team, choose **Add New Pokémon → Paste a Showdown team…**. **Copy my party** there gives you the same text for Pokémon Showdown.

Drag a Pokémon onto Party or any named box, including empty ones. Drag it between its neighbors to change the order, or focus it and press Alt with an arrow key. The buttons beside its Dex number copy or delete it. Undo brings a deleted Pokémon back with its log entries. Press Escape or release outside the roster to cancel. You can also select a Pokémon and use **Location**. Choose **New box…** to create a destination and move the selected Pokémon there. **Edit box…** changes names and styles, including for empty boxes. Each run stores up to 250 boxes, including the original Box 1. Box names may use up to 32 UTF-16 code units. Only party members appear in the portrait. Copies preserve the visible team and recent timeline and start an independent edit history. Deletion moves a run to shared Trash, where anyone using this server can restore it.

In a Generationlocke, choose **Start next game…** in the menu or the **Game** tab, or in the timeline once you beat the Champion. Pick the game, then who goes on. Your team and earlier Champs are selected, and you can add living boxed Pokémon. They wait in a **Champs** box in a new Nuzlocke, with their old game and encounter filled in. You can bring the dead too, with their cause of death and where they fell. Champs and dead boxes keep the names and styles you gave them. They don’t count as dupes or as deaths in the new game. Later games then bring them along by default. Rules, trainer and custom types carry over. The finished Nuzlocke stays as it was.

Edits save automatically. **Save** in the menu or ⌘S / Ctrl+S commits the focused field and waits for the local write. Each tab remembers its open run. All runs, including those in Trash, share the same local server. Each has a separate offline queue.

Use **Export save…** to download a portable `.nuz` snapshot of the active team, guided journal and recent edits. **Import save…**, or **Upload a save…** in **New Nuzlocke**, opens a title prompt and creates an independent run after validation. It also reads `nuzlocke.json` from the [original generator](docs/v1-saves.md), with every run in it, and [saves from the games](docs/game-saves.md) from Red through White 2. For Renegade Platinum 1.3.0, choose Complete or Classic in the Platinum preview. For [Radical Red 4.1](docs/game-saves.md#radical-red), choose Normal or Hardcore and review the party and boxes. For [Odyssey 4.1.1](docs/game-saves.md#odyssey), choose Normal, Hard or Picnic and check the paired starters. Imported saves are shared with everyone on this server. A run supports up to 8,192 Pokémon. See the [file specification and measured tradeoffs](docs/save-format.md) for format versioning and larger synthetic rosters.

## Try the shared team

To invite someone to one run, choose **Menu → Share…**, pick **Can edit** or **View only**, and send the link. It's shown once. Revoke a link from the same dialog. Hover the people icon in the header to see who's connected. [Shared runs](docs/api.md#shared-runs) covers the rules.

Open the same address in two browser profiles on this Mac. Select a Pokémon, change its level in one window and rename it in the other. Enter or leaving the field commits a typed edit. Escape cancels it. Send a Pokémon to a box, then back to Party. Watch the portrait and the last 12 timeline entries update. The header counts connected sessions.

Drag a sidebar divider to resize it, or focus the divider and use the arrow keys. Double-click a divider to reset it. Use each panel’s icon to hide or reopen it. Stacked panels resize vertically. These preferences stay in this browser and do not change anyone else’s layout.

Click or tap a Pokémon in the preview to open it in the editor. Drag the preview with a mouse, pen or finger to pan. A two-finger trackpad scroll also pans. Pinch or use Ctrl/⌘ + wheel to zoom at the pointer. The floating − and + buttons zoom from 50% to 300% for standard results. Taller results allow extra zoom. Click the percentage or double-click the preview to fit the team again. With the preview focused, use the arrows to pan, + or − to zoom and 0 to reset. These controls stay local to the tab.

### Style the result

Choose **Style** in the left sidebar. Start from Classic or one of your saved themes. Choose a grid or rows and pick portraits, illustrations or sprites. Illustrations and portraits fall back to local sprites when unavailable. **Reset theme** restores Classic. The header arrows include style changes in the active run’s edit history.

Your current style is automatically saved per run in this browser. **Save as…** makes a reusable copy. Use its name again to replace it. Selecting a saved theme copies the design into the current run. Editing it leaves other runs untouched. These styles stay local and are excluded from shared edits and `.nuz` files. Light and dark mode only affect the editor.

In **Style → Card fields**, expand Pokémon, Battle, Stats, Met or Run to select individual fields. The checkbox beside each group toggles that entire group. **Show all** enables the run title and all 36 choices, including notes and custom fields. **Clear** removes the title, field selections and custom line. Missing fields are omitted. Stats, IVs and EVs share a table with a dash for each missing value. Moves include extra moves. The Pokémon's game of origin and encounter details use the same defaults as the editor.

Use **Custom line** alongside these selections to mix text and fields, for example `{dex} · {species} · {nature}`. Available fields include `{name}`, `{slot}`, `{level}`, `{types}`, `{moves}`, `{met}`, `{title}`, `{game}` and [profile keys](src/profile.ts) such as `{HP Stat}`. Trainer and game text is opt-in through `{trainerName}`, `{trainerId}`, `{trainerTitle}`, `{trainerNotes}`, `{playTime}`, `{totalTime}`, `{money}` and `{expShareStatus}`. Missing fields remain blank. National Dex numbers follow species automatically. Only visible party members are rendered. Older themes keep their previous selection or custom line.

**Custom CSS** applies to the result and its PNG inside an isolated static image. The app measures the preset before applying custom CSS, so overrides that change the layout can overflow. Use CSS gradients, layout, pseudo-elements, inline data images, or system fonts. External URLs and scripts aren't supported. The [preset styles](src/themes/portrait.css) sit in a lower cascade layer so simple overrides work.

```css
.result { background: linear-gradient(135deg, var(--background), var(--game-color)); }
.pokemon[data-mvp] { outline: 5px solid var(--accent); }
.pokemon[data-slot="1"] .sprite { transform: scale(1.08); }
.pokemon[data-types~="Water"] .name { color: #73ccff; }
[data-field="ability"] .value { color: var(--accent); }
```

The result contains an optional `.heading` with `.title` and `.game`, then `.party` and its `.pokemon` cards. Each card has `.art .sprite` and `.info` with `.name` plus optional `.level` and `.detail`. Enable dex numbers to add `.dex`. Target cards with `data-species`, `data-dex`, `data-level`, `data-name`, `data-slot`, `data-types`, `data-shiny` or `data-mvp`. The result exposes `data-game`, `data-count` and `data-title`. The controls set `--background`, `--card`, `--ink`, `--accent`, `--gap`, `--radius` and `--font`.

**Download PNG** saves the whole party portrait, including pending local edits, regardless of pan or zoom. The standard 1440 × 1080 canvas grows vertically to fit the selected fields. Exceptionally tall images scale down proportionally to a maximum height of 10,000 pixels.

The original Pokémon Red run and pending edits carry over automatically. Everyone who can connect can edit. Keep it on loopback. It has no accounts, invitations or remote hosting. One server process owns `.local/red.sqlite`. Stop the server and run `npm start` again to resume.

The server saves a compressed checkpoint every 128 committed changes to each run. On restart it loads each checkpoint and replays the later edits. It keeps the full history, API retry receipts and undo records. Older databases upgrade automatically. A missing or damaged checkpoint can be rebuilt from the history.

Each editor gets a full snapshot on connection and when a new run is created. After that, compatible editors receive accepted changes over WebSocket. Each change carries both the previous revision of its run and the global revision assigned at commit. This includes writes from the HTTP API. A missing change or a heartbeat ahead of the editor triggers a fresh connection and snapshot. Pending edits keep their IDs through recovery. Older editors continue to receive snapshots.

After the first online load and service worker installation, the built app can reopen offline. IndexedDB keeps the last confirmed snapshot and pending edits. Wait for **Offline · saved here** before reloading offline. **Synced** means the server confirmed the queue. Competing edits pause delivery for a choice. A storage failure leaves unsaved edits in memory until retry, so keep that tab open. The development server (`npm run dev`) supports live edits but does not install the offline worker.

Browser storage keeps the confirmed run, up to 127 later edits and a separate queue of pending changes. Saving an ordinary edit writes only that edit and a small revision record. Each 128th accepted change writes a fresh checkpoint. Multiple tabs share the same queue under an IndexedDB transaction lock. If another window is still using the original offline database, v2 continues reading and writing its queue in place. The next solo load with the updated offline worker upgrades storage. Saved runs and pending edits migrate together on the next write. If a previous build already queued a blocked upgrade, close the older v2 tabs and leave the current one open. It resumes automatically. Keep site data intact to preserve offline edits.

## Beta releases

Click the version in the top right to read the latest notes or select a previous beta. For each new beta, prepend its version and notes to [src/releases.ts](src/releases.ts) and update the package version with `npm version --no-git-tag-version prerelease --preid=beta`. The browser test checks that the latest entry matches the package.

### Sharing localhost across worktrees

`npm start` and `npm run dev` share one localhost address across worktrees. Two builds can show the same beta and still include different features.

- Match the running Vite process’s working directory to `git worktree list`. Check `git status --short` in that checkout for edits and new files.
- If the shared preview uses a branch such as `local/v2-preview`, run `git log --oneline HEAD..local/v2-preview` from a proposed replacement to see which commits it would leave out. Merge releases into the preview branch to keep local work separate from production.
- One server owns the database. Back up `.local/red.sqlite` and stop the old server before switching. A dedicated preview checkout can use a symlink from its `.local` to the original directory. Use a separate temporary `RUN_DB` for tests.
- Compare the header version with `release` from [the local API](https://v2.nuzlocke-generator.localhost/api/v1). Verify the expected features and check for **Synced** after a reload.

## Component library

[Preview both themes, native selects and tooltips](https://v2.nuzlocke-generator.localhost/ui/) independently of the editor. The preview uses the same [UI stylesheet](src/ui/index.css). It does not connect to a run or change saved settings.

- Use [semantic color and sizing tokens](src/ui/tokens.css) in components. System follows the device. Set `data-theme="dark"` or `data-theme="light"` on a container to preview a mode. The theme icon beside the version switches between Light, Dark and System immediately. It shares a local preference with **Settings → Theme**. The portrait and PNG retain their original colors.
- Use a labeled HTML `select` with ordinary options. [Select styles](src/ui/select.css) apply automatically to single-choice controls without a `size` attribute. Native keyboard, touch, disabled and form behavior stay in place. Desktop browsers supporting `base-select` also get the themed popup. For compact filters, allow space for the longest label and icon.
- Import [tooltip.ts](src/ui/tooltip.ts) once per page. Use `data-tooltip="Manage Nuzlockes"` for a short hint or a bare `data-tooltip` to reuse an icon button’s `aria-label`. Keep essential information visible without hovering. Tooltips open on hover or keyboard focus and dismiss with Escape.
- Use `disabled` for unavailable options and `aria-invalid="true"` for errors. Reset invalid state after correction.

```html
<label>
  Location
  <select name="location">
    <option value="party">Party</option>
    <option value="0">Box 1</option>
  </select>
</label>
```

## Verification

Run `npm run typecheck`, `npm test`, `npm run build` and `npm run test:browser` with Playwright Chromium installed. [Team tests](tests/team.browser.mjs) use temporary profiles and databases. They cover offline reload, independent fields, conflicting names, a killed and restarted process, a fresh reader and a 20-edit burst with a dropped receipt.

Run `npm run build && node --test tests/collaboration.browser.mjs` for the [four-editor recovery test](tests/collaboration.browser.mjs). Four writers cross the 128-edit checkpoint, race for one empty party slot and lose one receipt after commit. They save offline, undo, redo and reload across two service crashes. The test checks all 136 durable edits, SQLite integrity, party occupancy, a fresh reader and the HTTP API. Use `TEST_STORAGE_BROWSERS=all node --test tests/local-store.browser.mjs` to check the browser journal in Chromium, Firefox and WebKit.

The timing check alternates 60 level clicks between two Chromium profiles on one machine. Playwright adds 20 ms in each direction per connection. It checks the control and rendered canvas label, then waits two animation callbacks to estimate a paint. The [separate-device acceptance test](docs/build-order.md#real-time-collaboration-proof) remains open.

## Assets and rendering

Artwork and fonts live in `src/img` and `src/assets`.

The optional Emerald theme artwork comes from [pret/pokeemerald at d2e25d2](https://github.com/pret/pokeemerald/tree/d2e25d26edb99e4341377c8c42af1c41e452a635/graphics). [The packer](tools/pack-emerald-art.mjs) reads the original graphics and palettes, selects their static frames and applies transparency at color index zero. The renderer imports this pack only for [themes using `--emerald-sprite`](docs/api.md#emerald-artwork).

The Pokémon icons include all 330 PNGs from [bamq/pokemon-sprites at c1958e7](https://github.com/bamq/pokemon-sprites/tree/c1958e7260a4bce93bd104e79966a27fb333c7aa/pokemon), copied unchanged into `src/assets/icons/pokemon` with their original paths. The [National Pokédex Version Delta Icon Dex](https://www.deviantart.com/mbcmechachu/art/National-Pokedex-Icon-Dex-824897934) and its [contributors](https://docs.google.com/spreadsheets/d/1kI_PDXnbghxjN2LBvxA6Pz-QqMYlVGN3Z1EivXOYwNY/edit?gid=0#gid=0) created the artwork. Earlier icons remain in use for species outside this set. The 128 replaced originals are in `reference/legacy-pokemon-icons`.

The 60 × 60 Tera icons include two custom composites. Shadow combines facets from Dark, Ghost and Dragon around a violet eye. Stellar uses Electric, Grass, Ice, Water, Dragon and Psychic around a four-point sparkle. Both are bundled for offline use.

The 60 × 60 type icons in `src/assets/icons/types` are the small Scarlet and Violet icons from [PokeAPI/sprites at d7b009d](https://github.com/PokeAPI/sprites/tree/d7b009d97244ac1454f6ef44ed808ad5b9f8edab/sprites/types/generation-ix/scarlet-violet/small), copied unchanged and renamed by type. Image contents are copyright The Pokémon Company. The Shadow icon was drawn for this project. `node tools/type-symbols.mjs` cuts the white symbols in `src/assets/icons/type-symbols` from them for the color picker.

The [roster artwork plugin](src/roster-assets.js) bundles local sprites for the 1,025 base species in `data/core/pokemon.json` and matching form and shiny icons. The editor loads larger portraits on demand and the offline worker caches those images. The preview and PNG use the sprite when a portrait is missing or unavailable offline.

`reference/` holds credits, image records, game tables and save fixtures from commit `38026eff`. The tables preserve the old project's values, including any gaps or defaults. The Gen 3 item IDs use [Bulbapedia's GBA item index](https://bulbapedia.bulbagarden.net/wiki/List_of_items_by_index_number_(GBA)). The editor reads the species and evolution lists and uses the reference tables for optional suggestions.

Build the standalone [rendering engine](docs/image-rendering.md#using-the-engine) with `npm run build:renderer`. The app imports the same engine directly for the team portrait.

## OBS

Open **Menu → Stream** to preview a party overlay, copy its local Browser Source URL and test it with a sample party. **Go live** publishes the confirmed party. The [setup guide](docs/streaming.md) covers shared image themes, transparency, holding a frame and reconnecting.

## Planning v2

The [Pokémon portrait commission plan](docs/art-commissions.md) covers the six-piece pilot, artist brief, budget, rights review and rollout through the first 150 species.

Explore [OBS and streaming](docs/streaming.md) and open the [interactive layout storyboard](docs/streaming-preview.html) locally in a browser. The storyboard uses example data and leaves your saves untouched.

The [save and sync proposal](docs/run-saves.md) covers offline edits, conflicts and recovery. The [IndexedDB experiment](docs/save-writes.md) measures the local write step.

Start by [proving real-time collaboration on two devices](docs/build-order.md#real-time-collaboration-proof). The [product blueprint](docs/product-blueprint.md) describes the proposed player experience. The [build order](docs/build-order.md) defines milestones and acceptance tests.

## Legal

I don't own Pokemon or any of the images except those of the app itself. All rights belong to their respective parties, including The Pokemon Company International and Nintendo. This application itself independent of copyrighted content is licensed under MIT.
