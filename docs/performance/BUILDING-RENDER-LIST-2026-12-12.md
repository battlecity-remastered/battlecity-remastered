# A smaller building render list, 12 December 2026

## Workload and design

The starting build includes [point-light grouping](POINT-LIGHTS-2026-12-11.md) and native shadow rendering. Chrome used ANGLE on Intel UHD Graphics CML GT2 at 1280 × 720. The local Blida fixture starts at (4176, 15936) with 281 buildings and holds forward for 6.5 seconds. A [combat frame census](evidence/building-render-list/census.json) found 5,336 building nodes, 940 with automatic transforms. Of 699 spatial batches, 67 intersected the camera and three more could cast into the view.

- The [render list](../../apps/client-ts/src/render/three/building-render-list.ts) borrows the original objects in scene order. Only visible roots and batches needed for colour, AO or shadows enter the composer. A shadow-only batch stays in the list. The simulation retains ownership, parent links and complete transforms. The renderer restores the original child array even on failure. Keep structural scene edits outside this synchronous draw window.
- [Building visibility](../../apps/client-ts/src/render/three/building-visibility.ts) now includes factory steam. Its geometry already has a conservative bounding sphere covering all shader animation. Unbounded or unknown effects and light-bearing groups retain normal traversal.
- [Frozen buildings](../../apps/client-ts/src/render/three/building-transforms.ts) retain a list of outermost animated branches. Offscreen animation continues. Ordinary roots and dirty parents use recursive updates. Point-light discovery skips frozen light-free buildings. Assemble before freezing and thaw before changing the static hierarchy. Animation, collision, picking and demolition continue to use the same objects.

## Controlled comparison

The [render list alone](evidence/building-render-list/first.json) saved 0.75 ms in median combat submission. The [first](evidence/building-render-list/final-pair1.json) and [second](evidence/building-render-list/final-pair2.json) final runs also included plume bounds, selective matrix updates and light discovery. An earlier instrumented run with a variable collision failed and was excluded.

Each state drew twice through the composer in alternating order with fresh shadows and AO history disabled for both draws. The control bypassed list filtering, left plume-bearing buildings in the tree and repeated normal matrix and light traversal. Matrix and light measurements are extra updates after ordinary frame preparation, so their timings should not be added to draw savings or treated as complete frame times. Submission includes any driver waits. The first four pairs and image readbacks are excluded from timings. Combat covers player Y from 14,200 down to 13,150.

| Combat medians | Final run 1 | Final run 2 |
| --- | ---: | ---: |
| Timed pairs | 32 | 32 |
| Scene roots omitted | 1,364 | 1,368 |
| Control submission | 14.55 ms | 14.70 ms |
| Updated submission | 12.20 ms | 12.20 ms |
| Paired submission saving | 1.95 ms | 2.70 ms |
| Paired matrix saving | 0.40 ms | 0.55 ms |
| Paired light update saving | 0.70 ms | 0.60 ms |

All 137 final pairs matched draw calls and triangles. The eight final RGB canvas comparisons were pixel-identical. The earlier list-only run also matched all 69 pairs and four captures. The evidence includes each capture's frame, position and RGB hash.

## Live gameplay

Four drives using two uninstrumented production builds used normal AO history and one render per frame. The external browser harness collected frame intervals, CPU callback time and GPU timer queries. [Frame data and bundle hashes](evidence/building-render-list/drives.json) include the first-shot window and the matched road segment below. All drives completed without browser errors, failed responses or recorded gameplay shader events.

| Matched combat in run order | Frames | FPS | Median CPU ms | Median GPU ms |
| --- | ---: | ---: | ---: | ---: |
| Control 1 | 55 | 31.79 | 21.7 | 23.90 |
| Updated 1 | 58 | 33.52 | 17.3 | 22.67 |
| Updated 2 | 57 | 32.42 | 17.3 | 23.61 |
| Control 2 | 45 | 25.92 | 33.2 | 27.24 |

Pooled matched combat improved from 28.85 to 32.97 FPS. Median CPU time fell from 25.95 to 17.30 ms and the 95th percentile frame gap fell from 50.3 to 41.6 ms. Both updated runs were faster than either control. The second control was unusually slow, host load varied and combat events differed. The paired comparisons support a repeatable CPU saving. The pooled 14.3% FPS increase depends on those conditions.

## Verification

[Focused tests](evidence/building-render-list/focused.txt) cover shadow-only and uncullable batches, ordering and restoration after a failed draw, unregistration, plume bounds, nested machinery, light visibility and thawing. The local Blida harness uses the earlier building visibility fixture in `.cache/cpu11/`. The local injection and evidence scripts are in `.cache/graph12/`.

```sh
node --test --experimental-test-isolation=none --import tsx apps/client-ts/test/three-{building-render-list,building-visibility,building-batches,batch-arrival,light-warmup,performance-architecture,shadow-receivers}.test.ts
PERF_CHECK_OUTPUT=.cache/graph12/checks node scripts/performance/checks.mjs
```

All [14 checks](evidence/building-render-list/checks.json) passed, including 173 renderer tests and 648 tests overall. All 30 focused tests passed. The new files, building transforms and visibility passed Prettier. The [fixed-state shadow regression](evidence/graph12-shadow-validation/shadows.json) also passed all ten HDR comparisons during movement, animation and factory removal. This separate test compares native and experimental cropped shadows with the new list active on both sides. The gameplay path still uses native shadows.
