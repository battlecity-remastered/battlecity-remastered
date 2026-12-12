# Allocation profile in Blida, 12 December 2026

The baseline is the [CPU frame-time build](CPU-SPIKES-2026-12-12.md). The renderer SHA-256 matches the previous report. The updates affect client bookkeeping only. Model files, scale, camera, lighting, render resolution, simulation steps and radar cadence stay unchanged.

## What changed

- World updates use Map callbacks for large collections. Iterating entries previously created temporary key/value pairs for hundreds of objects every frame.
- Movement prediction reuses the last structure collision snapshot per client. It checks every footprint in order, including in-place moves and shape changes. A changed layout gets a new snapshot so earlier worlds remain valid. Terrain still updates around the player.
- Each radar layer updates its own markers directly by ID. Removing a marker from one layer leaves same-ID markers on other layers alone. Each refresh drops any markers it did not see.
- The hidden lobby processes assignment changes, denials and timeouts while skipping finance, assignment and score list rendering. Reopening reads the current values.

## Allocation sampling

Chrome on Intel UHD (CML GT2), 1280 × 720, four-sample antialiasing and 281 buildings. After loading, stand still for 1.5 seconds, drive north from (4176, 15936) for 6.5 seconds, then wait 1.6 seconds. Use the same local Blida server setup as the previous investigation. The drives include live simulation, with different frame counts and encounters.

Use Chrome DevTools HeapProfiler.startSampling with an 8192-byte interval, including objects collected by both minor and major GC. Sum selfSize across the profile tree and divide by recorded frames. These estimates describe cumulative allocations, including the measuring harness. They do not measure resident memory or a leak.

| Run in order | Frames | Sampled KiB per frame |
| --- | ---: | ---: |
| Baseline A | 476 | 510.6 |
| Updated A | 452 | 407.6 |
| Updated B | 301 | 432.5 |
| Baseline B | 405 | 488.4 |

Pooling by frame gives **500.4 to 417.6 KiB per frame**, a 16.6% reduction. The [largest allocation sites](evidence/allocations/sites.json) are grouped by bundle, function, one-based line, column and estimated bytes. The final row in each group sums the remaining sites. In baseline A, collision collection at line 1 column 30589 contributed 8.5 MB. World updates and removal scans at line 5034 columns 14648 and 12243 contributed another 16.3 MB. Three.js program parameter construction at line 4058 column 2296 remains the largest individual site in all four profiles.

## Garbage collection and frame timing

The [run data](evidence/allocations/runs.json) includes main-thread MinorGC and MajorGC events between the first and last frame markers. Sampling itself adds overhead and stopping the sampler can trigger a collection. Runs C through F below use timing with the heap sampler off. The second group reverses the order after the updated client ran slower in both initial comparisons. Chrome tracing, frame markers and GPU timers remain enabled. GC totals cover the whole drive. Callback and interval statistics use the same combat segment as before, with player Y from 13150 inclusive to 14200 exclusive. FPS uses the mean interval and percentiles use nearest rank.

| Run | Frames overall | Minor GC | Major GC | Total GC | Median draw | Combat p95 callback | Combat FPS |
|---|---:|---:|---:|---:|---:|---:|---:|
| baseC | 398 | 8 | 1 | 31.29 ms | 12.9 ms | 32.5 ms | 33.07 |
| finalC | 465 | 6 | 1 | 30.64 ms | 14.6 ms | 38.6 ms | 30.32 |
| finalD | 313 | 4 | 0 | 15.4 ms | 26.9 ms | 82.5 ms | 19.32 |
| baseD | 339 | 7 | 0 | 24.09 ms | 20.9 ms | 49.8 ms | 24.03 |
| finalE | 431 | 6 | 1 | 42.11 ms | 15.6 ms | 37.5 ms | 30.06 |
| baseE | 385 | 7 | 0 | 19.42 ms | 19.1 ms | 49.1 ms | 24.34 |
| baseF | 471 | 8 | 1 | 20.4 ms | 10.65 ms | 20.1 ms | 36.14 |
| finalF | 425 | 6 | 1 | 43.42 ms | 16.6 ms | 38.5 ms | 28.29 |

Across the four timing runs per build, minor collections fell from 30 in 1,593 frames to 22 in 1,634 frames, or 18.8 to 13.5 per thousand frames. However, the baseline saw two major collections lasting 10–17 ms and the updated client saw three lasting 16–29 ms. Total recorded GC time rose from 95.2 to 131.6 ms. Only one of the five major events started inside the matched combat window, in baseline F. The gcPlayerY array gives the approximate position at each event using the preceding frame marker.

Combat FPS fell from 29.39 to 26.99 pooled across both orders. The 95th percentile callback rose from 44.6 to 52.8 ms and the 95th percentile frame interval from 54.4 to 64.3 ms. The updated client was slower in three of four comparisons. Median draw submission varied from 10.65 to 26.9 ms and the encounters differed. This sample cannot separate a regression from host and scene variability. Keep the allocation finding separate from the performance goal. Shorter pauses and smoother combat remain unproven.

## Isolated CPU comparison

The [microbenchmark](evidence/allocations/micro.mjs) runs the original three modules from 8ddca2e8 alongside their updated versions in Node. Both use the same 281 static factory records. With DOM writes stubbed, this measures JavaScript bookkeeping for a steady layout. The [raw values](evidence/allocations/micro.json) are process CPU microseconds per call, baseline first in each row. After 300 warmup calls per implementation, alternate execution order over 24 pairs of 300 calls.

| Routine | Baseline median | Updated median |
| --- | ---: | ---: |
| Collision rectangles | 10.32 µs | 7.79 µs |
| World update | 32.83 µs | 32.80 µs |
| Radar refresh | 182.52 µs | 48.64 µs |

The radar refreshes at most ten times a second. These timings alone cannot explain a multi-millisecond change in combat frames. The synthetic case omits browser layout, GPU work and changes in the live population.

## Verification

All [23 focused tests](evidence/allocations/focused.txt), 662 full-suite tests and [14 checks](evidence/allocations/checks.json) passed. All browser drives completed without browser errors, failed responses or shader events.

```sh
mkdir -p .cache/alloc12
node --import tsx docs/performance/evidence/allocations/micro.mjs
node --test --experimental-test-isolation=none --import tsx apps/client-ts/test/{frame-allocations,lobby-manager,three-live-world,three-defense-culling,three-radar,panel-radar-parity}.test.ts
PERF_CHECK_OUTPUT=.cache/alloc12/checks node scripts/performance/checks.mjs
```
