# Three.js shader parameter allocations, 12 December 2026

This continues the [allocation profile](ALLOCATIONS-2026-12-12.md) from the same production bundle. The installed Three.js r185 renderer was rebuilding shader parameters even when a linked program already existed. The changes affect how the client selects programs. They leave Three.js itself, scene geometry, camera, lighting, resolution and shadow quality unchanged.

## Why the renderer kept looking up programs

In the installed WebGLPrograms.js, getParameters checks whether BatchedMesh._colorsTexture is non-null. WebGLRenderer.js tests object.colorTexture against null when deciding whether to reuse the current program. An uncoloured batch starts with a null private texture and an undefined public property. That disagreement triggers a lookup on every subsequent draw.

- Only the client's multi-draw building meshes receive a getter for colorTexture. It follows the actual texture when setColorAt allocates one. The code skips the getter if a native property exists or the internal field is absent. Recheck this compatibility code on Three.js upgrades.
- Solid double-sided building batches have separate shadow depth materials for instanced and multi-draw geometry. Compacted instances keep the same shadow material. Special cases such as alpha-tested surfaces stay on the native path.
- The ambient occlusion pass keeps separate normal materials for instances with and without instance colours. All variants retain the terrain shader hooks and are disposed with their owner.

## Lookup counts

[Instrumented renderer counters](evidence/program-selection/reasons.json) count program selection calls during world and preview rendering. The comparison covers 14200 ≤ Y < 14700 on approach and 13150 ≤ Y < 14200 during combat. The counters classify the preceding layout or version mismatch. The category labelled other includes undefined versus null checks because the diagnostic compares texture presence by truthiness. A lookup may reuse a linked shader.

| Median selections per frame | Baseline | Updated |
| --- | ---: | ---: |
| Approach | 62 | 27 |
| Combat | 63 | 26 |

The baseline averaged 7.93 normal-material lookups per combat frame in the multi-draw other category and four from instanced colour changes. Both fell to zero. The remaining lookups mainly involve material version changes on individual meshes and switching between individual and instanced surfaces.

## Same-state image and timing checks

[Run A](evidence/program-selection/verifyA.json) and [run B](evidence/program-selection/verifyB.json) each draw both paths in alternating order, refreshing shadows and disabling AO history reuse. The control disables the getter result, custom building shadow materials and separate coloured-instance AO material. All nine RGB image pairs were identical. All 80 pairs had equal draw calls and triangle counts.

The control switch triggered a batched shadow program link and a slow log query around the first pair in both runs. The timing comparison excludes the first four pairs, capture pairs and incomplete GPU timers. Across 18 approach pairs, median submission time fell 2.2 ms. Across 45 combat pairs it rose 0.8 ms. The result depended on order. In combat, submission fell 0.3 ms with the baseline first and rose 1.5 ms with the updated path first. GPU timing was also order-sensitive.

## Production heap sampling

Use Chrome with Intel UHD (CML GT2), 1280 × 720 and 281 buildings in Blida. Stand at (4176, 15936) for 1.5 seconds, drive north for 6.5 seconds and wait 1.6 seconds. Sample at 8192-byte intervals with Chrome HeapProfiler, including objects collected by minor and major GC. The [allocation sites](evidence/program-selection/sites.json) report self bytes by bundle, function, one-based line and column, with a remainder row. In both renderer bundles the function at line 4058 column 2296 builds the shader parameters. Sum its estimated bytes across all call stacks and divide by recorded frames. The [run data](evidence/program-selection/runs.json) includes bundle hashes and frame counts.

| Run in order | Frames | Parameter KiB/frame | Total JS KiB/frame |
| --- | ---: | ---: | ---: |
| Baseline A | 450 | 72.33 | 398.91 |
| Updated A | 421 | 24.61 | 329.32 |
| Updated B | 382 | 23.06 | 341.72 |
| Baseline B | 392 | 72.75 | 414.21 |

