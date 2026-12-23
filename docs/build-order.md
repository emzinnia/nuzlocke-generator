# Building Nuzlocke Generator v2

[Product blueprint](product-blueprint.md) · [Current project state](../README.md)

This is a proposed sequence. No milestone is complete yet. Each one ends with a demonstration using a real run. A milestone may span several Conventional Commits, each covering one coherent change and its tests.

**Step 1 is a go/no-go decision.** Can two people edit the same team at once and see each other's changes fast enough to play together? Prove that on separate devices before building the library, game tracker or design tools. The [collaboration test](#real-time-collaboration-proof) defines the proposed targets. The [local prototype](../README.md#try-the-shared-team) has a two-profile Chromium timing check. Separate-device measurements are outstanding. The first hosted trials, two profiles on one laptop, are in [measurements](measurements/README.md).

**Step 2 is image export.** In v1, image downloads are the largest source of open bugs: clipped or blurry exports, downloads that never finish, and custom images that break them. Shareable images are why most people use the generator, so export comes immediately after the collaboration proof, ahead of the library and tracker. It starts with the current team. Rendering past revisions and reusing themes on another run follow once the library and timeline exist.

## Build order

| Step | Player outcome | Demonstration required to finish |
| --- | --- | --- |
| 1. Prove real-time collaboration | Two players join one run, see who's present and edit the same team. | Pass the [latency and correctness checks](#real-time-collaboration-proof) on separate devices. Save the report with the tested revision. |
| 2. Share a result | Create a styled card from the current team and download exactly what the preview shows. | Verify the [renderer targets](image-rendering.md#how-to-decide) on desktop Chromium, Firefox, Safari and a phone. Export opaque and transparent PNGs at requested sizes, including 2×. Text stays sharp after upload to Reddit or Discord. Nothing is clipped. Confirm private fields are absent, long names fit, and a custom image from a blocked or external host either renders or is reported by name with a fix. Edit the shared team from step 1 during a large export and keep its latency targets. |
| 3. Keep multiple runs | Create, switch, edit, save, back up and restore independent runs. | Complete the [library and recovery scenario](#library-and-recovery) on desktop and phone. Keep the first shared run live while switching to a private one. Import a large, damaged v1 save without losing data. |
| 4. Track a game | Follow a run through encounters, boxes, bosses, losses and completion. | In Red, log a missed route, record a gift exception, earn Boulder, evolve a teammate and record a loss. Verify encounter counts, team, memorial and badge history. Start another attempt without changing the first. |
| 5. Revisit a moment | Review the timeline, compare teams, correct a decision or branch from a checkpoint. | View the team before and after a loss. Add a late note. Reopen the original pinned team unchanged. Branch before the loss and finish both attempts differently. Export a card from the past revision and reopen a saved theme on another run. |
| 6. Expand collaboration | Run a Soul Link across games, manage fine-grained roles and collaborate on designs. | Complete the [expanded shared session](#expanded-shared-session) with two editors, a designer, a commenter and a viewer. Repeat the step 1 tests with a full run. |
| 7. [Broadcast locally](streaming.md) | Put a live team, badges and memorial on stream without sharing editing access. | Open two browser sources in OBS. Verify [frame timing and visual quality](image-rendering.md#how-to-decide) on the target setup. Delay one and freeze the other. Record a loss, switch runs in the editor, disconnect, reconnect and resume. Verify reveal timing and exactly one eligible alert per scene. |
| 8. Read game saves | Populate a run and reconcile later saves without losing manual decisions. | Run the [save verification plan](#save-verification-plan). Demonstrate an older save, two similar Pokémon, manual overrides and an interrupted import. Reimporting an identical file produces no changes. |
| 9. Connect a ROM hack | Define a custom game and layout, inspect a sample, then follow a live emulator session. | Change a field location in a test build, recover it with a cloned profile and round-trip that profile. Disconnect mid-read. Verify the last valid party remains and a bad address cannot change the run. |
| 10. Produce a shared stream | Publish hosted overlays and stills with separate audience controls. | A remote producer changes the scene while a player logs a loss. Verify the delayed viewer receives no early fields or alerts. Rotate one link, check the old link stops updating and keep the other scene live. |

Every new shared action must pass the same correctness checks. Repeat the timing tests as the run grows, especially after adding history, imports, custom artwork and live outputs. Keep local tracking and local exports usable when the service is unavailable.

## Real-time collaboration proof

**Decision to make** — Keep the proposed sync design, revise it or replace it. A demo on one laptop can help debug it. The decision requires two independent devices using the actual sync service and visible editor controls.

The [save and sync proposal](run-saves.md) describes how to commit edits and recover pending changes. [Local write timings](save-writes.md) cover storage alone.

### Smallest working session

1. Seed one shared Red run with a six-member team including Pip, a level 3 Pidgey. An owner invites an editor. Both see the other person's presence, the same roster and whether their changes are pending or confirmed.
2. On one device raise Pip to level 4. On the other rename her at the same time. Both screens must show both changes without a refresh. Repeat in both directions. Move a teammate to a box so the test also covers an action that changes several fields together.
3. Send each change through the same path planned for the product. Show immediate local feedback, authorize and persist the operation once on the service, assign a revision, then deliver it to peers. After a restart, a fresh client must recover the last confirmed team.
4. Include a read-only participant and a second, unrelated run to check access boundaries. Defer the library, complete role editor, full game catalog and production styling. Extend roles and linked teams in the [expanded shared session](#expanded-shared-session).

### Proposed performance targets

Measure from the initiating browser's input event through the first frame showing the correct value. Include any debounce, batching, network, validation, persistence and rendering time. Measure local feedback and confirmed remote display separately. A fast acknowledgement alone cannot pass.

| Measurement | Conditions | 95th percentile | 99th percentile |
| --- | --- | ---: | ---: |
| Local feedback | Both network profiles, both workloads | ≤ 50 ms | ≤ 100 ms |
| Teammate sees the edit | Each client has 40 ms round-trip time to the service | ≤ 150 ms | ≤ 250 ms |
| Teammate sees the edit on a slower link | Each client has 150 ms round-trip time to the service | ≤ 350 ms | ≤ 600 ms |

For example, in a set of 1,000 remote edits on the 40 ms profile, at least 950 must appear within 150 ms and at least 990 within 250 ms. **Every accepted edit must arrive.** A missing update fails the run even if the measured percentiles look good.

### How to measure

- Use a production build on a laptop and a phone, each in the foreground with independent storage. Run the sync service on a separate host. Measure the actual round-trip times. Shape the links to the two target profiles and document observed values, jitter and loss. Keep a separate unshaped run as a reality check.
- Run a pair of active editors, then repeat with four editors and eight read-only viewers on the same run. Extra clients may be automated. Keep the laptop and phone as the timed pair. Each editor makes two changes per second on a fixed schedule even when the service slows down. Alternate nickname, level and placement changes on separate team members. Use distinct values so stale frames cannot pass. Test intentional conflicts separately.
- Warm up for 30 seconds. Collect at least 1,000 timed edits **in each direction** per workload and network profile. Repeat three times. Check each direction and repetition independently. Log scheduled, attempted, accepted, rejected and rendered counts. Every scheduled non-conflicting edit must succeed. Keep timeouts and missed frames in the report. A generator that falls behind invalidates the trial.
- Match input, server commit and receiving frame by operation ID and revision. Use a common timebase or calibrate device clocks before and after each trial, recording the error bound. Include timing uncertainty in the pass decision. If a measurement could cross the limit, rerun with better precision.
- Verify the changed value is visible in the rendered control. Record the first following paint using browser traces and cross-check a sample with a high-frame-rate recording of both screens. Label frame-callback estimates as estimates. Keep transport timings for diagnosing slow runs.

### Correctness and recovery

| Test | Required result |
| --- | --- |
| Competing edits | Two simultaneous renames show both choices. Two players claiming one slot cannot create a duplicate or lose a teammate. After resolution, both clients and a new reader agree on the same revision and roster. |
| Retries and reordering | Interrupt an acknowledgement, retry the same operation and deliver updates out of order. Each accepted change has exactly one effect and one history entry. A revision gap triggers catch-up. |
| Disconnect | On the 40 ms profile, disconnect one editor for ten seconds. Queue one local edit and make 20 independent remote changes. Within two seconds of restoring connectivity, both screens agree, the queue is empty and the rejoining player is present. Repeat ten times. |
| Authorization | Attempt an edit as a viewer and reconnect a revoked editor with pending changes. Neither may write. No updates reach the unrelated run or revoked client. The rejected editor can recover their own draft privately. |
| Durability | Restart the service after confirmation, then join from an empty browser profile. All accepted edits survive. Compare revision, roster and history against the recorded operations. |

**Evidence required to proceed** — Save the reproduction command, build revision, devices, browsers, service configuration, network measurements, raw timings and correctness results. Report the median, 95th and 99th percentiles, maximum and failures per trial. Include a short recording of concurrent edits and reconnect. If a required trial fails or lacks evidence, keep step 1 open, fix the cause and repeat it before expanding scope.

## Library and recovery

With the shared editor proven, add a local library and portable backups. Use the same operations and conflict rules for solo and shared runs. Players can complete the solo flow without an account, emulator or network after setup.

| Unit of change | Pass condition |
| --- | --- |
| Run identity and revisions | Two new runs using the same game and trainer have distinct IDs. A change names its run and actor. Repeating the operation has no second effect. Replaying accepted changes reproduces the team. |
| Local persistence and recovery | Save each accepted operation, current state and revision together. Reload after every action. A failed write leaves the last saved version intact and the pending edit recoverable. |
| Library and switching | Create **Red A** and **Red B**, open both and switch rapidly while editing A. B stays empty. Rename, archive and reopen B without touching A. |
| Capture and edit | In A, record Pip, a level 3 Pidgey on Route 1. Change her level, move her to a box and undo the move. Confirm one Pokémon, one used encounter and the expected party after a reload. |
| Portable backup | Export both runs separately. Restore each in a clean browser profile. Compare teams, rules, trainer, encounters, custom fields and history. Reject a truncated archive before writing anything. |
| Automatic backups | Keep rolling local snapshots of each run without the player asking. Corrupt A's current state, reload and restore the latest snapshot from the visible controls. Snapshots respect a storage budget and the oldest are pruned first. |
| Storage durability | Request [persistent storage](https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/persist) and show whether it was granted. Fill storage to its quota. The failed write shows **Save failed**, leaves the last saved version intact and offers an export. Nothing is silently reset, and no size limit like v1's ~5 MB ceiling remains. |
| v1 migration | Import a large v1 export and one with missing or malformed slices, matching the v1 reports of wiped saves (#915, #990). Every run imports as a separate copy in its original order. Unmapped fields are listed. The source file is never modified. |
| Concurrent edits | Open A in two tabs. Rename Pip in one and update her level in the other. Keep both. Then try different nicknames from the same revision and surface the conflict. |

For the initial local implementation, use a versioned IndexedDB store behind a small persistence interface. Assign IDs before the first write. Keep the active selection per tab. Store a change's intended fields and prior values so independent edits can merge while competing edits remain visible. Run the step 1 tests again with persistent client storage enabled.

**Milestone exit** — A new player can complete the scenario using the visible controls. Run automated replay, persistence, failure and migration checks. Exercise keyboard navigation and touch layouts, including a narrow phone. Test a reload offline after initial setup and a clean-profile restore. Verify that private edits stay local while a second device continues editing the shared run.

## Save verification plan

Start with three independent paths into the same tracker.

| Input | First proof | Failure to catch |
| --- | --- | --- |
| Generator archive | Round-trip the new format, then migrate a representative prior export into a separate run. | Dropping a custom field, asset or relationship, or overwriting an existing run on import |
| Game save | Use [Blue](../reference/saves/blue.sav) first. Expand to the remaining [fixtures](../reference/saves/) and new samples with known contents. | Incorrect title detection, trainer data, play time, empty slots, box order or duplicated individuals |
| Live memory | Replay a controlled sequence of emulator observations before connecting a supported emulator. | Treating a temporary zero, partial read, rollback or disconnect as a permanent loss |

For each reader, record the exact build and file type, supported fields, expected results verified independently of the reader, and known omissions. Test valid, empty, duplicate, truncated, corrupt and mismatched inputs. Compare the party and boxes before checking convenience fields. Verify no input bytes are modified and raw files stay local by default.

Use [Gold](../reference/saves/gold.sav) and [Crystal](../reference/saves/crystal.sav) to test distinct layouts within one generation. Use [Emerald](../reference/saves/emerald.sav) and [FireRed](../reference/saves/firered.sav) to exercise section selection and game-specific fields. Use controlled variants for invalid sections and recovery. Clearly label constructed samples. Test unsupported cases explicitly and keep manual entry available.

## Expanded shared session

1. The owner invites a partner to a Soul Link run. Give each trainer their own game, team, route progress and input source. Link two catches and preview a paired loss before confirming it.
2. The partner goes offline and moves a teammate. The owner edits a different field. Reconnect, deliver a duplicate operation and compare accepted state on both devices. Repeat with competing claims to the same slot.
3. A designer changes the memorial layout but cannot change the roster. A commenter leaves a note on the loss. Check a viewer's actual responses for private fields and unrevealed events. Attempt each forbidden action directly against the service.
4. Revoke a disconnected editor before they return. Their pending work remains recoverable privately. Confirm no new changes reach them and no queued edit is accepted.

## End-to-end release rehearsal

After step 10, run the [Pip session](product-blueprint.md#one-session-that-exercises-the-design) across a browser, a restored archive and a live overlay. Compare the pinned portrait, current team, delayed output and history at each transition.

## Release checks

Keep separate evidence for local play, import compatibility, collaboration and live production. For every release, record the exact versions tested, the steps exercised and any unsupported cases. Require the collaboration report for the release build. A working manual tracker can ship before every emulator is supported. Describe each capability according to what a player can actually complete.
