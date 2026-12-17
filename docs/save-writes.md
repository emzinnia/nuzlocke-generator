# A single level edit in IndexedDB

On an Apple M4 Max, saving one changed member and its history took **0.5 ms at p95** with a 546-member roster. Saving the entire roster and the same history took **0.9 ms**. Both were quick. With only six members, rewriting the roster was competitive. The reason to prefer individual records is to keep the work bounded as a run grows and avoid overwriting unrelated edits.

## Measurements

Headless Chromium 143.0.7499.4, Playwright 1.57.0 and Node 24.11.0 on macOS. Each row pools three trials of 100 sequential writes after ten warmups per trial. Values are milliseconds, using nearest-rank percentiles. See the [per-trial samples](save-writes.json).

| Members | Write | Median | p95 | p99 | Worst |
| ---: | --- | ---: | ---: | ---: | ---: |
| 6 | Full roster | 0.4 | 0.8 | 1.3 | 1.9 |
| 6 | One member | 0.4 | 1.0 | 2.1 | 3.1 |
| 6 | Pending edit | 0.3 | 0.4 | 0.5 | 0.6 |
| 546 | Full roster | 0.6 | 0.9 | 1.7 | 2.3 |
| 546 | One member | 0.3 | 0.5 | 0.6 | 0.9 |
| 546 | Pending edit | 0.3 | 0.4 | 0.5 | 0.6 |

The [benchmark](../tests/save-writes.mjs) uses a fresh on-disk profile, synthetic records and one writer. Each trial starts with a loaded roster and rotates the order of the three strategies across repetitions. Timing starts before creating a level edit and ends at IndexedDB transaction completion with strict durability requested. Every transaction reads and advances a local sequence and inserts a unique operation. The first two also write current state. **Pending edit** leaves the confirmed roster alone and stores the change for later delivery. It measures only the local queue.

All 18 trials closed and reopened their database, checked the stored level, roster size, sequence and operation count, and replayed the ordered level changes. This checks normal reopening. Power loss, quota failure, competing writers, application validation, images, rendering, network delivery and server confirmation remain untested. The full roster is a synthetic IndexedDB control, not a measurement of v1. Do not use these numbers to sign off on the [two-device proof](build-order.md#real-time-collaboration-proof).

## Reproduce

With dependencies and Playwright Chromium installed, run the following from the v2 worktree. The script uses an isolated temporary profile and intercepts the test page locally.

```sh
node tests/save-writes.mjs > /tmp/save-writes.json
```

Each trial includes raw samples and percentiles. For a pooled percentile, sort all 300 samples for one size and mode, then take the 150th, 285th or 297th value for p50, p95 or p99. The checked-in sample file rounds values to 0.1 ms.