Pooling by frame gives a **67.1% reduction** at the parameter builder, from 72.53 to 23.87 KiB per frame. Total estimated allocations fell **17.4%**, from 406.03 to 335.22 KiB per frame. The totals include the measuring harness. These numbers measure allocation traffic over the whole drive. They cannot establish a reduction in retained memory.

## Live timing

Runs C through F use the same route with heap sampling disabled. Chrome tracing, GPU timers and callback markers remain on. Collection counts and durations cover the whole drive. Combat uses the Y range above, FPS from mean interval and nearest-rank percentiles. Draw times include preview submission.

| Run | Frames overall | Minor GC | Major GC | Total GC | Median draw | Combat p95 callback | Combat FPS |
|---|---:|---:|---:|---:|---:|---:|---:|
| finalC | 410 | 5 | 1 | 28.17 ms | 15.55 ms | 31.7 ms | 29.55 |
| baseC | 398 | 6 | 0 | 15.03 ms | 14.0 ms | 32.2 ms | 29.49 |
| baseD | 458 | 6 | 1 | 23.37 ms | 12.15 ms | 22.1 ms | 33.09 |
| finalD | 299 | 4 | 1 | 34.98 ms | 21.75 ms | 131.7 ms | 16.05 |
| baseE | 446 | 7 | 1 | 24.42 ms | 11.2 ms | 24 ms | 34.21 |
| finalE | 429 | 6 | 0 | 12.73 ms | 11.25 ms | 20.9 ms | 35.21 |
| finalF | 219 | 3 | 0 | 99.5 ms | 30.1 ms | 103.3 ms | 12.26 |
| baseF | 169 | 3 | 0 | 23.68 ms | 39.7 ms | 131.2 ms | 11.29 |

[Renderer thread timing](evidence/program-selection/threads.json) uses Chrome trace timestamps for the start and end of each animation callback. Wall time includes waits. Thread time measures execution on the renderer thread. The difference includes browser or GPU waits and time when the OS scheduled other work. These measurements cannot identify a specific cause for each wait.

The first pair was nearly tied. In the second pair the updated client ran much slower. Its six slowest combat callbacks had median elapsed time of 110.9 ms, median thread time of 36.1 ms and median time off the thread of 73.4 ms. No main-thread major or minor collection started within those six callbacks. The slowest took 134.6 ms with 94.7 ms off the thread. Median GPU time for those six frames was 54.6 ms. Thread execution was also slower, so scheduling alone cannot explain the difference.

Runs E and F repeated the comparison in reverse order. Both builds suffered long waits in F. One minor collection in finalF lasted 91.04 ms with only 4.69 ms of renderer thread execution. [Collection timing](evidence/program-selection/collections.json) gives elapsed and thread milliseconds for those events.

Across all four timing runs per build, minor collections fell from 15.0 to 13.3 per thousand frames and both builds had two major collections. Total elapsed collection time rose from 86.5 to 175.4 ms. All twelve production drives completed without shader events, browser errors or failed responses.

The updated client was slightly faster in three pairs, but the slowdown in D outweighed those gains. Pooled combat FPS fell from 26.41 to 22.64 and p95 frame interval rose from 83.9 to 121.3 ms. The allocation reduction repeated reliably. These timing measurements cannot establish smoother play or rule out a regression.

## Verification

[Focused tests](evidence/program-selection/focused.txt) cover lazy colour texture allocation, the native property guard, shadow sharing and disposal, cutout fallback, instance compaction, AO layout changes and error recovery. [Repository checks](evidence/program-selection/checks.json) include the complete test suite, production build, TypeScript, lint and strict analysis.

```sh
node --test --experimental-test-isolation=none --import tsx apps/client-ts/test/three-{structure-instances,building-depth,render-variants,building-render-list,building-visibility,batch-arrival,light-warmup,city-preparation,ao-visibility}.test.ts
PERF_CHECK_OUTPUT=.cache/program12/checks node scripts/performance/checks.mjs
```
