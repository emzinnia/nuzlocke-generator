# Connect a game

Open your run, select **Game → Connect game** and choose one source. Check the party and changes before applying the first update. After connecting, the status button under **Timeline** brings you back to the review. You can close the dialog and keep playing.

The game and the tracker can follow different rules. A faint is evidence. You decide when a loss counts. A missed encounter, a switch, a release, a move to an ordinary box or a missing Pokémon never counts as a death by itself.

## Save file

1. For an emulator, save in the game. In desktop Chrome or Edge, choose **Choose save to watch** and pick the file the emulator writes. Keep the tab open. Background tabs can update more slowly.
2. For a cartridge, copy the latest in-game save onto the computer. Use **Choose one save** each time you bring a dump over. This also works in browsers without a file watcher.
3. Expand **PC boxes** to choose the destination for each occupied box. A box mapped to **Review as Dead** suggests losses for you to check. These choices are remembered on this device for that trainer.
4. Check the trainer, party, new badges, moves and any lower levels or missing Pokémon. Apply the changes or skip the snapshot. If your emulator only writes on exit, use **Check now** after closing it.

Save inside a Gym after earning the badge to put [that party on the timeline](game-saves.md#gym-teams-on-the-timeline). Existing teams stay in place. A badge count from a live connection alone leaves the team blank.

Read the [supported game formats](game-saves.md). A save can miss a faint if you heal before saving. The file is read-only. The watcher uses two matching background reads to avoid an in-progress write. It stops when you close the tab, switch runs or change games.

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

## Reviewing deaths

- **Review each possible loss** is the default. Check the Pokémon that died. Add an optional cause. Select a battle only if you know the loss belongs to that new win. Other losses get their own timeline entry. Unchecked Pokémon stay alive.
- **Automatically record confirmed losses** can act on a live drop from positive HP to zero for the same Pokémon or a reported death. The first snapshot, a lone zero-HP reading, uncertain matches, possible wipes and reconnects still need review. Routine progress must also be enabled for automatic edits.
- **Log deaths myself** leaves losses to the editor. A save in a mapped box or a zero-HP party snapshot never confirms a death automatically.

If a Pokémon faints twice, the source later reports a death, or you heal or reload the game, an already recorded death stays recorded once. Use **Undo** to reverse the entire update. A review made stale by another edit must be refreshed. When reviewing a live party, later transitions wait in order. After 64 waiting changes the connection pauses so you can catch up.

## What leaves this device

In the browser the file, handle, connection settings and token stay local. A token goes only to the selected local souldew port, in a request header. Only accepted run edits enter the usual shared history and offline queue. A source can still supply incorrect data. Use review mode for a new setup. The [tracking API](api.md#game-tracking) can also compare files and live frames directly. If you call the HTTP API yourself, the server receives the bytes or JSON you send.
