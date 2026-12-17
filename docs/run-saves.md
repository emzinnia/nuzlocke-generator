# Saving a run together

**Proposal for the [collaboration proof](build-order.md#real-time-collaboration-proof).** The [local write experiment](save-writes.md) is complete. The [local prototype](../README.md#try-the-shared-team) uses a single SQLite log and one six-member IndexedDB snapshot with a pending queue. Multi-run storage, access control and the two-device proof remain open.

When I raise Pip from level 3 to 4, I should see 4 immediately. If I close the tab after the local save, I should get 4 back even offline. If my partner renames Pip at the same time, we should both end up with the new name and level. The app must tell us when an edit is still on one device.

## What we save

Use one stable ID per run, playthrough and individual Pokémon. A playthrough identifies a trainer and game within a run. The individual keeps its ID when it evolves, moves or changes owners. Every write captures the run ID when the player acts. Switching tabs or opening another run cannot redirect it.

| Record | Contents and boundaries |
| --- | --- |
| Current run | Title, attempt lineage, rules and exceptions, trainer and game versions, objectives, status and last confirmed revision. Keep the last local queue sequence separate. |
| Run records | Pokémon keyed by ID, named boxes, ordered slots, encounters, eligibility, badges and linked partners. A slot holds one individual and an individual occupies at most one slot. Keep placement, death under the rules and appearance in a memorial independent. |
| Accepted changes | One entry per revision with operation ID, author, source, recorded time and versioned before/after changes. Keep story time separate. Store the result of an accepted import so replay needs no parser or raw file. |
| Pending work | Per-account, per-run queue ordered by local sequence. Keep the original intent, field versions and dependencies, including a prior pending edit to the same field. Local drafts, conflicts and rejected changes stay outside confirmed state. |
| Large or private material | Store immutable art and pinned game definitions once by content hash. Keep private annotations and raw imports local by default. Exclude private values from shared changes, including history and error details. Keep selection, zoom, cursors and presence out of history. |

A Route 1 catch creates the individual, consumes the encounter and assigns a slot in one transaction. A miss consumes the encounter alone. A loss keeps the encounter used. A move checks both slots and the Pokémon's current placement. A swap changes both occupants together. Derive party and box lists from placement to avoid conflicting copies.

## One edit, two persistence paths

Send explicit actions such as `setLevel`, `rename` and `move`. The same validation rules apply to solo edits, shared edits and reviewed imports. For example, this request changes one field. IDs are shortened for readability.

```json
{
  "version": 1,
  "runId": "red-3",
  "operationId": "edit-817",
  "baseRevision": 41,
  "kind": "setLevel",
  "pokemonId": "pip-01",
  "expectedLevelRevision": 36,
  "level": 4
}
```

1. **Show the edit.** Validate it against the visible state, apply it in memory and mark it **Saving**. Keep a text draft while typing and commit a rename on Enter or blur. Persist unfinished drafts privately for recovery. Dropping a card commits one move. Never wait for a long autosave timer before sending a completed action.
2. **Solo.** Use a versioned IndexedDB database. In one read/write transaction, read the latest run head and touched records, check versions, update those records, append the change and advance the head. Show **Saved on this device** on [transaction completion](https://developer.mozilla.org/en-US/docs/Web/API/IDBTransaction/complete_event). Ask for [strict durability](https://developer.mozilla.org/en-US/docs/Web/API/IDBDatabase/transaction) for player edits. Notify other tabs after commit. Tabs reread from their own last revision on focus, missed notifications or a stale write.
3. **Shared.** In one local transaction append the action to the pending queue and advance its local sequence. Show **Waiting to sync**. Render confirmed records plus pending edits. Send immediately after local commit over a persistent WebSocket. A local sequence never becomes a server revision. On reload reconstruct the same view before reconnecting.
4. **Confirm.** Apply consecutive accepted revisions to the local confirmed records and history. Remove matching pending IDs and advance the confirmed head in that same transaction. Reapply remaining compatible drafts. Show **Synced** only when caught up with no outstanding changes. A conflict needs a choice. If a dependent edit loses its prerequisite, pause it too.

On a failed local transaction, show **Save failed**, hold the draft in memory, offer retry and download, and leave the previous commit intact. Do not send unrecorded actions. If a server commit already succeeded, retry local catch-up by ID. Never promise an unsaved draft will survive closing the tab. Offer persistent browser storage and portable backups because [browser storage can be evicted](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria).

## How the service decides

Start with one WebSocket service and PostgreSQL. Keep local play independent. When a solo owner opts into sharing, pause edits briefly and preview the fields to share. Initialize a new shared history from an approved snapshot in one idempotent request. Keep the original private history locally and link the two at that checkpoint. Resume solo if publication fails. Never publish old notes by inviting a teammate.

- **Order and authority.** Authenticate the session, validate the socket origin and check [permissions on each message](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html). Derive the actor from the session. In a transaction, [lock the run row](https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-ROWS), recheck membership and field scope, then look up the operation. Serialize permission changes under the same lock. An authorized retry with the same ID, actor and payload receives the original receipt. Reject reuse with different contents.
- **Commit once.** Check every affected field and invariant against current data. Write changed rows, the next run revision and the accepted change together. Enforce unique keys on `(runId, operationId)` and `(runId, revision)`. Send receipts and authorized updates only after commit. Use the committed log to resume delivery after a crash between commit and broadcast. Keep presence ephemeral.
- **Recover.** Subscribe from the last confirmed revision and buffer new arrivals while catching up. Ignore duplicates. Fill gaps from the log or a consistent checkpoint and its tail. Retry unresolved requests in dependency order with their original IDs. A lost acknowledgement cannot apply the same catch twice. Recheck access before catch-up, replay and delivery. Stop revoked subscriptions and keep the author's unaccepted text available as a private draft.
- **Limit what leaves the service.** Editors in the first proof share the same permitted run fields. Viewers get a filtered read model, never the raw operation log. Give a restricted or delayed feed its own sequence so excluded changes do not cause gaps or reveal activity. Rebuild that feed after access changes. Public outputs use confirmed, permitted data only.

| Concurrent actions | Expected outcome |
| --- | --- |
| Pip's nickname changed at revision 42, then the example arrives | Accept level 4 at 43 if the level still has version 36. Preserve the nickname. A stale run revision alone cannot reject this edit. |
| Two different nicknames from the same field version | Keep the first confirmed value. Show both proposals and authors to authorized editors. Resolve with a new checked rename. If the current value already equals the request, acknowledge a no-op. |
| Two players fill slot six | One move commits. The second leaves its source untouched and offers another slot or an explicit swap. Moving an ineligible Pokémon into the party requires a recorded exception. |
| A player edits offline twice, then reconnects | Settle the first operation before sending the dependent one. Use its accepted field version. If another player intervened, surface the conflict. Never blindly replace a precondition with the latest version. |

## Recovery and portability

Open current records directly. Use versioned checkpoints for history and catch-up, starting with a checkpoint at creation and testing an interval of 100 accepted changes. Build checkpoints off the edit path at a specific revision. Retain history for pinned moments. Undo submits a checked correction. Branching creates a new run without inherited invitations or live outputs.

Export a versioned archive containing a manifest, confirmed revision, records, history, definitions, custom assets, styles and source mappings. Include the owner's private data only in a private backup. Store pending work separately and label it unconfirmed. Exclude credentials, access grants and raw game files by default. Verify schema, hashes, references and slot uniqueness in staging before restoring a new private copy. Migrate older Generator exports with a preview. Game saves are read-only observations. An older save cannot silently undo a death or a manual override.

## First implementation and decision

Prove just six teammates, an owner, editor and viewer, a second isolated run, presence, level, nickname, move and reconnect. Test duplicate requests, same-field conflicts, failed storage, two tabs, revocation, process restart and fresh-profile recovery before expanding the library. Track input, local transaction completion, server commit and peer paint separately by operation ID. Repeat under large-roster and PNG-export load.

Keep the [existing test protocol](build-order.md#how-to-measure). The p95 targets are 50 ms to local feedback and 150 ms to peer display at 40 ms round-trip time per client, rising to 350 ms at 150 ms round-trip time. A missing edit fails the trial. The local benchmark covers only one part of that path.
