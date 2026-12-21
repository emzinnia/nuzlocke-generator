# Nuzlocke Generator v2

## API parity

People build agents and apps against this editor. Every user-facing capability that reads, changes, computes, configures or exports data must have a documented programmatic equivalent in the same unit of work. Cosmetic changes and purely visual navigation need no new endpoint.

- Expose shared run data and operations over `/api/v1` in `http-api.mjs`. Keep the route index, `src/api.ts` command inventory, catalogs and `api/client.mjs` in sync. Extend `window.nuzlocke.v1` in `src/editor-api.ts` for offline workflows, local preferences, theme libraries and rendering.
- Share the underlying implementation. Use the same domain validators, command construction, conflict rules, history, analysis and rendering code for UI and API. Integrations must never need to click controls, scrape the DOM or edit storage.
- Route shared writes through `server.mjs` submission, durable SQLite receipts and live publication. Require current revisions for edits and preserve safe retries, undo, offline queues, reconnection, copy/import/export and older saves. Return detached snapshots. Keep browser-local settings local.
- Preserve existing v1 paths, commands, IDs, meanings and error behavior. Prefer additive changes. For incompatible changes, add a new API version with migration instructions and keep existing clients working. API, app and binary save versions are independent.
- Update `docs/api.md` with executable examples, accepted fields, responses and errors. Include HTTP contract coverage in `tests/api.test.mjs` and browser parity tests in `tests/team.browser.mjs` as applicable. Exercise stale edits, duplicate requests and invalid input for new writes. Verify live UI propagation and offline behavior for shared edits.
- This preview trusts local processes. Keep loopback and origin checks intact. Public or multi-user hosting needs a separate access-control design.

## Preview releases

For every user-facing update, bump the app beta once in `package.json` and `package-lock.json` and prepend matching, user-facing notes in `src/releases.ts`. Include these changes in the same commit as the update. Before refreshing the local preview, check for any unversioned changes since the last release. Rebuild and run the release notes browser test. Do not bump again for a rebuild of the same release.

## Verification and commits

Use Node 24 and npm 11. Run `npm run typecheck`, `npm test`, `npm run build` and `npm run test:browser` for cross-cutting changes. Use a temporary `RUN_DB` for write tests, separate from the user's live runs. Inspect `git status`, stage explicit paths, review the staged diff and create a focused Conventional Commit per completed unit, including its tests, assets and documentation.
