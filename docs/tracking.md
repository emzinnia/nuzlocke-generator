# Connect a game

Open your run, select **Game → Connect game** and choose one source. Check the party and changes before applying the first update. After connecting, the status button under **Timeline** brings you back to the review. You can close the dialog and keep playing.

The game and the tracker can follow different rules. A faint is evidence. You decide when a loss counts. A missed encounter, a switch, a release, a move to an ordinary box or a missing Pokémon never counts as a death by itself.

Unhatched eggs keep their party slots. Save tracking ignores their HP and leaves them out of death reviews, including in PC boxes mapped to **Review as Dead**. Gold, Silver and Crystal use the [egg marker in the species list](https://github.com/pret/pokecrystal/blob/master/engine/pokemon/breeding.asm#L168-L177), so a Pokémon nicknamed EGG can still battle. When a later save shows a hatch, check the match before applying it. That Pokémon can now join Analysis.

If you confirm a death by mistake, use **Undo**. You can stay connected. The Dead label and death count follow your run even while tracking is paused. The tracker can still show 0 HP until the Pokémon recovers in the game. **Redo** restores the decision. A new faint after recovery can be reviewed again.

## Use tracked HP in Battle analysis

Once you’ve reviewed a save or live party, open **Battle analysis** and choose **Use tracked HP** beside **Field conditions**. Matchups and Turn by turn now use the last reading for every hatched party member. The snapshot stays fixed while you compare plans. Press the button again to copy a newer reading, or adjust one Pokémon with its HP slider. Closing Analysis drops the snapshot and restores your manual HP settings. Reset clears all field changes.

The game and the run need matching Pokémon, levels and maximum HP. To revisit a skipped or uncertain match, use **Connect game → Review party → Match Pokémon**. If a party member has 0 HP, check the loss before planning. The button uses only HP. Set status, stat changes and other battle conditions yourself. A field reading may still show the HP from before a battle.

## Save file

For [Odyssey 4.1.1](game-saves.md#odyssey), set the run to Normal, Hard or Picnic. Review your party, PC and possible losses from an English 128 KiB save. Set gender and story progress manually. If you see a recovery warning, finish saving in the game before connecting again.

For [Radical Red 4.1](game-saves.md#radical-red), choose Normal or Hardcore first. The tracker checks the English 128 KiB layout, keeps matches by trainer and Pokémon identity and asks you to review every update. It does not read badge flags. A recovered copy can be imported separately. Save again in the game before reconnecting.

For [Renegade Platinum](game-saves.md#renegade-platinum), choose Complete or Classic in the run before connecting. Both use the Platinum layout. The tracker can reject a different save format but cannot detect which patch you played.

1. For an emulator, save in the game. In desktop Chrome or Edge, choose **Choose save to watch** and pick the file the emulator writes. Keep the tab open. Background tabs can update more slowly.
2. For a cartridge, copy the latest in-game save onto the computer. Use **Choose one save** each time you bring a dump over. This also works in browsers without a file watcher.
3. Expand **PC boxes** to choose the destination for each occupied box. A box mapped to **Review as Dead** suggests losses for you to check. These choices are remembered on this device for that trainer.
4. Check the trainer, party, new badges, moves and any lower levels or missing Pokémon. Apply the changes or skip the snapshot. If your emulator only writes on exit, use **Check now** after closing it.

Save inside a Gym after earning the badge to put [that party on the timeline](game-saves.md#gym-teams-on-the-timeline). Existing teams stay in place. A badge count from a live connection alone leaves the team blank.

Read the [supported game formats](game-saves.md). A save can miss a faint if you heal before saving. The file is read-only. The watcher uses two matching background reads to avoid an in-progress write. It stops when you close the tab, switch runs or change games.

## Custom layout

For a hack with plain fixed-size records, use **Connect game → Layout**. [Describe a party and test a sample](party-layouts.md) or open a layout JSON from the author. Check the version and decoded bytes before reviewing a change. Choose **Choose next sample…** for another reading in the same session. Updates require review and never write the game file. Use **Disconnect** before changing layouts.

For a GBA hack with documented memory addresses, [pair a custom mGBA layout](party-layouts.md#follow-a-custom-gba-game). Review the exact range before loading its private script. Two matching observations are required. All updates wait for review. Disconnect in the dialog to edit the profile.

## mGBA

Use the desktop version with [Lua scripting and socket support](https://mgba.io/docs/scripting.html). For English Radical Red 4.1, see [the version-specific steps](#radical-red-41). The standard reader is designed for the original English Red, Blue, Yellow, Gold, Silver, Crystal, Ruby, Sapphire, Emerald, FireRed and LeafGreen. ROM hacks with different layouts and translated games may return incorrect results. Check the first party carefully.

1. Start the game in mGBA and get a Pokémon. Open the matching run in **Game → Connect game → mGBA**. Keep the default port **47391** unless something else uses it.
2. Choose **Download mGBA script**. This fills in a private pairing code and saves `nuzlocke-mgba.lua`. Keep the file and mGBA console off your stream. Each download uses a fresh code and pairs with the site that issued it.
3. In mGBA choose **Tools → Scripting → File → Load script** and open that file. Keep the game playing. If the port is in use, stop the previous reader or download a new script for another port.
4. Pick the death setting, choose **Connect mGBA** and allow local network access when asked. Check the trainer ID, HP, moves, badges and proposed changes. Apply the first snapshot to start tracking.
5. **Pause** and **Disconnect** stop browser reads. To reconnect after closing the tab, use the same site, port and pairing code from the mGBA console. Close the script or quit mGBA to stop the local listener.

The script reads party data, trainer ID and badge flags. It has no game controls or save writes. The browser checks about three times per second and waits for two matching samples. An empty party, an egg or a skipped reading never records a death. The game may update party HP only after switching or leaving battle. A fast heal, a paused emulator, turbo or a background tab can hide a faint. Use a save file to reconcile PC boxes. An unexpected trainer or game change stops updates until you check it.

The reader uses the [mGBA scripting interface](https://github.com/mgba-emu/mgba/blob/0.10.5/res/scripts/socketserver.lua) and [cartridge identifiers](https://github.com/mgba-emu/mgba/blob/master/res/scripts/demos/pokemon.lua). Published RAM symbols come from the pret projects for [Red](https://github.com/pret/pokered/tree/symbols), [Yellow](https://github.com/pret/pokeyellow/tree/symbols), [Gold](https://github.com/pret/pokegold/tree/symbols), [Crystal](https://github.com/pret/pokecrystal/tree/symbols), [Ruby](https://github.com/pret/pokeruby/tree/symbols), [Emerald](https://github.com/pret/pokeemerald/tree/symbols) and [FireRed](https://github.com/pret/pokefirered/tree/symbols).

### Radical Red 4.1

1. Choose the matching **Normal** or **Hardcore** run for English 4.1. Check the version in the game. The reader checks two [layout markers](rom-hacks.md#radical-red-live-party). It cannot distinguish the modes.
2. In **Game → Connect game → mGBA**, download `nuzlocke-radical-red-41.lua`. Load that private script in mGBA using the steps above. Choose **Connect mGBA** and check the trainer and party before accepting.
3. Review each change. Check the species, form, level, HP, held item and moves. Eggs are skipped. If Strict mode filters out a detail, the review lists it. Keep hidden stats off to hide the numbers. Confirm each loss yourself or choose **Log deaths myself**.
4. Use a [game save](game-saves.md#radical-red) for PC boxes. Set badges manually. Disconnect and close the script when done.

The experimental reader was checked with synthetic party records running in mGBA 0.10.5. A real patched game remains unverified. If a reading fails, check that the game is running with at least one hatched Pokémon, the version matches and your trainer ID is correct. Your last accepted party stays in the run.

## melonDS

**Experimental, desktop only.** Pair a matching English Diamond, Pearl, Platinum, HeartGold, SoulSilver, Black, White, Black 2 or White 2 run. Use an unmodified game. Start with **Save file** if you also want the PC boxes. The live reader needs [melonDS 1.1](https://github.com/melonDS-emu/melonDS/tree/1.1) with debugger support and Node.js 24 on the same computer as the browser.

**Protect both debugger ports first.** The stock [melonDS GDB listener](https://github.com/melonDS-emu/melonDS/blob/1.1/src/debug/GdbStub.cpp#L118-L139) can accept connections from other devices. A debugger can control the emulator. Block inbound access from other devices to both TCP ports in your firewall, including ARM7. The [defaults](https://github.com/melonDS-emu/melonDS/blob/1.1/src/frontend/qt_sdl/Config.cpp#L71-L72) are ARM9 **3333** and ARM7 **3334**. The pairing code protects only the reader. If you cannot restrict the debugger, keep it off and choose **Save file** instead.

1. In **Config → Emu settings → CPU emulation**, turn off **Enable JIT recompiler**. In **Devtools**, enable the GDB stub and leave both **Break on startup** boxes unchecked. Restart the game, load your save and resume play. Keep other debuggers disconnected.
2. In **Game → Connect game → melonDS** use **Change ports** only if needed. The local port defaults to **47392**. The ARM9 port must match melonDS. Choose **Download melonDS reader**. Each download fills in a new code for this tab. Keep the file, terminal and pairing code private.
3. Open a terminal in the download folder and run `node nuzlocke-melonds.mjs`. Leave it open. No extra Node packages are needed.
4. Choose **Review each possible loss** while testing. Click **Connect melonDS** and allow local network access if asked. Check the trainer, party and badges, then start tracking or apply the first review. Close the dialog to play. Open the tracking status under **Timeline** to return.
5. **Pause** or **Disconnect** stops browser reads. To reconnect, use the same site and local port, then paste the pairing code from the terminal. When done, press **Ctrl+C** there, disable the GDB stub and restart melonDS. You can turn JIT back on.

**What to expect**

- In Gen V, party cards stay in field order through a battle switch. The reader checks each Pokémon’s identity before using its battle HP. Download a fresh reader for updates to the emulator connection.
- With battle HP, a level-up can update the level, stats and HP before the game returns to the field. A new move or item change waits for the field party to update.
- Two matching observations are needed. The reader checks party identity, HP, level, held item, moves, stats, met data, badges and play time. The clock helps detect rewinds. It does not continuously overwrite the editor's play time. Accepted stats are available to Analysis. Eggs occupy slots and cannot supply a faint. A transferred Pokémon does not claim a local encounter.
- **Battle HP** means the reader found the player's matching battle records. This is designed for ordinary singles in Platinum, HeartGold, SoulSilver and Gen V. **Field party** means HP may update only after the fight. Diamond and Pearl always use the field party. Formats such as doubles, link battles and facilities may fall back to field HP. Check losses manually after a blackout, reset, rewind, disconnect or fast-forward. A faint followed by healing between reads can be missed.
- Only the party is read. The tracker cannot infer a missed encounter, the move that caused a death, the opposing trainer or every story win. Add that context in the review. Use a save to reconcile the boxes. If a screen says it is waiting, resume the game, verify the ARM9 port, confirm the build has Devtools and check that JIT is off.

The [reader](../src/tracking/melonds-bridge.mjs) connects only to loopback. It releases [the initial pause on attach](https://github.com/melonDS-emu/melonDS/blob/1.1/src/debug/GdbStub.cpp#L498-L537) once at the current instruction, then makes bounded reads. It never writes game memory or saves and exposes no debugger command interface. The editor validates the party using the same record decoders as save imports. See the [API and packet format](api.md#local-melonds-reader).

**Validation and references.** The reader was checked with real save copies running on a headless melonDS 1.1 core restricted to loopback in Platinum, HeartGold, Black, White and Black 2. Diamond, Pearl, SoulSilver and White 2 have save-record and layout tests. Their live sessions still need verification. The stock desktop UI and other builds can differ. Address references include [PokéStreamer Tools](https://github.com/EverOddish/PokeStreamer-Tools/blob/master/gen_4_5/auto_layout_gen4_gen5.lua), [Gen IV party records](https://bulbapedia.bulbagarden.net/wiki/Pok%C3%A9mon_data_structure_(Generation_IV)#Technical_Details), [HeartGold battle data](https://github.com/pret/pokeheartgold/blob/29190e5fb7238c424ea97075e711f58cde55c5d8/include/battle/battle.h), [Black 2 battle data](https://github.com/fuddlesworth/pokebw2/blob/0d9be105b563c48dbff260a1e8d2e127f91ae35b/include/battle/battle_main.h) and [its play timer](https://github.com/fuddlesworth/pokebw2/blob/0d9be105b563c48dbff260a1e8d2e127f91ae35b/src/system/game/game_data.c).

## souldew

[souldew](https://github.com/souldewapp/souldew) is a separate Pokémon tracker. Its read-only [stream API v1](https://github.com/souldewapp/souldew/blob/main/docs/STREAM_API.md) sends the current party and reports changes while you play.

1. Open the correct run in souldew. Open **Stream → Open API** and find the local port, usually **47390**. For a hosted editor, turn on **Require a token** and copy the token.
2. In **Connect game → souldew**, enter the port and token, then choose your player slot. Pick the death setting and connect. Allow access to the local network if the browser asks.
3. Check the player name and party. In multiplayer only the chosen player's team is imported. A linked loss reported for that player's Pokémon can appear for review. The connection pins this run and player once it receives the first state.
4. Confirm new wins when the source gives only a badge count. Check the order if you fought gyms out of sequence. Locations, opponents and play time appear while connected. Move data is unavailable from this API.

Use **Disconnect** to switch runs or change the token. If a connection keeps retrying, check that souldew is running, the token and port match, and your browser allows this site to reach your own computer.

## PokéLink

Use the **PokéLink** tab with a local [classic browser source](https://github.com/pokelinkapp/pokelink-web/blob/master/assets/js/client.js) that permits connections from this page. Enter its port, usually **3000**, and the exact username for multiplayer. The editor accepts the Socket.IO player list followed by party, badge, trainer, death and revive events. It reads the numbered slots, keeps the other slots on partial updates and follows a Pokémon by its PID. Only names, levels and details actually supplied by the source are used.

Neo's binary protocol and remote overlay URLs are unsupported. If the source restricts browser origins, the connection may be refused. For souldew use the souldew tab. The [compatibility bridge](https://github.com/souldewapp/souldew/blob/main/docs/STREAMING.md) restricts which pages can read it.

## Team image (experimental)

Use **Connect game → Team image** for a photo or screenshot of an English party list. You can try this with any run, including games without a save reader.

1. Choose, drop or paste a PNG, JPEG or WebP up to 12 MB and 16 megapixels. If the picture includes a menu or second column, drag a rectangle around one list and choose **Read selection**. **Read whole image** resets the crop.
2. Compare **Team text** with the picture. Correct any misread names or numbers. You can also paste or type a list directly. Include a name and level on each line, for example `Mudkip Lv. 16 44/44` or `Poochyena Lv. 10 FNT`. HP is optional.
3. Review up to six matches. Choose an existing Pokémon, add a new one or skip the line. A unique nickname can match an existing teammate. If the game shows only a new nickname, choose **Add a new Pokémon** and enter its species. Check **Skipped lines** when a teammate is missing.
4. Check any **Possible faint** against your rules. Zero HP and FNT are hints. **Record this death** always starts unchecked, even with automatic live tracking enabled. Enter a cause if you know it. Choose **Preview changes** and check the names, levels and destinations before confirming.

The reader can raise a level. It keeps existing names, species, locations and slots. New Pokémon take free slots or go to storage. It leaves missing Pokémon alone and does not guess catches, evolutions, badges or wipes from a picture. Use **Undo** to reverse the whole import. Small fonts, glare, icons, unusual layouts and localized text can confuse the reader. Closing the dialog discards the screenshot and unfinished review.

The first image loads about 7 MB from this site. The browser can cache those files for offline reads. The screenshot and its text stay in this tab. Only changes you accept sync with the run. The reader uses [Tesseract.js-core 7.0.0](https://github.com/naptha/tesseract.js-core/tree/acffef2b66eb44a31df297e11d905f4b39001068) and the [English integer model](https://github.com/naptha/tessdata/tree/gh-pages/4.0.0_best_int) packaged as `@tesseract.js-data/eng` 1.0.0. This software is based in part on the work of the Independent JPEG Group. See the [licenses and component credits](../src/public/licenses/party-reader.txt).

## Match Pokémon

If a name changed in the game or two Pokémon look alike, open **Match Pokémon** in a save or live review. The tracker opens the list for you when a guess could affect a change, a possible death or a future match. Choose PC box destinations first.

1. Find the incoming Pokémon by name, species or location. Check its party slot, PC box and level. The menu shows the proposed match in your run.
2. Choose the same Pokémon at its current or earlier evolution stage. For example, match a Dewott named River to the Oshawott you named Poppy here. Poppy keeps the nickname and catch history you gave it. Select **Keep as a new Pokémon** for a second catch. You can swap two matches, but each record can appear only once.
3. Choose **Review matches** to recalculate the party, changes and possible deaths. This clears any battle and loss selections. Check the new suggestions before applying. To undo your choices before applying, use **Reset to automatic** and review again.

The run stays unchanged until you apply. A confirmed match follows a unique game identifier through party swaps during this connection. Older games and duplicate identifiers may need another check. A recorded death stays on that Pokémon. **Skip** leaves your previous matches intact.

## Battle results

During a review, open **Add a battle result**. Between updates, **Review party** opens the same controls for a live connection. Select **Won**, **Lost** or **Wiped out**. Choose a guide battle, or choose **Other opponent** and enter a location and name. Check the suggested opponent. Add a note and select only the deaths you want to count. The battle, confirmed losses and any changes to your party are one edit. Use **Undo** to reverse them together.

**Save this party with the battle** captures the team before moving the checked Pokémon to Dead. Leave it off if you changed the party after the fight. It defaults on for live play and off for save files. If a source reports a wipe after healing, the review still lets you choose who died. A wipe records a lost fight. It never deletes, resets or ends the run.

A live source can also identify the party when exactly one badge flag turns on between two readings with the same Pokémon. The tracker leaves the team blank on a first read, after a reconnect, when several badges appear, or when all it has is a count. You can add a result to a pending win to confirm the team or attach a note. Guide battles can advance the guide. Other opponents leave it in place.

## Reviewing deaths

- **Review each possible loss** is the default. Check the Pokémon that died. Add an optional cause. Select a battle only if you know the loss belongs to that new win. When adding a battle, checked losses go on that result. Otherwise unassigned losses get their own timeline entry. Unchecked Pokémon stay alive.
- **Automatically record confirmed losses** can act on a live drop from positive HP to zero for the same Pokémon or a reported death. The first snapshot, a lone zero-HP reading, uncertain matches, possible wipes and reconnects still need review. Routine progress must also be enabled for automatic edits.
- **Log deaths myself** leaves losses to the editor. A save in a mapped box or a zero-HP party snapshot never confirms a death automatically.

If a Pokémon faints twice, the source later reports a death, or you heal or reload the game, an already recorded death stays recorded once. Use **Undo** to reverse the entire update. A review made stale by another edit must be refreshed. When reviewing a live party, later transitions wait in order. After 64 waiting changes the connection pauses so you can catch up.

During review you can pause or resume live tracking. The waiting count updates without clearing your selections or notes. Closing the dialog and reopening the same live review in this tab keeps those choices. Readings from before a pause stay in order. A reading after a pause or an offline interval cannot confirm an HP drop across the gap.

## Log events as you play

Use **Game → Log event** or the button at the bottom of **Run report**. You can record a run by hand, including in a custom game. Each entry and its effects undo together. If someone edits the run while the form is open, refresh before recording.

- **Catch** or **Miss** uses an open encounter area. Choose a method, species and level from the guide. The dupes clause warns about families caught this run, including Pokémon that died. In a Generationlocke, you can also count Champs. Losses from earlier runs never count. Outside strict mode, choose **Enter manually** to use your own encounter. A catch fills the first free party slot or goes to storage. Add more places in **Areas**.
- **Battle** saves the party before losses. Choose a guide fight or enter your own opponent. In custom games, choose a visible area or the whole run. Mark only the Pokémon that died, even for a wipe. Use **Death** for losses outside a recorded battle.
- **Checkpoint** marks a custom milestone earned and can change the level cap in the same step. **Note** records a comment for a location or the whole run.

A live connection can also log a catch or miss that matches a listed custom area. It needs the met location and met level for a catch. A later Pokémon from a place marked missed does not change that result. Games with a pinned route use its encounters, opponents and badge order. Custom games without a guide ignore the base game’s badge flags and use your checkpoints for progress.

## Run report

Open **Game → Run report** or **Trainer → View report**. The report uses your existing timeline, badges and roster, including manual entries. It updates with each edit and Undo. **Copy summary** puts a short progress update on your clipboard.

- **Overview** shows badges, active party levels, the next guide opponent, encounter success rate and fights with the most recorded deaths or retries. Your level cap takes priority over the guide’s suggestion.
- **Battles** shows the team from each recorded fight, including who died. Search an opponent and filter to see their attempts, losses or wipes. Attempts count fights in this run. Wipes count only when you mark them.
- **Deaths** includes losses from the Dead box too. Search a name, encounter location or cause. A Pokémon without a dated journal entry appears after the ordered losses. In a Generationlocke, Pokémon lost in earlier games stay in their boxes. The report and stream count only this game’s losses.
- **Encounters** shows caught, missed and open areas. The catch rate counts only resolved areas. Unvisited routes don’t lower it.
- **Events** lists the journal newest first, including notes and checkpoints. Filter by event type or search a location, nickname, opponent or cause.
- **Attempts** compares this run with earlier runs of the same game. Choose one save per attempt. The browser remembers your choices. See which fights cost the most runs or teammates, your most common recorded causes of death, badge records and longest streak of wins without a death. Wipes are counted only when recorded. Completed counts the runs that won their guide’s final required fight.

Use **Attempts → Start a fresh attempt** to keep the game setup, enabled rules, party size and custom locations. Choose a starter or leave the party empty. The new run starts with no earned checkpoints, inherited losses, trainer notes or manual cap. The earlier run stays saved. The new run’s comparison includes the runs you selected. Only the owner can compare runs.

## Share a game setup

Open **Menu → Game profiles** or **Game → Game profiles**. Start with your current setup, choose **Start blank**, or use **Open profile** for a community JSON file. The preview shows the game and how many encounter areas and checkpoints will appear. **Start new run** leaves the original untouched.

For a listed game, leave the custom name blank to keep its built-in guide. For a hack with a different roster or map, enter a name and choose its roster generation. Turn off **Include original areas** if you want only your list. Enter one place per line. Each checkpoint can have a built-in icon, for example `East Cup | champion-ribbon`. Use **Other settings** to inspect rules, custom types and moves before sharing.

**Download profile** saves your settings and any attached [game file](game-definitions.md). Review game data, public game notes, area names, checkpoints, types and moves before sending it. Your own Pokémon, trainer details, private notes, artwork, earned progress and connections stay out. A profile cannot add executable readers, ROM data or a new damage engine. See the [profile format and example](api.md#game-profiles).

## Stream your run

Open **Menu → Stream**. Choose the party layout and the progress you want your audience to see. Leave Nicknames off to show only species in the last catch and last loss. The report and overlay use the same badge corrections, guide cap and death count. The most recent catch and loss come from the timeline. Unordered Dead box placements count toward deaths only.

- On the hosted site choose **Test**, allow the pop-up and add **Window Capture** in OBS. Select **Nuzlocke · Stream**. For a transparent overlay, enable **Green screen** in the editor and use a green Chroma Key filter in OBS. Keep the editor tab and stream window open.
- On a local server choose **Copy OBS URL**, add a **Browser Source** in OBS and paste the private URL. Set the width and height to the displayed size. The server can keep the overlay running after the editor closes.
- **Test** shows a demo party. Choose **Draft** to check the real layout before **Go live**. **Audience** shows what’s actually released, including any delay. Only synced updates are published. Alerts can briefly replace the bottom strip when a selected event happens.
- A delay of up to two minutes keeps new events off the stream until their turn. **Hold** freezes the latest released picture. **Hide** clears the source and discards pending frames immediately. **Resume** starts a fresh delay. Keep capture off the editor itself so drafts and reviews stay private.

## What leaves this device

In the browser the file, handle, connection settings and token stay local. A token goes only to the selected local souldew, mGBA or melonDS reader port, in a request header. Only accepted run edits enter the usual shared history and offline queue. A source can still supply incorrect data. Use review mode for a new setup. The [tracking API](api.md#game-tracking) can also compare files and live frames directly. If you call the HTTP API yourself, the server receives the bytes or JSON you send.
