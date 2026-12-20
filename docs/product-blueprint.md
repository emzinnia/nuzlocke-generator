# Nuzlocke Generator v2

**Product blueprint · Proposed behavior**

[Build order and acceptance tests](build-order.md) · [Current project state](../README.md)

A player should be able to answer three questions from the same run. Who is on my team now? How did we get here? What do I want other people to see?

The durable object is **a Nuzlocke run**. A game save can tell us what the game recorded. Only the player can tell us that an encounter was ineligible, why a teammate died, or which moment is safe to show on stream. Keep those decisions through every import, edit and export.

## Real-time collaboration comes first

Before building the rest of the tracker, prove that two people on separate devices can edit one team together. One player raises Pip’s level while a teammate renames her. Both see the changes without refreshing. Each can tell who is present, what has been saved and whether a decision is needed.

The proposed target is for **95% of edits to appear on the other player’s screen within 150 ms** when each device has a 40 ms round trip to the service. Test both directions, slower connections, extra viewers and recovery from disconnects. The [first milestone](build-order.md#real-time-collaboration-proof) requires measured results before further feature work. These targets are unverified.

### Collaboration beyond the first proof

An owner can invite, revoke, transfer ownership and choose scope by run or trainer. An editor can change permitted game data, a designer can edit layouts, a commenter can annotate moments and a viewer can follow permitted content. Roles can combine. Publishing and managing access require explicit grants. A public overlay gets only its approved display fields.

Show who is present, where they are editing, pending changes, comments and an activity log. Allow concurrent work across the same team, including two trainers playing different games. One partner's disconnect must not block the other's play. Keep solo runs local by default. A shared run needs a sync service that checks permissions and assigns accepted revision order.

- Merge independent field edits. If two people change the same nickname, show both values and authors for a choice. If two people claim the final team slot, resolve the placement as a whole.
- Keep offline changes locally, reconnect from the last acknowledged revision and retry once per operation ID. Recheck permissions before accepting changes. Preserve rejected work in a private recovery draft.
- Keep unresolved updates out of public outputs. Show the last confirmed state while clients catch up. Revoking access stops future reads and writes. Already downloaded copies cannot be recalled.

## One session that exercises the design

1. Start *Red, attempt 3* and leave an existing Emerald run open in another tab. Catch a level 3 Pidgey on Route 1, nickname her Pip and add her to the team. Route 1 now shows that its encounter was used.
2. Invite a friend to track badges. They award the Boulder Badge while the player updates Pip’s level. Both changes survive. The player pins a team portrait at that point.
3. Pip faints on Route 3. The player records the cause privately and moves her to the memorial. A delayed stream still shows the previous party until the reveal. A friend reviewing the Brock fight sees Pip alive.
4. Load a save made before the loss. The import preview flags the discrepancy. Accepting unrelated level changes leaves Pip in the memorial. The portrait from Brock still contains Pip.
5. Close the browser, restore the run on a second device from a backup and export the memorial. The backup retains private notes. The published image contains only the fields the player selected.

This is the end-to-end test. Solo players can complete the tracking, timeline, backup and export steps without an account or an emulator.

## What the player opens

| Surface | Main action | What stays put |
| --- | --- | --- |
| Library | Create, find, resume, duplicate, archive, restore or export a run | Each run has its own history, game progress, members and outputs. Switching tabs cannot redirect a save or a stream. |
| Tracker | Log an encounter, edit a Pokémon, arrange the team and boxes, record a loss, check off a boss | Keep the party and next objective visible while editing. On a phone, finish the same actions without drag and drop. |
| Timeline | Scrub, search, compare milestones, replay events or start a branch | Show the selected moment and a clear **Return to live** action. Looking back never changes the live party. |
| Studio | Design a result card, progress post, memorial or stream scene | Preview real run data. Try another layout without changing any Pokémon or progress. |
| Share and connect | Manage people, publish images, connect a save or emulator, control overlays | Show who can change the run, what viewers see and when the last update arrived. |

## What belongs to a run

| Record | Responsibility |
| --- | --- |
| Run | Stable ID, title, rules and exceptions, start date, status, outcome and attempt lineage. A retry creates a new run linked to the previous attempt. |
| Game and trainer | A playthrough binds a trainer to a versioned game definition. One run can contain sequential games in a Generationlocke or parallel partners in a Soul Link. The usual case starts with one. |
| Game definition | Title, edition or hack revision, region, locations, encounters, badges, bosses, level caps and optional custom data. Pin a version so catalog changes cannot rewrite an old run. |
| Encounter | Game, trainer, location, method, outcome and optional Pokémon ID. Misses, skips, gifts, duplicates and exceptions remain visible even without a catch. |
| Pokémon | A permanent ID per individual, origin, current details, relationships and history. Evolution, renaming, trading and moving boxes keep that identity. Two Pidgey can share a nickname. |
| Progress | Ordered objectives and recorded results per playthrough. Track badges, trials, rivals, custom checkpoints, wipes and completion. Players can reorder goals and record attempts. |
| Presentation | Versioned templates, assets and scenes with an explicit run, game or trainer selection, audience, visible fields and live or pinned moment. |
| Connections | Per-run roles, source bindings and publication controls. Keep credentials separate from portable run data. |

**Placement, eligibility and visibility are independent.** A Pokémon may be in PC Box 2 in the game, dead under the run's rules and visible in a memorial. Changing one fact must not silently change the other two. A team slot holds one individual. A catch and its route outcome succeed together. Warn about house-rule violations and let the player record an exception.

### Editing and tracking

- Create a game manually, choose a preset or copy and customize one for a hack or randomizer. Support unknown species, moves, types, locations and forms. Preserve imported raw IDs alongside custom labels. Missing catalog data should never block logging an encounter.
- Give each Pokémon a detail view for species, form, nickname, gender, shiny status, level, types, ability, nature, item, moves, stats, met details, ball, art, notes, linked partner, achievements and cause of death. Distinguish unknown values from zero. Show which values came from a source and allow per-field overrides.
- Offer quick actions for evolution, team and box moves, trades, release, death and correction. Preview effects on linked partners before applying them together. Let players search, filter, reorder and bulk-edit with a review step.
- Show open, caught, failed and skipped areas by trainer and game. Track current cap, next boss, earned badges and previous teams. Record a failed catch without creating a placeholder Pokémon. Keep a used encounter used after a death.

## How changes and time work

Use the same edit rules for the tracker, collaborators and accepted imports. Each action names its run, actor, source, unique operation ID, expected revision and affected records. Validate it, then save the whole change and its history entry together. A retry with the same ID has no additional effect. Rebuild the current view from a checkpoint and subsequent changes.

| Question | Rule |
| --- | --- |
| What happened in the story? | Record the game, milestone and optional in-game time. Allow a player to add a missed event later and mark estimated dates. |
| What did we know at the time? | Keep an ordered revision history with author, recorded time and before/after values. A late note can appear under Brock without changing the original Brock snapshot. |
| Which version is public? | A live output follows an explicit publication policy. A pinned output keeps the selected revision, template version and asset versions. Scrubbing in the editor does neither. |

Filter the timeline by trainer, game, Pokémon or event. Compare two teams side by side and step through catches, evolutions, losses and badges. Undo appends a correction, checking whether later edits depend on it. **Continue from here** creates a separate run with history through that point and no inherited invitations or live outputs.

### Save, recover and move

Autosave locally after each accepted change. Distinguish **Saving**, **Saved on this device**, **Waiting to sync**, **Synced** and **Save failed**. On a failed write, keep the draft visible, offer retry or export, and avoid claiming durability. Handle a second tab editing the same run with the same revision checks as a collaborator.

A versioned run archive contains the run, history, pinned game definitions, custom assets, styles and source mappings needed to reopen it offline. Exclude credentials, access grants and raw game files by default. Validate the archive before writing, preview migrations and restore as a new copy by default. Support prior Generator exports through explicit format readers and show unmapped fields. A damaged or newer unsupported archive leaves the original intact.

## Game saves, ROM hacks and live memory

Keep three inputs distinct. A **run archive** restores the player's project. A **game save** supplies a snapshot of game data. A **live emulator connection** supplies observations as play continues. A ROM or patch identifies a game build and its data layout. Players can identify a build manually or match it locally by fingerprint.

### Compatibility is per title and revision

Publish separate support levels for manual tracking, encounter data, save import, repeat sync, emulator and live memory, and any game-file export. Name the tested region, revision, file type, emulator and fields covered. Show partial or unknown support explicitly. Cover native saves, emulator containers, save states and custom formats with separate readers where needed. Start read-only. Treat writing a modified game save as a separate product decision with its own validation and backup requirements.

The current [game list](../reference/games.json) has 43 entries including **None** and **Custom**. The [Red data](../reference/red.json) contains nine route entries and two boss entries. The [save references](../reference/saves/) include 12 fixtures across generations 1–3. These are starting materials. A title earns a support claim only after a tested reader exists.

### Custom layout editor

1. Duplicate a profile or start blank. Name the game, revision, platform and data source. Separate file offsets, ROM tables and emulator RAM regions. A number alone is ambiguous.
2. Map named fields such as team count, slot species, level, trainer, badges and boxes. Set region or section, address or pointer path, size, byte order, bit mask, encoding, count, stride and ID lookup. Accept hexadecimal and decimal input.
3. Preview the bytes and decoded values locally against a sample. Show bounds errors, unmapped IDs, invalid counts, stale reads and failed integrity checks before connecting. Use tested decoders for complex formats such as the [sectioned Gen 3 saves](../reference/saves/gen3.md).
4. Save, version, import and export a declarative profile independently of the player's data. Share a profile without bundling ROMs, saves or executable scripts. A local emulator adapter reads only the regions the player selected. Provide pause, disconnect and a visible connection indicator.

### Reconcile observations

Detect or ask for the profile, validate the input, then preview additions, matches, changes and unknowns. Match on reliable game identity when available. Ask about ambiguous individuals and remember confirmed matches for that source. Never identify a Pokémon by slot, nickname or species alone.

Allow automatic updates for selected fields such as level. Keep player-authored overrides, private notes and run decisions. Flag a missing Pokémon, zero HP, an older save or an unexpected trainer for review. A single observation cannot establish a Nuzlocke death. Accept a reviewed batch atomically, record its source and support undo. Repeated identical inputs add no events. A failed read leaves the last good run available.

## Studio, images and streaming

See the [streaming plan and storyboard](streaming.md) for the local OBS workflow, theme controls, spoiler rules and verification steps.

Design once against a selected team, checkpoint or trainer. Use the same rendering rules for preview, exported images and live scenes. Keep the editor controls outside the output.

The [rendering engine](image-rendering.md) uses WebGPU for previews, with WebGL 2 and Canvas 2D fallbacks. It exports PNGs with Canvas 2D in a worker when available. Check visual quality, export timing and collaboration latency together before shipping Studio.

| Need | Player controls |
| --- | --- |
| Compose | Start with a preset or an empty canvas. Add team cards, boxes, memorials, trainers, badges, route lists, counters, captions and custom images. Bind fields or enter static text. |
| Style | Resize, align, snap, group, layer, lock and hide elements. Set typography, colors, borders, backgrounds, spacing, artwork, cropping and per-Pokémon overrides. Save reusable themes and undo design edits independently. |
| Publish a still | Pick a moment, dimensions, scale, transparency and visible fields. Preview missing assets and overflow. Download a PNG, copy it or publish a revocable view link. Include a text summary for accessibility. |
| Go live | Create separate transparent browser sources for OBS or another broadcaster. Set output dimensions, scene variants, animation, event alerts, delay and spoiler filters. Provide a test scene, clean preview, manual reveal, freeze, hide and resume. |
| Stay live | Show connection health and last update in the control panel. On reconnect, restore the last permitted scene and catch up without replaying alerts. Keep each source pinned to its run even when the editor switches runs. |

Apply visibility and delay **before** data reaches viewers. A hidden field must be absent from viewer responses. Delay the whole scene including counters and alerts, so a badge count cannot spoil a battle. Let a streamer rotate one source link without disturbing others. Offer a local source for a solo broadcast and hosted sources for remote production. Keep export and manual tracking usable without a hosted service.

## Decisions to validate during development

- Should a Soul Link loss automatically apply to both partners? Start with a paired preview and explicit confirmation.
- Should a player be able to write changes back to game files? Start with read-only game input and complete Generator archive round trips.
- Which game builds and emulators matter most beyond the available fixtures? Rank them using real player samples and publish tested coverage for each.
