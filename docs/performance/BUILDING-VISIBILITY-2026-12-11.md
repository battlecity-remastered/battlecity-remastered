# CPU time in the Blida scene, 11 December 2026

The control is the [rolling terrain and AO history build](TERRAIN-AND-AO-2026-12-11.md). All measurements used Chrome on Intel UHD Graphics CML GT2 via ANGLE at 1280 × 720. The local Blida route starts at (4176, 15936), with 281 buildings, and holds forward for 6.5 seconds.

## CPU profile

The [original profiled drive](evidence/building-visibility/profile-frames.json) spent a median 0.1 ms on movement, 5.7 ms on scene updates and 25.25 ms submitting draws during combat (13,150 ≤ player Y < 14,200). Wall time around rendering includes any driver waits. Across the full profile, Three's projectObject (minified wl) accounted for 1,274 of 8,709 self samples and shadow renderObject (_) for 717. The latter includes shadow submission. Recursive matrix updates took 687 samples and batch updates took 429. A separate census counted 5,336 building nodes, 3,198 visible nodes within those roots and 699 batch meshes. [Profile counts, census, paired frames and image comparisons](evidence/building-visibility/pairs.json)

## Change

[Building visibility](../../apps/client-ts/src/render/three/building-visibility.ts) combines the world bounding spheres of frozen parts at assembly time. This includes hidden sources that can reappear when a batch dissolves. The renderer checks animated parts against the current camera and shadow volumes when the fixed sphere misses both. It leaves unsupported groups such as lights alone.

The renderer hides rejected roots only while drawing and restores them even on failure. It still updates animation, matrices and independent batch visibility. The index assumes a fixed building is assembled before freezing. Thaw before moving or rebuilding static parts, then freeze again to rebuild the bounds.

## Same-frame comparison

An instrumented copy of the candidate alternated which path drew first. Each state rendered twice through the composer, with a fresh shadow pass and AO history disabled on both draws to avoid cross-contamination. The control bypassed only the building visibility wrapper. Timings include the new visibility checks. The projection timer sums the top-level projectObject calls. Skip the first four pairs and screenshot frames for timing. All 122 pairs matched on draw calls and triangle counts. All six canvas comparisons were pixel-identical, including three combat captures.

| Run and window | Timed pairs | Median control submit | Median new submit | Median paired saving |
| --- | ---: | ---: | ---: | ---: |
| 1, approach and combat | 56 | 16.30 ms | 13.10 ms | 3.30 ms |
| 2, approach and combat | 52 | 18.80 ms | 15.00 ms | 3.55 ms |
| 1, combat only | 30 | 16.50 ms | 13.70 ms | 3.20 ms |
| 2, combat only | 27 | 19.20 ms | 15.20 ms | 3.40 ms |

The full window starts at Y 15,100. Combat starts below 14,200. Both end below 13,150. Median roots skipped were 200 in both full windows. The median paired projection savings were 2.10 and 2.75 ms. These double renders isolate the change but alter scheduling and driver behaviour.

## Live gameplay

A first attempt timed out in the lobby before measurement. Four fresh drives on separate local ports completed without browser errors or failed responses. The order was control, candidate, candidate, control. These builds used ordinary AO history and rendered once per frame. [Drive summaries, combat frames and bundle hashes](evidence/building-visibility/drives.json)

| Pooled window | Frames before / after | Median draw submission | Median CPU | FPS |
| --- | ---: | ---: | ---: | ---: |
| Approach, Y 14,500 to 15,400 | 123 / 130 | 15.9 → 12.7 ms | 22.2 → 19.5 ms | 40.98 → 43.41 |
| Combat, Y 13,150 to 14,200 | 106 / 99 | 22.3 → 20.6 ms | 28.05 → 27.60 ms | 29.73 → 28.29 |

The matched combat window had a higher median GPU time (25.32 → 26.54 ms) and a longer 95th percentile frame gap (43.9 → 45.6 ms). From first fire to Y 13,150, FPS also fell from 29.19 to 28.14. Host load and combat events varied. The CPU saving reproduced in paired tests and the pooled live submission timings. The live combat result leaves a possible regression and does not establish a single bottleneck.

## Checks

All [14 checks](evidence/building-visibility/checks.json) passed, including 164 renderer tests and 639 tests overall. The focused command passed 23 tests. Both new TypeScript files passed Prettier.

```sh
node --test --experimental-test-isolation=none --import tsx apps/client-ts/test/three-{building-visibility,building-batches,batch-arrival,shadow-receivers,performance-architecture}.test.ts
PERF_CHECK_OUTPUT=.cache/cpu11/checks node scripts/performance/checks.mjs
```
