# Building Nuzlocke Generator v2

[Product blueprint](product-blueprint.md) · [Current project state](../README.md)

This is a proposed sequence. No milestone is complete yet. Each one ends with a demonstration using a real run. A milestone may span several Conventional Commits, each covering one coherent change and its tests.

**First playable target** — Create two runs, log a catch in one, close the browser, reopen the right team, correct a mistake and recover both runs from backups. No account, emulator or network required after the app loads.

## Build order

| Step | Player outcome | Demonstration required to finish |
| --- | --- | --- |
| 1. Keep a run | Create, switch, edit, save and restore independent runs. | Complete the [first playable scenario](#first-playable-scenario) on desktop and phone. |
| 2. Track a game | Follow a run through encounters, boxes, bosses, losses and completion. | In Red, log a missed route, record a gift exception, earn Boulder, evolve a teammate and record a loss. Verify encounter counts, team, memorial and badge history. Start another attempt without changing the first. |
| 3. Revisit a moment | Review the timeline, compare teams, correct a decision or branch from a checkpoint. | View the team before and after a loss. Add a late note. Reopen the original pinned team unchanged. Branch before the loss and finish both attempts differently. |
| 4. Share a result | Create a styled card from the current team or a past revision. | Export opaque and transparent PNGs at requested sizes. Reopen a saved theme on another run. Confirm private fields are absent, long names fit and missing assets produce actionable feedback. |
| 5. Broadcast locally | Put a live team, badges and memorial on stream without sharing editing access. | Open two browser sources in OBS. Delay one and freeze the other. Record a loss, switch runs in the editor, disconnect, reconnect and resume. Verify reveal timing and exactly one eligible alert per scene. |
| 6. Read game saves | Populate a run and reconcile later saves without losing manual decisions. | Run the [save verification plan](#save-verification-plan). Demonstrate an older save, two similar Pokémon, manual overrides and an interrupted import. Reimporting an identical file produces no changes. |
| 7. Connect a ROM hack | Define a custom game and layout, inspect a sample, then follow a live emulator session. | Change a field location in a test build, recover it with a cloned profile and round-trip that profile. Disconnect mid-read. Verify the last valid party remains and a bad address cannot change the run. |
| 8. Play together | Invite collaborators, manage roles and work concurrently across devices and games. | Complete the [shared session](#shared-session) with two editors, a designer and a viewer. Recover an offline edit and revoke a member during reconnect. |
| 9. Produce a shared stream | Publish hosted overlays and stills with separate audience controls. | A remote producer changes the scene while a player logs a loss. Verify the delayed viewer receives no early fields or alerts. Rotate one link, check the old link stops updating and keep the other scene live. |

The numbers give the recommended default order for one team. The dependencies below allow independent work without deferring the hard questions until the end.

- **During step 1**, exercise two simultaneous writers against the run model and try a read-only save sample against the proposed Pokémon fields. This tests identity, missing values and conflicts before the editor grows.
- **After step 2**, save readers and shared editing can progress independently of the design tools. The game model and edit rules are the common dependency. Validate two-device sync early if collaboration is the primary launch audience.
- **After step 3**, build a single team-card renderer for stills and overlays. Prove it can render a past revision with selected fields before building the full layout editor.
- **After steps 5 and 8**, combine remote collaboration and broadcast controls. Keep the solo tracker, local export and local overlay independent of hosted availability.
- **Throughout development**, expand game coverage one tested profile at a time. Track remaining editions, languages, hacks, save containers and emulators in a compatibility table. One successful generation never completes the save roadmap.

## First playable scenario

Start with a local library, a team list and one Pokémon editor. Use text and existing artwork. Defer accounts, a full Pokédex, a canvas editor and emulator setup. Preserve the information those later features will need.

| Unit of change | Pass condition |
| --- | --- |
| Run identity and revisions | Two new runs using the same game and trainer have distinct IDs. A change names its run and actor. Repeating the operation has no second effect. Replaying accepted changes reproduces the team. |
| Local persistence and recovery | Save each accepted operation, current state and revision together. Reload after every action. A failed write leaves the last saved version intact and the pending edit recoverable. |
| Library and switching | Create **Red A** and **Red B**, open both and switch rapidly while editing A. B stays empty. Rename, archive and reopen B without touching A. |
| Capture and edit | In A, record Pip, a level 3 Pidgey on Route 1. Change her level, move her to a box and undo the move. Confirm one Pokémon, one used encounter and the expected party after a reload. |
| Portable backup | Export both runs separately. Restore each in a clean browser profile. Compare teams, rules, trainer, encounters, custom fields and history. Reject a truncated archive before writing anything. |
| Concurrent edits | Open A in two tabs. Rename Pip in one and update her level in the other. Keep both. Then try different nicknames from the same revision and surface the conflict. |

For the initial local implementation, use a versioned IndexedDB store behind a small persistence interface. Assign IDs before the first write. Keep the active selection per tab. Store a change's intended fields and prior values so independent edits can merge while competing edits remain visible. Leave the UI framework and hosted sync technology open.

**Milestone exit** — A new player can complete the scenario using the visible controls. Run automated replay, persistence, failure and migration checks. Exercise keyboard navigation and touch layouts, including a narrow phone. Test a reload offline after initial setup and a clean-profile restore. Do not advertise device sync based on a two-tab test.

## Save verification plan

Start with three independent paths into the same tracker.

| Input | First proof | Failure to catch |
| --- | --- | --- |
| Generator archive | Round-trip the new format, then migrate a representative prior export into a separate run. | Dropping a custom field, asset or relationship, or overwriting an existing run on import |
| Game save | Use [Blue](../reference/saves/blue.sav) first. Expand to the remaining [fixtures](../reference/saves/) and new samples with known contents. | Incorrect title detection, trainer data, play time, empty slots, box order or duplicated individuals |
| Live memory | Replay a controlled sequence of emulator observations before connecting a supported emulator. | Treating a temporary zero, partial read, rollback or disconnect as a permanent loss |

For each reader, record the exact build and file type, supported fields, expected results verified independently of the reader, and known omissions. Test valid, empty, duplicate, truncated, corrupt and mismatched inputs. Compare the party and boxes before checking convenience fields. Verify no input bytes are modified and raw files stay local by default.

Use [Gold](../reference/saves/gold.sav) and [Crystal](../reference/saves/crystal.sav) to test distinct layouts within one generation. Use [Emerald](../reference/saves/emerald.sav) and [FireRed](../reference/saves/firered.sav) to exercise section selection and game-specific fields. Use controlled variants for invalid sections and recovery. Clearly label constructed samples. Test unsupported cases explicitly and keep manual entry available.

## Shared session

1. The owner invites a partner to a Soul Link run. Give each trainer their own game, team, route progress and input source. Link two catches and preview a paired loss before confirming it.
2. The partner goes offline and moves a teammate. The owner edits a different field. Reconnect, deliver a duplicate operation and compare accepted state on both devices. Repeat with competing claims to the same slot.
3. A designer changes the memorial layout but cannot change the roster. A commenter leaves a note on the loss. Check a viewer's actual responses for private fields and unrevealed events. Attempt each forbidden action directly against the service.
4. Revoke a disconnected editor before they return. Their pending work remains recoverable privately. Confirm no new changes reach them and no queued edit is accepted.
5. Run the [Pip session](product-blueprint.md#one-session-that-exercises-the-design) across a browser, a restored archive and a live overlay. Compare the pinned portrait, current team, delayed output and history at each transition.

## Release checks

Keep separate evidence for local play, import compatibility, collaboration and live production. For every release, record the exact versions tested, the steps exercised and any unsupported cases. A working manual tracker can ship before every emulator is supported. Describe each capability according to what a player can actually complete.
