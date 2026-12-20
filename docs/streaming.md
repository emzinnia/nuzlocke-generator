# OBS and streaming

**Available locally in v2 beta.34** · One live party source per run

1. Open **Menu → Stream** on the run you want to show. Choose **Party strip** (1920 × 270), **Side panel** (720 × 1080) or **Intermission** (1920 × 1080). Start with your image theme, a preset or a saved theme. Turn on nicknames and levels if desired.
2. Use **Stream adjustments** for a different look on camera. The theme is copied when applied. You can change the image later without disturbing the stream. Choose **Sprites**, switch off **Tiles** and keep **Transparent background** for a scene with its own frames. Custom CSS and image-only fields stay in the image editor.
3. Choose **Copy OBS URL**. Add a [Browser Source](https://obsproject.com/kb/browser-source) on the same computer, paste the private address and enter the displayed width and height. Keep the local v2 server running. Change the source dimensions in OBS if you change layouts.
4. **Test** sends sample data. Check **Audience**, then **Review draft** and **Go live** to release your party. This only changes the overlay. **Hold** freezes the released image until **Resume**. **Hide** clears it. **Reset link** also disables the previous URL. Use **Apply changes** to publish edits to a live design.
5. The source stays with its original run when you switch saves or close the editor. Trashing a run hides its output until explicitly reactivated. After a connection loss the page clears within 15 seconds without a heartbeat and retries. A restart preserves the link and any hold.

The default viewer address uses port 49764 on 127.0.0.1. Set `STREAM_PORT` before starting the server if the port is taken. Keep it stable across restarts. [API examples](api.md#obs-party-source) cover scripted controls and preview.

**Scope.** The tests exercise a real Browser Source page in Chromium. Native OBS recording, timing, scene switching and platform coverage remain to be measured. Additional widgets, multiple independent sources per run, delayed reveals, alerts and producer controls below are roadmap items.

## Original proposal · 20 December 2026

[Open the interactive storyboard](streaming-preview.html) · [Product blueprint](product-blueprint.md#studio-images-and-streaming) · [Build order](build-order.md)

**Put a live party on screen in under two minutes.** A streamer should be able to use their own layout, make one edit in the tracker and decide when viewers see it. The first thing to prove is a transparent six-slot party that stays pinned to one run through a loss, a scene switch and a reconnect.

The storyboard is a local HTML file. Open it in a browser from this checkout. Switch layouts and themes, then compare **Before**, **Loss held** and **Revealed**. The landscape represents the capture underneath the overlay. All data is illustrative. The storyboard itself never connects to OBS or reads saves.

## What makes this useful during a run

| Stream moment | What the streamer does once | What viewers see |
| --- | --- | --- |
| A new attempt starts | Bind the source to Red, attempt 3. Switch to Emerald to check something. | Red stays on screen. No library, dialogs, cursor or editor chrome. |
| A party member evolves | Evolve in the tracker. | The same slot updates its sprite. The nickname, framing and other five slots stay put. |
| A fight runs ahead of the video | Hold the output before the fight. Log a death and award a badge while the scene is held. | Party, badge strip, cap, memorial and counters stay unchanged until the chosen reveal. |
| A moderator fixes a mistake | Correct or undo the loss before release. | No false death notice. An ordinary trip to storage also stays quiet. |
| The streamer takes a break | Switch to an intermission scene in OBS. | A larger view of the same released party and progress, with no replay of past alerts. |
| A ROM hack uses different rules | Choose a manual cap and custom milestone names when those controls exist. | Only explicitly configured progress appears. Missing data leaves a quiet gap. |

## The first session

1. Open **Menu → Stream** on the desired run. This is the only permanent editor entry point proposed. Show the pinned run name, a clean preview and one primary action.
2. Pick **Party strip** or **Side panel**. Start with bundled sprites, fixed slots and a transparent background. Opt into nicknames and levels. Preview against light, dark and sample gameplay backgrounds. These backgrounds stay in the editor.
3. Select **Copy OBS URL**. Beside it show the exact width and height. In OBS add a Browser Source, paste the address and set those dimensions. Leave OBS controls and custom CSS alone. Use **Test** with fictional members before publishing real data.
4. Check the audience preview, then **Go live** in the generator. This releases the approved overlay. It never starts a broadcast or changes scenes in OBS. Show source connection, last frame acknowledgement and any stalled update in the editor only.
5. During play keep **Hold**, **Hide** and **Resume** within reach in the Stream panel. Show a small status beside the menu only while a source is active. Keep detailed styling, diagnostics and link rotation inside the panel.

**Setup target.** Give five streamers an existing run and an empty OBS scene. At least four should show the right party in two minutes without cropping, chroma keying, reading docs or entering CSS. Record where they hesitate.

## Layouts and themes

The unit of reuse is a **widget** bound to approved run data. A **layout** places widgets inside a fixed output rectangle. A **theme** gives them a common visual style. A **source** is one stable browser URL for a layout. A streamer can use one finished composition or drop individual widgets around an existing capture, camera and chat.

| Preset | Source dimensions | Use |
| --- | --- | --- |
| Party strip | 1920 × 270 | Six equal slots along the bottom. Leave room above for the game. Sprite-only mode removes labels. |
| Side panel | 720 × 1080 | Beside a 1200 × 1080 Game Boy capture on a 1920 × 1080 canvas. Add a compact progress row when enabled. |
| Narrow panel | 300 × 1080 | Beside a 1620 × 1080 GBA capture. Use sprites and short levels. Hide secondary text before shrinking artwork. |
| Intermission | 1920 × 1080 | A 3 × 2 team, run title and progress. Later add recent catches or a memorial. |
| Vertical | 1080 × 1920 | Place the team above or below gameplay for portrait video. Keep space for platform controls. |

**Start with two layouts and three looks.** Midnight uses a near-black surface with quiet green accents. Paper uses a warm light surface and dark type. Retro uses crisp sprites, square corners and a high-contrast palette. The storyboard includes Intermission to test reuse. Narrow and Vertical are follow-ups.

| Customization | First useful controls | Later, once the presets work |
| --- | --- | --- |
| Content | Sprite, nickname, level, empty-slot treatment. Six fixed positions. | Type marks, held item, shiny and MVP indicators, one featured Pokémon, a chosen box, custom captions. |
| Placement | Orientation, gap, inset and alignment within a fixed canvas. | Independent widget anchors, safe margins, camera cutouts, stacking order, snapping and per-slot overrides. |
| Appearance | Transparent or solid tiles, background, text, accent, font, corner radius and sprite scale. | Shared theme packs, uploaded art and custom CSS with documented selectors. |
| Timing | Instant replacement, hold, resume and hide. | Delayed groups, one-shot reveals, short transitions, optional alerts, reduced motion and manual replays. |

Reuse the [theme vocabulary](../src/themes/theme.ts) and [sprite rules](../src/appearance.ts). Let **Use current style** copy compatible tokens into a draft. Show which controls carried over. A portrait can grow to fit more text. A stream source must retain its dimensions and slot positions. Use a two-line limit, then ellipsis. Test long custom species, accents, eggs, missing sprites and shiny forms. Keep a missing or hidden slot visually identical to an empty one.

**Example for a channel with its own graphics.** Copy the party strip, turn off the tile fills, names and levels, then align the sprites with six existing frames. Use a separate source for the badge count. For breaks, apply the same palette to the 3 × 2 layout and enable names and levels there. A single evolution updates both views while the streamer keeps their existing OBS scene collection.

An edit to a saved theme should never unexpectedly restyle a live scene. Keep **Draft**, **On air** and **Apply** distinct. Publish the resolved style and layout as one version so OBS can load it without the editor's local storage. A reusable theme contains appearance and layout only. Keep run IDs, links, field permissions and broadcast state out of shared theme packs.

**Custom CSS is worth supporting.** Start with stable widget names and CSS variables in the design contract. The [layer renderer](../src/renderer/scene.ts) draws resolved text, images, paths and rectangles. It cannot interpret arbitrary CSS. Prototype a separate isolated HTML/CSS layout for advanced creators using the same filtered data. Compare it with the existing [isolated portrait](../src/themes/portrait.ts) for clipping, fonts, transparency and cost in OBS. Keep scripts, remote requests and editor access out of custom themes. Never execute imported CSS directly in the control panel.

## What goes on air

**Publish a complete moment.** By default, every source showing the same fight belongs to one release group. The group controls when its data becomes eligible. Each source chooses its own fields and composition. If two OBS sources must change in exactly the same video frame, combine those widgets into one source. Separate browser surfaces can paint at different times.

| Control | Behavior |
| --- | --- |
| Live | Derive one complete scene from a committed run revision. Unconfirmed edits and conflict drafts stay private. |
| Hold | Keep the last released scene, including counters and art. Continue tracking privately. New connections receive the held scene too. |
| Reveal once | Release the latest eligible complete scene and remain held. Skip intermediate states and any alerts for events that were undone. |
| Resume | Return to automatic updates at the chosen delay. Catch up to the latest eligible state without a burst of old alerts. |
| Hide | Immediately send a transparent frame, cancel pending draws and suppress alerts. Stay hidden across reloads until explicitly resumed. |
| Revoke or rotate | Invalidate just that source, close its feed and reject its old address. Other sources stay active. |

A real-time source can reveal a change as soon as it is logged. **Hold before the fight** or configure delay before publishing. Increasing delay cannot recall a moment viewers already saw. Delay applies to every derived value, asset request and alert. Hide, revoke and privacy restrictions take effect immediately. An unreachable source cannot receive a hide command, so also document the OBS eye control as the emergency fallback.

**Example with a 30-second delay.** At 12:00:00 the server accepts Pip's death. At 12:00:12 OBS reloads. It still receives the pre-loss scene. At 12:00:30 the party slot clears and the loss total increments together. If the streamer had held the group, both wait until release. A correction accepted during the delay cancels a pending erroneous loss and its alert. Hold the previous frame until the corrected snapshot is eligible. An edit already shown can be corrected on screen but cannot be unseen.

### Rules for Nuzlocke data

- **Party.** Bind to member identity and party slot. The slot stays fixed through evolution and nickname changes. Empty slots never collapse by default. Hidden Pokémon contribute no identifying attributes, asset URLs, accessible labels or derived counts.
- **Badges and caps.** Use [guided Red progress](../src/red/journey.ts) first. After Brock, the example shows one badge and a cap of 21. Keep the opponent, upcoming encounters and fight analysis private. Require manual configuration for unsupported games before showing counters.
- **Losses and memorials.** Count distinct visible fallen members under an explicit run policy. Reconcile a logged death and Dead-box membership for the same member. Use explicit death events by default. Offer an opt-in count of current occupants of designated memorial boxes for legacy runs. Do not infer a new death from an open slot, a box name alone, a copied run or an import. Only a confirmed new death event can trigger an automatic alert. Let the player manually confirm ambiguous changes. The cause stays private by default.
- **Alerts.** Give one source in a group ownership of each alert. Deduplicate by stable event identity across retries and reconnects. First connection, refresh, resume, undo and redo establish state silently. Prefer skipping an uncertain alert over replaying it. A deliberate replay is a separate action.
- **Manual fields.** Attempt number in the storyboard is sample text. Do not guess it from a folder, title or copy count. Eventually allow typed labels and counters for custom games, challenge variants and resets.

## Implementation plan

### Proof 1 · One live party on one machine

Use [OBS Browser Source](https://obsproject.com/kb/browser-source) directly. It supports a URL, explicit viewport dimensions, configurable frame rate, unload when hidden and reload on activation. The [OBS browser plugin](https://github.com/obsproject/obs-browser) uses Chromium Embedded Framework and exposes source activity events. Treat these events as optional hints to pause work. Make reconnection correct even if the page is destroyed. No streaming account, bot, special OBS permissions or separate plugin is needed for this proof.

1. **Define the audience data first.** Write a pure function from a confirmed run, field allowlist and approved layout to a six-slot display snapshot. Start with bundled sprites. Nicknames and levels are off by default. Do not pass raw records, arbitrary custom lines or trainer fields through the boundary. Keep private strings out of markup, metadata and logs.
2. **Give the source a separate origin.** Start a stable loopback-only viewer endpoint with its own minimal page, asset routes and read-only feed. Test a dedicated Portless hostname in OBS on macOS and Windows. If certificate trust or local resolution fails, test a stable loopback address. Do not ask users to disable certificate checks. The viewer origin gets no editor routes, service worker, editor database or write authority.
3. **Publish after commit.** Reuse [the server commit hook](../server.mjs). The current `/sync` handshake sends the library and the [editor API](api.md) controls runs. Neither belongs in a browser source. Give the viewer just the latest allowed snapshot, source-local sequence and resolved layout. Skip unchanged frames and coalesce superseded work. Never expose the global revision as a hint about private activity.
4. **Draw the same snapshot in preview and OBS.** Resolve [scene layers](image-rendering.md) once per change. Test transparent edges, pixel scaling, fallback rendering and missing art. Stage new assets offscreen and swap the completed frame as a unit. Discard late frames after a hide, revocation or revision change. No idle render loop.
5. **Persist only what is needed.** Store source configuration, pinned run ID, approved layout, mode and last released frame data outside the portable run. Serve a blank page until authorized. A disconnected source can briefly keep its last released frame, then clear after a proposed 15-second timeout. On restart restore the saved release state before accepting connections. If unavailable, stay transparent. Trashing a run hides its sources. Restoring requires explicit resume.

**First demo.** Start Red and add the party strip to real OBS. Log a level, evolution and box move. Hold before recording a loss. Reload OBS and switch the editor to Emerald. Verify that Red stays frozen. Resume, hide, then restart the local server. Keep OBS connected after the editor closes. Confirm the viewer never appears as a collaborator.

### Proof 2 · Spoiler-safe production

Complete [build step 7](build-order.md#build-order) with a second source, Red badges, cap, loss counter, memorial, timed delay, one-shot reveal and one silent-by-default alert. Persist the eligible timeline and delivery decisions so refresh or restart cannot bypass a delay. Test a shared release group and two intentionally independent groups. Add layout presets, reusable style versions and an audience preview of the exact released frame.

### Proof 3 · Producers and automation

Give a producer explicit permission to control output without changing a Pokémon. Add hotkeys, Stream Deck actions or an OBS dock via the same commands. [OBS WebSocket](https://obsproject.com/kb/remote-control-guide) is useful later for optional scene automation. Keep OBS control credentials out of the overlay. Hosted links, dual-PC production, Soul Link layouts and chat integrations come after scoped access, rotation and revocation are tested. A loopback link is for the same machine.

### API and access

Future multi-source API proposal. The single-source contract is documented in the [API guide](api.md#obs-party-source).

| Caller | Contract |
| --- | --- |
| Trusted editor or agent | Add `/api/v1/runs/:id/outputs` for list and create, and `/api/v1/outputs/:id` for configuration and health. Actions cover test, apply, hold, reveal, resume, hide, rotate and revoke. Include expected output version and retry ID. Keep output versions separate from gameplay undo. |
| Browser editor | Mirror controls through `window.nuzlocke.v1` and the JavaScript client. Support drafting and preview offline. Show live controls as unconfirmed until acknowledged. Never queue a surprise resume for reconnect. |
| OBS | A source-specific, revocable URL opens a viewer page and can read only its released snapshot and updates. No run lookup, source listing or commands. Keep link secrets out of access logs, exports, referrers and screenshots. |

The current local editor trusts processes on this computer. This design limits what the viewer receives. It does not isolate the editor from a malicious local process. Follow [API parity requirements](../AGENTS.md) for every control. Public hosting requires a separate authorization design.

## Evidence required before release

| Check | Proposed pass condition |
| --- | --- |
| Live timing | With two sources and an active recording, p95 under 150 ms from accepted edit to visible overlay for zero delay. Measure server delivery, browser paint and recorded output separately. Retain the editor's [local and remote budgets](build-order.md#proposed-performance-targets). |
| Spoilers | Put unique private strings in notes, causes, other runs and hidden members. Inspect all viewer messages, DOM, asset requests, logs and screenshots. Zero private strings or early counter changes, including on reconnect. |
| OBS lifecycle | Repeat with unload and refresh options on and off, scene switches, duplicate sources, server restart, active-run changes and a lost connection. No incorrect run, flash of private data, duplicate alert or editor error on air. |
| Visual quality | Record over white, black and moving video. Inspect edges and text at 1080p and downscaled 720p. Test six slots, empty party, missing assets, long names, custom species and both transparent and opaque tiles. |
| Performance | Start at 30 fps and test 60 fps separately. Meet the [existing motion budget](image-rendering.md#how-to-decide), including the 60-second trial. Compare OBS rendering lag, memory and CPU/GPU usage with overlays disabled, one source and two. Repeat with a 546-member run. |

Keep the OBS version, OS, hardware, browser plugin version, source dimensions, renderer backend, recording settings, timing samples and a short recording with each report. The storyboard can validate layout decisions. OBS performance, local URL compatibility and actual stream timing remain unmeasured.
