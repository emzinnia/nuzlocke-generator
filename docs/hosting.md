# Hosting

The editor runs in two modes.

- **Local** (the default). `npm run dev` or `npm start` serves the editor and the sync service on this machine. Runs live in a SQLite file, `.local/red.sqlite`, or `RUN_DB`. The machine itself owns every run, so the HTTP API, OBS sources and invite management accept only loopback callers.
- **Hosted** (`HOSTED=1`). The public beta at v2.nuzlocke-generator.com runs this way. Nobody is trusted because of their address. Each browser keeps an owner key and sees only its own runs. Invite links grant single runs to guests. OBS sources are unavailable. See [Shared runs](api.md#shared-runs).

## Environment

| Variable | Where | Meaning |
| --- | --- | --- |
| `HOSTED=1` | Server | Turn off the local superuser and require owner keys. |
| `DATABASE_URL` | Server | Postgres connection string. A hosted server stores runs there instead of SQLite. Provided by the Neon integration on Vercel. |
| `KV_URL` | Server | Redis connection string for the relay between instances. Provided by the Upstash integration on Vercel. |
| `VITE_HOSTED=1` | Build | The editor creates an owner key and sends it with every request. |
| `VITE_SHARE_ORIGIN` | Build | Origin used in invite links, if it differs from the page's own origin. |

## Storage

`pg-store.mjs` keeps the same guarantees as the SQLite store in `server.mjs`: one global revision order with no gaps, retry receipts and undo records committed with each edit, and checkpoints every 128 edits per run. Several server instances can share one database. Each write takes a transaction-scoped advisory lock, catches up on edits other instances committed, validates against the result, then commits. Reads catch up first, so an HTTP request never sees state older than its own previous request.

Known limits for the beta:

- All writes are serialized by one lock. That is enough for the beta's traffic. Per-run locks need a different revision scheme.
- Each instance keeps every run in memory and replays the log tail on a cold start.
- Presence from an instance that stops without saying goodbye lingers for up to 45 seconds.

## Relay

Each instance subscribes to one Redis channel (`relay.mjs`). After it commits an edit or revokes an invite, it announces that on the channel. The other instances catch up from Postgres and publish what they learned to their own sockets, so Redis never carries run data and a lost message only delays an update until the next catch-up. Instances also announce who is connected to them, and repeat it every 15 seconds.

## Tests

`npm test` runs against SQLite. To run the server suites against Postgres, set `TEST_DATABASE_URL`, preferably to a direct (unpooled) connection. Each fixture creates its own schema and drops it afterwards. Set `TEST_REDIS_URL` too to test the relay; each test uses its own channel.

```sh
vercel env pull .env.local
set -a; . ./.env.local; set +a
TEST_DATABASE_URL="$DATABASE_URL_UNPOOLED" TEST_REDIS_URL="$KV_URL" node --test --test-timeout=300000 \
  tests/api.test.mjs tests/share.test.mjs tests/publication.test.mjs tests/pg-store.test.mjs tests/relay.test.mjs
```

Running these from far outside us-east-1 is slow, because every query is a round trip.

`tests/hosted.browser.mjs` builds the page with `VITE_HOSTED=1`, serves it with `HOSTED=1` on SQLite, and checks that a browser with no runs goes online and saves its first one.

## Timing trials

`tools/measure.mjs` times the [step 1 collaboration targets](build-order.md#proposed-performance-targets) against a running site. It opens two independent browser profiles on this machine and shares one run between them through an editor invite. Each profile edits its own Pokémon twice a second through the real controls, alternating a new nickname with a level step. Each page notes when a party entry it has never seen reaches the rendered canvas label. That moment, two animation callbacks after the label changes, is an estimate of the frame, not a display trace.

```sh
node tools/measure.mjs --rtt 0     # unshaped
node tools/measure.mjs --rtt 150   # shaped to a 150 ms round trip
node tools/measure.mjs --edits 20 --warmup 2   # quick check
```

Both profiles share this machine's clock. `--rtt` first measures the unshaped round trip with the page's own pings, then delays each socket leg to reach the target. A target below that baseline is reported as unreachable. Each trial creates a run under a new owner key, moves it to Trash when done, and saves the raw timings to `docs/measurements/`. `--viewers` adds read-only profiles that must also receive every edit.
