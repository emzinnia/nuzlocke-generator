# Step 1 timing trials

Results of the [collaboration proof's](../build-order.md#real-time-collaboration-proof) timing trials, run on 2026-12-22 against the hosted beta at v2.nuzlocke-generator.com. **Step 1 stays open.** No edit was lost and every trial converged. The pass rule also requires an edit generator that keeps to schedule. Only the first trial met that rule, and the phone pair, the 40 ms profile and the larger workload are still to run.

## Setup

- **Service:** Vercel Fluid compute in iad1 (Washington, D.C.), Neon Postgres in us-east-1, Upstash Redis relay. Site beta.43 for the first five trials. The sixth spanned the deploy of beta.44, which changed only the empty-library header. The last ran on beta.44.
- **Clients:** two headless Chromium contexts on one MacBook, with independent storage and a shared clock, in California. A phone was not used.
- **Workload:** two editors at two edits per second each, after a 30-second warm-up. Each editor alternated a nickname and a level step on its own Pokémon through the real controls. That gives 1,000 timed edits in each direction per trial.
- **Timing:** from just before the input event to two animation callbacks after the new entry reaches the receiving page's canvas label. This is a frame estimate.
- **Reproduce:** `node tools/measure.mjs --rtt 0` or `--rtt 150`. See [hosting](../hosting.md#timing-trials).

## Results

Each cell gives the A→B direction first, then B→A. Values are in milliseconds.

| Trial | Profile | Median socket RTT | Late inputs | Missing | Local p95 / p99 | Remote p50 / p95 / p99 | Remote max | Valid |
| --- | --- | ---: | ---: | ---: | --- | --- | --- | --- |
| 1 | Unshaped | 96 | 0 · 0 | 0 · 0 | 18 / 19 · 18 / 19 | 140 / 292 / 361 · 140 / 291 / 361 | 782 · 902 | Yes |
| 2 | Unshaped | 100 | 15 · 18 | 16 · 1 | 93 / 209 · 103 / 197 | 146 / 448 / 788 · 143 / 656 / 1957 | 1143 · 3509 | No: internet outage |
| 3 | Unshaped | 99 | 12 · 12 | 0 · 0 | 75 / 103 · 75 / 111 | 183 / 306 / 608 · 179 / 303 / 578 | 879 · 1089 | No: generator late |
| 4 | Unshaped | 100 | 32 · 45 | 0 · 0 | 108 / 181 · 107 / 218 | 203 / 460 / 836 · 202 / 430 / 756 | 1212 · 1122 | No: generator late |
| 5 | 150 ms | 109 | 6 · 4 | 0 · 0 | 42 / 60 · 36 / 62 | 177 / 258 / 433 · 172 / 298 / 658 | 781 · 1019 | No: generator late, under target RTT |
| 6 | 150 ms | 141 | 27 · 24 | 0 · 0 | 68 / 96 · 76 / 111 | 255 / 406 / 682 · 258 / 396 / 500 | 1009 · 790 | No: generator late, deploy mid-trial |
| 7 | 150 ms | 112 | 23 · 20 | 0 · 0 | 76 / 203 · 71 / 147 | 198 / 358 / 783 · 204 / 356 / 782 | 2425 · 2163 | No: generator late, under target RTT |

"Late inputs" counts scheduled edits that started more than 50 ms behind schedule. Trial 2's missing entries are intermediate values that the receiving page skipped when it caught up from a snapshot after reconnecting. Both pages still ended on the same final state.

## What this shows

- **Correctness held.** All 13,477 timed edits were accepted. Apart from trial 2's reconnect, every one rendered on the other page. Both pages finished every trial on the same revision and roster.
- **Local feedback meets the target when the machine is idle.** In trial 1, p99 was 19 ms against a 100 ms limit. In trials 3–7, local feedback slowed as much as remote, and the generator fell behind. Local feedback involves no network, so the slowdown came from load on the laptop, not from the service. The trials ran on the same machine that was doing other work.
- **The other screen updates in about one round trip at the median.** In trial 1, the median remote time of 140 ms almost equals the measured round trip, so the service adds little at the median. The 95th percentile is about 2× and the 99th about 2.5×, so tail delays need investigating before the 40 ms profile can pass. Likely causes are the single Postgres write lock and the relay's extra catch-up query.
- **Trial 1 met the slower-link targets on a 96–138 ms link,** with p95 at 292 ms and p99 at 361 ms against limits of 350 and 600. It wasn't shaped to exactly 150 ms, so it supports but doesn't prove the 150 ms profile.

## Still required

1. **Rerun on a quiet machine,** or on a small cloud VM, so the generator keeps time. Shape against a baseline measured over the whole trial, not 15 seconds, so the target round trip is met.
2. **The 40 ms profile** needs clients within about 40 ms of iad1, for example a VM on the US East Coast. It can't be run from California.
3. **A phone as one of the timed pair.** That needs the phone's clock calibrated against the laptop's, with an error bound well under the 150 ms limit. One option is to have both devices exchange pings through the service before and after each trial, and record the offset and its error.
4. **The four-editor, eight-viewer workload.** The harness supports viewers. Extra editors are still to add.
5. **A short screen recording** of concurrent edits and a reconnect.
6. **Find the tail latency source** before trying the 40 ms profile. Add server-side timings for each stage of a write: lock, catch-up, insert, commit and relay.

The JSON files in this folder hold every input's timestamp and its local and remote times.
