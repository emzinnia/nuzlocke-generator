# Nuzlocke Generator v2

## API parity

People build agents and apps against this editor. Every user-facing capability that reads, changes, computes, configures or exports data must have a documented programmatic equivalent in the same unit of work. Cosmetic changes and purely visual navigation need no new endpoint.

- Expose shared run data and operations over `/api/v1` in `http-api.mjs`. Keep the route index, `src/api.ts` command inventory, catalogs and `api/client.mjs` in sync. Extend `window.nuzlocke.v1` in `src/editor-api.ts` for offline workflows, local preferences, theme libraries and rendering.
- Share the underlying implementation. Use the same domain validators, command construction, conflict rules, history, analysis and rendering code for UI and API. Integrations must never need to click controls, scrape the DOM or edit storage.
- Route shared writes through store submission (`server.mjs` for SQLite, `pg-store.mjs` for Postgres), durable receipts and live publication. Keep both stores' behavior identical. Require current revisions for edits and preserve safe retries, undo, offline queues, reconnection, copy/import/export and older saves. Return detached snapshots. Keep browser-local settings local.
- Preserve existing v1 paths, commands, IDs, meanings and error behavior. Prefer additive changes. For incompatible changes, add a new API version with migration instructions and keep existing clients working. API, app and binary save versions are independent.
- Update `docs/api.md` with executable examples, accepted fields, responses and errors. Include HTTP contract coverage in `tests/api.test.mjs` and browser parity tests in `tests/team.browser.mjs` as applicable. Exercise stale edits, duplicate requests and invalid input for new writes. Verify live UI propagation and offline behavior for shared edits.
- A local server trusts local processes. Keep loopback and origin checks intact. A hosted server (`HOSTED=1`) trusts only owner keys and invite secrets, and must never grant access by address. See `docs/hosting.md`.

## Preview releases

For every user-facing update, bump the app beta once in `package.json` and `package-lock.json` and prepend matching, user-facing notes in `src/releases.ts`. Include these changes in the same commit as the update. Before refreshing the local preview, check for any unversioned changes since the last release. Rebuild and run the release notes browser test. Do not bump again for a rebuild of the same release.

A rebuild updates only the page. The local preview keeps running the server code it started with, and a newer page on an older server can be stuck on "Offline". After rebuilding, compare `release` from `https://v2.nuzlocke-generator.localhost/api/v1` with `package.json`. If they differ, restart the preview: back up `.local/red.sqlite`, stop its `portless v2.nuzlocke-generator` process, then run `npm start`. Confirm the page reads Synced.

## Verification and commits

Use Node 24 and npm 11. Run `npm run typecheck`, `npm test`, `npm run build` and `npm run test:browser` for cross-cutting changes. Use a temporary `RUN_DB` for write tests, separate from the user's live runs. For storage or sync changes, also run the server suites against Postgres with `TEST_DATABASE_URL` (see `docs/hosting.md`). Inspect `git status`, stage explicit paths, review the staged diff and create a focused Conventional Commit per completed unit, including its tests, assets and documentation.

## Shipping

When the user says "ship it" about v2, that is approval to deploy the current work to production now. Do not ask again. Do all of the following:

1. Finish the work: run the checks in Verification and commits, bump the beta if the change is user-facing, and commit everything that belongs to it. If a check fails because of the change, fix it first. Say which failures were already there before the change.
2. Push `v2` to `origin`. Each push deploys production at v2.nuzlocke-generator.com through the Vercel project `nuzlocke-generator-v2`.
3. Monitor the deployment until it is Ready or has failed (`vercel ls nuzlocke-generator-v2`, `vercel inspect <url> --wait`). Use command timeouts, so a hung CLI call cannot stall the wait.
4. Verify the live site. Check that it reports the new beta version, that a fresh browser profile with no runs reaches Synced and saves a run, and that the shipped change works there. Check the runtime logs (`vercel logs`) for new errors. Move any runs the checks create to Trash.
5. If the build or a live check fails, fix it, verify the fix and ship again under the same approval. If production is broken and a fix is not quick, roll back to the previous deployment (`vercel rollback`) and tell the user.
6. Report what shipped (commits, version, deployment URL), what was verified live and anything still open.

The approval covers only that one shipment. It never covers force pushes, other branches (including `master`), environment variables, domains, or deleting data other than test runs. Ask first for any of those.
